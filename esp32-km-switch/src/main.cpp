#include "runtime.h"
#include "core/perf.h"
#include "core/uart_line.h"
#include "config/logging.h"
#include "esp_app_desc.h"
#include "config/web.h"
#include "driver/gpio.h"
#include "driver/uart.h"
#include "driver/uart_vfs.h"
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
struct SwitchRequest { uint8_t target; unsigned ticket; };
struct SwitchReply { unsigned ticket; uint8_t active; SwitchResult result; bool ready; };
QueueHandle_t switches, switchReply;
unsigned serialTicket = 0;
SemaphoreHandle_t stateLock;
std::atomic<unsigned> dropped{0};
TaskHandle_t routingTask = nullptr;
std::atomic<bool> wifiRequested{false}, busyRejected{false}, perfEnabled{false};
std::atomic<int64_t> diagnosticUntil{0};
std::atomic<bool> switchDebug{false};
bool bleDiagEnabled = false;
portMUX_TYPE perfLock = portMUX_INITIALIZER_UNLOCKED;
struct Performance {
    ReportRate input, usb, ble, usbCompleted;
    uint32_t queuePeak = 0, queueDrops = 0, motionDrops = 0, usbFailed = 0, bleFailed = 0, usbTransferFailed = 0;
    uint32_t maxCallbackUs = 0, maxQueueUs = 0;
} perf, reportSnapshot;
void printBleStatus() {
    std::printf("BLE diag=%s HID output ready=%d\n", bleDiagEnabled ? "on" : "off", bleReady());
    for (uint8_t role = 0; role < 3; ++role) {
        const auto t = bleTiming(role);
        if (t.interval) std::printf("BLE role=%u interval_ms=%.2f latency=%u supervision_ms=%u\n",
                                    role, t.interval * 1.25, t.latency, t.timeout * 10U);
        else std::printf("BLE role=%u offline\n", role);
    }
}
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
    std::printf("mouse BLE decode/enqueue max_us=%lu router queue max_us=%lu\n",
                (unsigned long)reportSnapshot.maxCallbackUs, (unsigned long)reportSnapshot.maxQueueUs);
    printBleStatus();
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
        const auto now = esp_timer_get_time();
        if (now < diagnosticUntil && now >= nextHidSample && hidLogsEnabled()) {
            nextHidSample = now + 1000000;
            ESP_LOGI("km-hid-out","Pointer output link=%u submitted=%d", unsigned(l), sent);
        }
        if (!perfEnabled) return;
        portENTER_CRITICAL(&perfLock);
        if (sent) (l == Link::Usb ? perf.usb : perf.ble).add(now);
        else ++(l == Link::Usb ? perf.usbFailed : perf.bleFailed);
        portEXIT_CRITICAL(&perfLock);
    }
    int64_t nextHidSample = 0;
    bool ready(Link l) override { return l == Link::Usb ? usbReady() : bleReady(); }
    bool send(Link l, Report r, const uint8_t* bytes, size_t length) override {
        return l == Link::Usb ? usbSend(r, bytes, length) : bleSend(r, bytes, length);
    }
};
void setHidDiagnostics(int64_t until) {
    xSemaphoreTake(stateLock, portMAX_DELAY);
    status.shortcut = ShortcutHit::None;
    status.shortcutAt = 0;
    xSemaphoreGive(stateLock);
    diagnosticUntil = until;
    bleDebug(until);
}
void printStatus() {
    auto* json = runtimeStatus();
    char* value = cJSON_PrintUnformatted(json);
    if (value) puts(value);
    else puts("[ERROR] Status unavailable.");
    cJSON_free(value);
    cJSON_Delete(json);
}
bool parseNumber(const char* value, unsigned max, unsigned& out) {
    if (*value < '0' || *value > '9') return false;
    char* end;
    const auto n = std::strtoul(value, &end, 10);
    if (*end || n > max) return false;
    out = unsigned(n);
    return true;
}
void switchFromUart(unsigned target) {
    SwitchRequest request{uint8_t(target), ++serialTicket};
    if (xQueueSend(switches, &request, 0) != pdTRUE) {
        puts("[ERROR] SWITCH_BUSY");
        return;
    }
    wakeRouter();
    const auto start = xTaskGetTickCount();
    constexpr auto limit = pdMS_TO_TICKS(1000);
    while (xTaskGetTickCount() - start < limit) {
        SwitchReply reply{};
        const auto elapsed = xTaskGetTickCount() - start;
        if (elapsed >= limit || xQueueReceive(switchReply, &reply, limit - elapsed) != pdTRUE) break;
        if (reply.ticket != request.ticket) continue;
        std::printf("[%s] %s active=%u ready=%d\n",
                    (reply.result == SwitchResult::Ok || reply.result == SwitchResult::Same) ? "OK" : "ERROR",
                    switchName(reply.result), reply.active, reply.ready);
        return;
    }
    puts("[ERROR] SWITCH_TIMEOUT. Check switch status for the final state.");
}
void uartCommand(const char* line) {
    auto is = [&](const char* command) { return !std::strcmp(line, command); };
    unsigned number;
    if (!*line) return;
    if (is("help")) {
        puts("help | status | switch 0|1 | switch status | switch debug on|off\n"
             "log off|on|error|warn|info|debug|status|save|reset\n"
             "log nimble|hid|usb|router|switch|wifi on|off\n"
             "debug on|off|status (debug: legacy 10-second diagnostics)\n"
             "perf on|off|reset|status | ble diag on|off | ble status\n"
             "wifi on|off | wifi boot on|off | calibrate windows|mac\n"
             "pair 0|1|2 | forget 0|1|2 | reconnect 0|1|2 | passkey N\n"
             "0=Mac profile for switch; 1=Windows profile. BLE roles: 0=keyboard, 1=mouse, 2=host.");
    } else if (!std::strncmp(line,"log ",4) && logCommand(line+4)) {}
    else if (is("wifi on")) puts(startWeb(true) ? "[OK] Config AP enabled." : "[ERROR] Wi-Fi startup failed.");
    else if (is("wifi off")) { stopWeb(); puts("[OK] Config AP disabled."); }
    else if (is("wifi boot on") || is("wifi boot off")) {
        auto c = currentConfig();
        c.wifiBoot = is("wifi boot on");
        puts(stageConfig(c) ? "[OK] Wi-Fi boot preference saved; rebooting." : "[ERROR] Configuration save failed.");
    } else if (is("perf on")) { resetPerformance(); perfEnabled = true; puts("[OK] Performance sampling enabled."); }
    else if (is("perf off")) { perfEnabled = false; puts("[OK] Performance sampling stopped."); }
    else if (is("perf reset")) { resetPerformance(); puts("[OK] Performance counters reset."); }
    else if (is("perf status")) printPerformance();
    else if (is("status") || is("switch status")) printStatus();
    else if (is("switch debug on") || is("switch debug off")) {
        switchDebug = is("switch debug on");
        std::printf("[OK] Switch diagnostics %s.\n", switchDebug ? "on" : "off");
    } else if (is("ble diag on") || is("ble diag off")) {
        bleDiagEnabled = is("ble diag on");
        setBleDiag(bleDiagEnabled);
        std::printf("[OK] BLE diagnostics %s.\n", bleDiagEnabled ? "on" : "off");
    } else if (is("ble status")) printBleStatus();
    else if (is("debug status")) {
        std::printf("HID diagnostics=%s, switch diagnostics=%s, HID logging=%s\n",
                    esp_timer_get_time() < diagnosticUntil ? "on" : "off",
                    switchDebug ? "on" : "off", hidLogsEnabled() ? "on" : "muted");
    } else if (is("debug") || is("debug on") || is("debug off")) {
        if (is("debug")) enableDiagnostics();
        else setHidDiagnostics(is("debug on") ? INT64_MAX : 0);
        puts(is("debug off") ? "[OK] HID diagnostics disabled." : "[OK] HID diagnostics enabled.");
    } else if (is("calibrate windows") || is("calibrate mac")) {
        auto c = currentConfig();
        c.input = is("calibrate windows") ? Layout::Windows : Layout::Mac;
        puts(stageConfig(c) ? "[OK] Calibration saved; rebooting." : "[ERROR] Configuration save failed.");
    } else if (!std::strncmp(line,"switch ",7) && parseNumber(line+7,1,number)) switchFromUart(number);
    else if (!std::strncmp(line,"pair ",5) && parseNumber(line+5,2,number)) {
        if (bleBound(number)) puts("[ERROR] Role is already bound. Use reconnect or forget.");
        else { blePair(number); puts("[OK] Pairing requested. Use ble status to check the connection."); }
    } else if (!std::strncmp(line,"forget ",7) && parseNumber(line+7,2,number)) {
        bleForget(number); puts("[OK] Forget requested.");
    } else if (!std::strncmp(line,"reconnect ",10) && parseNumber(line+10,2,number)) {
        if (!bleBound(number)) puts("[ERROR] Role has no binding.");
        else { bleReconnect(number); puts("[OK] Reconnection requested."); }
    } else if (!std::strncmp(line,"passkey ",8) && parseNumber(line+8,999999,number)) {
        blePasskey(number); puts("[OK] Passkey submitted to BLE task.");
    } else puts("[ERROR] Unknown command or invalid arguments. Type help.");
}
void serial(void*) {
    UartLine line;
    uart_config_t uart{};
    uart.baud_rate = 115200;
    uart.data_bits = UART_DATA_8_BITS;
    uart.parity = UART_PARITY_DISABLE;
    uart.stop_bits = UART_STOP_BITS_1;
    uart.flow_ctrl = UART_HW_FLOWCTRL_DISABLE;
    uart.source_clk = UART_SCLK_DEFAULT;
    if (uart_param_config(UART_NUM_0, &uart) != ESP_OK ||
        uart_driver_install(UART_NUM_0, 4096, 4096, 0, nullptr, 0) != ESP_OK) {
        ESP_LOGE("km","UART unavailable");
        vTaskDelete(nullptr);
        return;
    }
    uart_vfs_dev_use_driver(UART_NUM_0);
    auto prompt = [] { std::printf("ESP32-KM> "); fflush(stdout); };
    if (currentConfig().wifiBoot && !startWeb()) ESP_LOGE("km-wifi","Wi-Fi boot startup failed");
    prompt();
    for (;;) {
        if (wifiRequested.exchange(false) && !startWeb()) ESP_LOGE("km-wifi","Wi-Fi shortcut startup failed");
        uint8_t ch;
        if (uart_read_bytes(UART_NUM_0, &ch, 1, pdMS_TO_TICKS(20)) != 1) {
            if (!line.editing()) {
                drainPairingNotices();
                drainLogs();
            }
            continue;
        }
        switch (line.feed(ch)) {
        case UartLine::Ready: uartCommand(line.text()); prompt(); break;
        case UartLine::Overflow: puts("[ERROR] Command exceeds 95 bytes."); prompt(); break;
        default: break;
        }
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
void enableDiagnostics() { setHidDiagnostics(esp_timer_get_time() + 10000000); }
void bleCallbackTiming(int64_t elapsedUs) {
    if (!perfEnabled) return;
    portENTER_CRITICAL(&perfLock);
    if (elapsedUs > perf.maxCallbackUs) perf.maxCallbackUs = elapsedUs;
    portEXIT_CRITICAL(&perfLock);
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
    const SwitchRequest request{target, 0};
    const bool accepted = xQueueSend(switches, &request, 0) == pdTRUE;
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
    initLogging();
    config = loadConfig();
    inputs = xQueueCreate(64, sizeof(InputEvent));
    switches = xQueueCreate(8, sizeof(SwitchRequest));
    switchReply = xQueueCreate(1, sizeof(SwitchReply));
    stateLock = xSemaphoreCreateMutex();
    if (!inputs || !switches || !switchReply || !stateLock) { ESP_LOGE("km","Cannot allocate routing resources"); return; }
    routingTask = xTaskGetCurrentTaskHandle();
    if (!usbInit()) ESP_LOGE("km-usb","USB init failed");
    if (!bleInit(config)) ESP_LOGE("km-ble","BLE init failed");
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
            ESP_LOGW("km-router","Input overload, cleared pending reports");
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
                    const auto queueUs = esp_timer_get_time() - event.receivedAt;
                    if (perfEnabled) {
                        portENTER_CRITICAL(&perfLock);
                        if (queueUs > perf.maxQueueUs) perf.maxQueueUs = queueUs;
                        portEXIT_CRITICAL(&perfLock);
                    }
                    if (queueUs > 40000) {
                        if (pointer.x || pointer.y || pointer.wheel || pointer.pan) transport.motionDropped();
                        pointer.x = pointer.y = pointer.wheel = pointer.pan = 0;
                    }
                    router.pointer(pointer);
                }
                if (report.media) router.consumer(report.consumer);
            }
        }
        SwitchRequest manual{};
        if (router.attempts == loggedAttempts && xQueueReceive(switches,&manual,0) == pdTRUE)
            router.switchDevice(manual.target);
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
        if (hit != ShortcutHit::None && (now < diagnosticUntil || switchDebug)) {
            status.shortcut = hit;
            status.shortcutAt = now;
            status.shortcutTarget = hitTarget;
            status.shortcutResult = hitResult;
            ESP_LOGI("km-switch","Shortcut recognized kind=%u target=%d", unsigned(hit),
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
            ESP_LOGW("km-router","RELEASE_FAILED: neutral reports pending; retry continues");
        }
        status.result = router.last;
        status.apply = router.layout.last;
        status.ready = router.outputReady();
        if (saveAt && now >= saveAt && !stagedPending) {
            if (!saveConfig(config)) ESP_LOGE("km-router","Cannot save last target");
            saveAt = 0;
        }
        xSemaphoreGive(stateLock);
        if (manual.ticket) {
            const SwitchReply reply{manual.ticket, router.active, router.last, status.ready};
            xQueueOverwrite(switchReply, &reply);
        }
        if (attempted && switchDebug) {
            const auto u = usbState();
            ESP_LOGI("km-switch","Switch from=%u target=%u active=%u result=%s layout=%s USB mounted=%d suspended=%d endpoint=%d BLE ready=%d release_pending=%d",
                     router.attemptedFrom, router.attemptedTarget, router.active, switchName(router.last), router.attemptedLayout ? layoutResult(router.layout.last) : "SKIPPED",
                     u.mounted, u.suspended, u.endpointReady, bleReady(), router.releasePending());
        } else if (attempted) {
            ESP_LOGI("km-switch","Target=%u active=%u result=%s",
                     router.attemptedTarget, router.active, switchName(router.last));
        }
        if (usbReady() != lastUsbReady) {
            lastUsbReady = usbReady();
            ESP_LOGI("km-usb","USB HID %s", lastUsbReady ? "ready" : "offline");
        }
        if (bleReady() != lastBleReady) {
            lastBleReady = bleReady();
            ESP_LOGI("km-ble","BLE HID output %s", lastBleReady ? "ready" : "offline");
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
