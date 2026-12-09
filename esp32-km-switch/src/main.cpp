#include "runtime.h"
#include "core/perf.h"
#include "esp_app_desc.h"
#include "config/web.h"
#include "driver/gpio.h"
#include "driver/uart.h"
#include "esp_log.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "nvs_flash.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace km {
namespace {
const char* layoutResult(Apply result) {
    constexpr const char* names[]{"VENDOR_APPLIED","SOFTWARE_APPLIED","UNSUPPORTED",
                                  "INPUT_LAYOUT_UNKNOWN","TIMEOUT","FAILED"};
    return names[int(result)];
}
Config config;
Config staged;
QueueHandle_t inputs;
QueueHandle_t switches;
SemaphoreHandle_t stateLock;
std::atomic<unsigned> dropped{0};
TaskHandle_t routingTask = nullptr;
std::atomic<bool> wifiRequested{false}, busyRejected{false}, perfEnabled{false};
std::atomic<int64_t> diagnosticUntil{0};
portMUX_TYPE perfLock = portMUX_INITIALIZER_UNLOCKED;
struct Performance {
    ReportRate input, usb, ble, usbCompleted;
    uint32_t queuePeak = 0, queueDrops = 0, motionDrops = 0, usbFailed = 0, bleFailed = 0, usbTransferFailed = 0;
} perf, reportSnapshot;
void printPerformance() {
    portENTER_CRITICAL(&perfLock);
    reportSnapshot = perf;
    portEXIT_CRITICAL(&perfLock);
    auto show = [](const char* label, const ReportRate& rate) {
        auto mean = rate.meanMs();
        std::printf("%s reports=%lu hz=%.1f mean_ms=%.2f p95_ms=%lu%s\n", label,
                    static_cast<unsigned long>(rate.count), mean > 0 ? 1000.0 / mean : 0, mean,
                    static_cast<unsigned long>(rate.p95Ms()), rate.p95Ms() == 100 ? "+" : "");
    };
    std::printf("perf %s\n", perfEnabled ? "on" : "off");
    show("mouse input decoded", reportSnapshot.input);
    show("USB mouse submitted", reportSnapshot.usb);
    show("BLE mouse submitted", reportSnapshot.ble);
    show("USB mouse transfers completed (includes neutral)", reportSnapshot.usbCompleted);
    std::printf("queue_depth=%u queue_peak=%lu queue_drops=%lu motion_discard_batches=%lu USB_submit_failures=%lu BLE_submit_failures=%lu USB_transfer_failures=%lu\n",
                unsigned(uxQueueMessagesWaiting(inputs)), (unsigned long)reportSnapshot.queuePeak,
                (unsigned long)reportSnapshot.queueDrops, (unsigned long)reportSnapshot.motionDrops,
                (unsigned long)reportSnapshot.usbFailed, (unsigned long)reportSnapshot.bleFailed,
                (unsigned long)reportSnapshot.usbTransferFailed);
    for (uint8_t role = 0; role < 3; ++role) {
        const auto t = bleTiming(role);
        if (t.interval) std::printf("BLE role=%u interval_ms=%.2f latency=%u supervision_ms=%u\n",
                                    role, t.interval * 1.25, t.latency, t.timeout * 10U);
        else std::printf("BLE role=%u offline\n", role);
    }
}
void resetPerformance() {
    portENTER_CRITICAL(&perfLock);
    perf = {};
    portEXIT_CRITICAL(&perfLock);
}
std::atomic<bool> rebootPending{false}, factoryPending{false}, stagedPending{false};
std::atomic<int64_t> rebootAt{0};
struct State {
    uint8_t active = 0;
    Layout input = Layout::Unknown, output = Layout::Unknown;
    Apply apply = Apply::InputUnknown;
    SwitchResult result = SwitchResult::Same, failure = SwitchResult::Same;
    int64_t switchedAt = 0;
    bool ready = false, releasePending = false;
    ShortcutHit shortcut = ShortcutHit::None;
    SwitchResult shortcutResult = SwitchResult::Same;
    uint8_t shortcutTarget = 0;
    int64_t shortcutAt = 0;
} status;
class HardwareTransport : public Transport {
public:
    SwitchResult unavailable(Link l) override {
        return l == Link::Usb ? usbState().unavailable() : SwitchResult::BleNotReady;
    }
    int64_t timeUs() override { return esp_timer_get_time(); }
    void motionDropped() override {
        if (!perfEnabled) return;
        portENTER_CRITICAL(&perfLock);
        ++perf.motionDrops;
        portEXIT_CRITICAL(&perfLock);
    }
    void pointerResult(Link l, bool sent) override {
        if (!perfEnabled) return;
        const auto now = esp_timer_get_time();
        portENTER_CRITICAL(&perfLock);
        if (sent) (l == Link::Usb ? perf.usb : perf.ble).add(now);
        else ++(l == Link::Usb ? perf.usbFailed : perf.bleFailed);
        portEXIT_CRITICAL(&perfLock);
    }
    bool ready(Link l) override { return l == Link::Usb ? usbReady() : bleReady(); }
    bool send(Link l, Report r, const uint8_t* bytes, size_t length) override {
        return l == Link::Usb ? usbSend(r, bytes, length) : bleSend(r, bytes, length);
    }
};
void uartCommand(const char* line) {
    int role = -1;
    unsigned pin = 0;
    if (!std::strcmp(line,"wifi on")) { if (!startWeb()) puts("Wi-Fi startup failed"); }
    else if (!std::strcmp(line,"wifi off")) stopWeb();
    else if (!std::strcmp(line,"wifi boot on") || !std::strcmp(line,"wifi boot off")) {
        auto c = currentConfig();
        c.wifiBoot = !std::strcmp(line,"wifi boot on");
        puts(stageConfig(c) ? "Wi-Fi boot preference saved; rebooting" : "Configuration save failed");
    }
    else if (!std::strcmp(line,"perf on")) { resetPerformance(); perfEnabled = true; }
    else if (!std::strcmp(line,"perf off")) perfEnabled = false;
    else if (!std::strcmp(line,"perf reset")) resetPerformance();
    else if (!std::strcmp(line,"perf status")) printPerformance();
    else if (!std::strcmp(line,"status")) {
        auto* s = runtimeStatus();
        char* value = cJSON_PrintUnformatted(s);
        if (value) puts(value);
        cJSON_free(value);
        cJSON_Delete(s);
    } else if (!std::strcmp(line,"calibrate windows") || !std::strcmp(line,"calibrate mac")) {
        auto c = currentConfig();
        c.input = !std::strcmp(line,"calibrate windows") ? Layout::Windows : Layout::Mac;
        if (!stageConfig(c)) puts("Configuration save failed");
    } else if (std::sscanf(line,"pair %d",&role) == 1 && role >= 0 && role <= 2) blePair(role);
    else if (std::sscanf(line,"forget %d",&role) == 1 && role >= 0 && role <= 2) bleForget(role);
    else if (std::sscanf(line,"reconnect %d",&role) == 1 && role >= 0 && role <= 2) bleReconnect(role);
    else if (std::sscanf(line,"switch %d",&role) == 1 && role >= 0 && role <= 1) { if (!requestSwitch(role)) puts("SWITCH_BUSY"); }
    else if (std::sscanf(line,"passkey %u",&pin) == 1 && pin <= 999999) blePasskey(pin);
    else if (!std::strcmp(line,"debug")) enableDiagnostics();
    else puts("wifi on|off; status; pair|forget|reconnect 0|1|2; switch 0|1; calibrate windows|mac; passkey N; debug; wifi boot on|off; perf on|off|reset|status");
}
void serial(void*) {
    char buffer[96]{};
    size_t n = 0;
    uart_config_t uart{};
    uart.baud_rate = 115200;
    uart.data_bits = UART_DATA_8_BITS;
    uart.parity = UART_PARITY_DISABLE;
    uart.stop_bits = UART_STOP_BITS_1;
    uart.flow_ctrl = UART_HW_FLOWCTRL_DISABLE;
    uart.source_clk = UART_SCLK_DEFAULT;
    if (uart_param_config(UART_NUM_0, &uart) != ESP_OK ||
        uart_driver_install(UART_NUM_0, 512, 0, 0, nullptr, 0) != ESP_OK) {
        ESP_LOGE("km","UART unavailable");
        vTaskDelete(nullptr);
        return;
    }
    if (currentConfig().wifiBoot && !startWeb()) puts("Wi-Fi boot startup failed");
    for (;;) {
        if (wifiRequested.exchange(false) && !startWeb()) puts("Wi-Fi shortcut startup failed");
        uint8_t ch;
        if (uart_read_bytes(UART_NUM_0, &ch, 1, pdMS_TO_TICKS(100)) != 1) continue;
        if (ch == '\n' || ch == '\r') {
            if (n && n < sizeof buffer) { buffer[n] = 0; uartCommand(buffer); }
            n = 0;
        } else if (n < sizeof buffer) buffer[n++] = char(ch);
    }
}
}
void wakeRouter() {
    if (routingTask) xTaskNotifyGive(routingTask);
}
void usbPointerComplete(bool ok) {
    if (!perfEnabled) return;
    const auto now = esp_timer_get_time();
    portENTER_CRITICAL(&perfLock);
    if (ok) perf.usbCompleted.add(now);
    else ++perf.usbTransferFailed;
    portEXIT_CRITICAL(&perfLock);
}
void enableDiagnostics() {
    bleDebug();
    xSemaphoreTake(stateLock, portMAX_DELAY);
    status.shortcut = ShortcutHit::None;
    status.shortcutAt = 0;
    xSemaphoreGive(stateLock);
    diagnosticUntil = esp_timer_get_time() + 10000000;
}
void postInput(const InputEvent& event) {
    InputEvent queued = event;
    queued.receivedAt = esp_timer_get_time();
    const bool accepted = xQueueSend(inputs, &queued, 0) == pdTRUE;
    if (perfEnabled) {
        const uint32_t depth = uxQueueMessagesWaiting(inputs);
        portENTER_CRITICAL(&perfLock);
        if (queued.report.mouse) perf.input.add(queued.receivedAt);
        if (!accepted && queued.report.mouse) ++perf.queueDrops;
        if (depth > perf.queuePeak) perf.queuePeak = depth;
        portEXIT_CRITICAL(&perfLock);
    }
    if (!accepted) dropped.fetch_or(1U << event.role);
    wakeRouter();
}
Config currentConfig() {
    xSemaphoreTake(stateLock, portMAX_DELAY);
    auto copy = stagedPending ? staged : config;
    xSemaphoreGive(stateLock);
    return copy;
}
bool stageConfig(const Config& replacement) {
    xSemaphoreTake(stateLock, portMAX_DELAY);
    const bool ok = saveConfig(replacement);
    if (ok) { staged = replacement; stagedPending = true; }
    xSemaphoreGive(stateLock);
    if (ok) requestReboot(false);
    return ok;
}
bool requestSwitch(uint8_t target) {
    if (target >= 2) return false;
    const bool accepted = xQueueSend(switches, &target, 0) == pdTRUE;
    if (!accepted) busyRejected = true;
    wakeRouter();
    return accepted;
}
void requestReboot(bool factory) {
    if (factory) factoryPending = true;
    rebootAt = esp_timer_get_time() + 700000;
    rebootPending = true;
    wakeRouter();
}
cJSON* runtimeStatus() {
    xSemaphoreTake(stateLock, portMAX_DELAY);
    auto s = status;
    xSemaphoreGive(stateLock);
    auto* root = cJSON_CreateObject();
    cJSON_AddStringToObject(root,"version",esp_app_get_description()->version);
    cJSON_AddNumberToObject(root,"active",s.active);
    cJSON_AddNumberToObject(root,"input",int(s.input));
    cJSON_AddNumberToObject(root,"output",int(s.output));
    cJSON_AddNumberToObject(root,"apply",int(s.apply));
    cJSON_AddStringToObject(root,"layoutResult",layoutResult(s.apply));
    cJSON_AddStringToObject(root,"result",switchName(s.result));
    cJSON_AddStringToObject(root,"failure",s.failure == SwitchResult::Same ? "" : switchName(s.failure));
    cJSON_AddBoolToObject(root,"releasePending",s.releasePending);
    const char* hits[]{"NONE","PRIMARY","ALTERNATE","WIFI"};
    cJSON_AddStringToObject(root,"shortcut",hits[int(s.shortcut)]);
    cJSON_AddStringToObject(root,"shortcutResult",s.shortcutAt ? switchName(s.shortcutResult) : "");
    cJSON_AddNumberToObject(root,"shortcutTarget",s.shortcut == ShortcutHit::Wifi ? -1 : s.shortcutTarget);
    cJSON_AddNumberToObject(root,"shortcutMs",s.shortcutAt / 1000);
    cJSON_AddBoolToObject(root,"diagnostics",esp_timer_get_time() < diagnosticUntil);
    cJSON_AddNumberToObject(root,"lastSwitchMs",s.switchedAt / 1000);
    cJSON_AddBoolToObject(root,"ready",s.ready);
    const auto usb = usbState();
    cJSON_AddBoolToObject(root,"usbReady",usb.available());
    cJSON_AddBoolToObject(root,"usbInitialized",usb.initialized);
    cJSON_AddBoolToObject(root,"usbConnected",usb.connected);
    cJSON_AddBoolToObject(root,"usbMounted",usb.mounted);
    cJSON_AddBoolToObject(root,"usbSuspended",usb.suspended);
    cJSON_AddBoolToObject(root,"usbHidReady",usb.endpointReady);
    cJSON_AddBoolToObject(root,"bleReady",bleReady());
    cJSON_AddBoolToObject(root,"vendorSupported",false);
    auto* devices = cJSON_AddArrayToObject(root,"devices");
    for (uint8_t i = 0; i < 3; ++i) {
        auto* device = cJSON_CreateObject();
        cJSON_AddItemToArray(devices,device);
        char identity[24]{};
        bleIdentity(i, identity);
        cJSON_AddStringToObject(device,"identity",identity);
        cJSON_AddBoolToObject(device,"connected",bleConnected(i));
    }
    return root;
}
void run() {
    if (auto err = nvs_flash_init(); err != ESP_OK) {
        ESP_LOGE("km","NVS initialization failed: %s",esp_err_to_name(err));
        return;
    }
    config = loadConfig();
    inputs = xQueueCreate(64, sizeof(InputEvent));
    switches = xQueueCreate(8, sizeof(uint8_t));
    stateLock = xSemaphoreCreateMutex();
    if (!inputs || !switches || !stateLock) { ESP_LOGE("km","Cannot allocate routing resources"); return; }
    routingTask = xTaskGetCurrentTaskHandle();
    if (!usbInit()) ESP_LOGE("km","USB init failed");
    if (!bleInit(config)) ESP_LOGE("km","BLE init failed");
    if (config.ledPin >= 0) gpio_set_direction(gpio_num_t(config.ledPin), GPIO_MODE_OUTPUT);
    if (xTaskCreate(serial,"km_uart",8192,nullptr,3,nullptr) != pdPASS)
        ESP_LOGE("km","Cannot start UART");
    HardwareTransport transport;
    VendorAdapter vendor;
    Router router(config, vendor, transport);
    uint32_t usbEpoch = usbGeneration(), bleEpoch = bleGeneration();
    unsigned published = 0, loggedAttempts = 0;
    int64_t releaseSince = 0;
    bool releaseWarning = false;
    bool lastUsbReady = false, lastBleReady = false;
    int64_t saveAt = 0;
    ESP_LOGI("km","v%s started; type status or wifi on on UART", esp_app_get_description()->version);
    for (;;) {
        InputEvent event{};
        const bool received = xQueueReceive(inputs, &event, 0) == pdTRUE;
        ShortcutHit hit = ShortcutHit::None;
        SwitchResult hitResult = SwitchResult::Same;
        uint8_t hitTarget = 0;
        const auto usb = usbGeneration(), ble = bleGeneration();
        if (usb != usbEpoch) { router.outputLost(Link::Usb); usbEpoch = usb; }
        if (ble != bleEpoch) { router.outputLost(Link::Ble); bleEpoch = ble; }
        auto overflow = dropped.exchange(0);
        if (overflow) {
            if (perfEnabled) {
                uint32_t discarded = received && event.report.mouse;
                InputEvent queued;
                for (unsigned i = 0; i < 64 && xQueueReceive(inputs, &queued, 0) == pdTRUE; ++i)
                    if (queued.report.mouse) ++discarded;
                portENTER_CRITICAL(&perfLock);
                perf.queueDrops += discarded;
                portEXIT_CRITICAL(&perfLock);
            } else xQueueReset(inputs);
            router.quiesce();
            ESP_LOGW("km","Input overload, cleared pending reports");
        } else if (received) {
            if (event.kind == InputEvent::Lost) router.inputLost(event.role == 0);
            else {
                const auto& report = event.report;
                if (report.keyboard) {
                    hit = router.keyboard(report.keys);
                    hitResult = router.last;
                    hitTarget = router.attemptedTarget;
                    if (hit == ShortcutHit::Wifi) wifiRequested = true;
                }
                if (report.mouse) {
                    auto pointer = report.pointer;
                    if (esp_timer_get_time() - event.receivedAt > 40000) {
                        if (pointer.x || pointer.y || pointer.wheel || pointer.pan) transport.motionDropped();
                        pointer.x = pointer.y = pointer.wheel = pointer.pan = 0;
                    }
                    router.pointer(pointer);
                }
                if (report.media) router.consumer(report.consumer);
            }
        }
        uint8_t target;
        if (router.attempts == loggedAttempts && xQueueReceive(switches,&target,0) == pdTRUE)
            router.switchDevice(target);
        router.poll();
        auto now = esp_timer_get_time();
        xSemaphoreTake(stateLock, portMAX_DELAY);
        if (router.switches != published) {
            status.switchedAt = now;
            published = router.switches;
            saveAt = config.remember ? now + 2000000 : 0;
            config.lastTarget = router.active;
            config.lastOutput = router.layout.output;
        }
        status.active = router.active;
        status.input = router.layout.input;
        status.output = router.layout.output;
        const bool attempted = router.attempts != loggedAttempts;
        if (attempted) {
            loggedAttempts = router.attempts;
            if (router.last != SwitchResult::Ok && router.last != SwitchResult::Same)
                status.failure = router.last;
        }
        if (busyRejected.exchange(false)) status.failure = SwitchResult::Busy;
        if (hit != ShortcutHit::None && now < diagnosticUntil) {
            status.shortcut = hit;
            status.shortcutAt = now;
            status.shortcutTarget = hitTarget;
            status.shortcutResult = hitResult;
            ESP_LOGI("km","Shortcut recognized kind=%u target=%d", unsigned(hit),
                     hit == ShortcutHit::Wifi ? -1 : int(hitTarget));
        }
        status.releasePending = router.releasePending();
        if (!status.releasePending) {
            releaseSince = 0;
            releaseWarning = false;
        } else if (!releaseSince) releaseSince = now;
        else if (!releaseWarning && now - releaseSince > 200000) {
            releaseWarning = true;
            status.failure = SwitchResult::ReleaseFailed;
            ESP_LOGW("km","RELEASE_FAILED: neutral reports pending; retry continues");
        }
        status.result = router.last;
        status.apply = router.layout.last;
        status.ready = router.outputReady();
        if (saveAt && now >= saveAt && !stagedPending) {
            if (!saveConfig(config)) ESP_LOGE("km","Cannot save last target");
            saveAt = 0;
        }
        xSemaphoreGive(stateLock);
        if (attempted) {
            const auto u = usbState();
            ESP_LOGI("km","Switch from=%u target=%u active=%u result=%s layout=%s USB mounted=%d suspended=%d endpoint=%d BLE ready=%d release_pending=%d",
                     router.attemptedFrom, router.attemptedTarget, router.active, switchName(router.last), router.attemptedLayout ? layoutResult(router.layout.last) : "SKIPPED",
                     u.mounted, u.suspended, u.endpointReady, bleReady(), router.releasePending());
        }
        if (usbReady() != lastUsbReady) {
            lastUsbReady = usbReady();
            ESP_LOGI("km","USB HID %s", lastUsbReady ? "ready" : "offline");
        }
        if (bleReady() != lastBleReady) {
            lastBleReady = bleReady();
            ESP_LOGI("km","BLE HID output %s", lastBleReady ? "ready" : "offline");
        }
        if (config.ledPin >= 0)
            gpio_set_level(gpio_num_t(config.ledPin), status.ready == bool(config.ledActiveHigh));
        if (rebootPending && now >= rebootAt) {
            router.quiesce();
            if (factoryPending) {
                for (uint8_t r = 0; r < 3; ++r) {
                    bleForget(r);
                    vTaskDelay(pdMS_TO_TICKS(300));
                }
                if (!resetConfig()) ESP_LOGE("km","Cannot reset configuration");
            }
            vTaskDelay(pdMS_TO_TICKS(50));
            esp_restart();
        }
        if (!uxQueueMessagesWaiting(inputs) && !uxQueueMessagesWaiting(switches))
            ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(router.needsRetry() ? 2 : 100));
    }
}
}
extern "C" void app_main() { km::run(); }
