#include "runtime.h"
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
Config config;
Config staged;
QueueHandle_t inputs;
QueueHandle_t switches;
SemaphoreHandle_t stateLock;
std::atomic<unsigned> dropped{0};
std::atomic<bool> rebootPending{false}, factoryPending{false}, stagedPending{false};
std::atomic<int64_t> rebootAt{0};
struct State {
    uint8_t active = 0;
    Layout input = Layout::Unknown, output = Layout::Unknown;
    Apply apply = Apply::InputUnknown;
    SwitchResult result = SwitchResult::Same, failure = SwitchResult::Same;
    int64_t switchedAt = 0;
    bool ready = false;
} status;
class HardwareTransport : public Transport {
public:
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
    else if (std::sscanf(line,"switch %d",&role) == 1 && role >= 0 && role <= 1) requestSwitch(role);
    else if (std::sscanf(line,"passkey %u",&pin) == 1 && pin <= 999999) blePasskey(pin);
    else if (!std::strcmp(line,"debug")) bleDebug();
    else puts("wifi on|off; status; pair|forget|reconnect 0|1|2; switch 0|1; calibrate windows|mac; passkey N; debug");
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
    for (;;) {
        uint8_t ch;
        if (uart_read_bytes(UART_NUM_0, &ch, 1, pdMS_TO_TICKS(100)) != 1) continue;
        if (ch == '\n' || ch == '\r') {
            if (n && n < sizeof buffer) { buffer[n] = 0; uartCommand(buffer); }
            n = 0;
        } else if (n < sizeof buffer) buffer[n++] = char(ch);
    }
}
}
void postInput(const InputEvent& event) {
    if (xQueueSend(inputs, &event, 0) != pdTRUE) dropped.fetch_or(1U << event.role);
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
bool requestSwitch(uint8_t target) { return target < 2 && xQueueSend(switches, &target, 0) == pdTRUE; }
void requestReboot(bool factory) {
    if (factory) factoryPending = true;
    rebootAt = esp_timer_get_time() + 700000;
    rebootPending = true;
}
cJSON* runtimeStatus() {
    xSemaphoreTake(stateLock, portMAX_DELAY);
    auto s = status;
    xSemaphoreGive(stateLock);
    auto* root = cJSON_CreateObject();
    cJSON_AddStringToObject(root,"version","0.1.0");
    cJSON_AddNumberToObject(root,"active",s.active);
    cJSON_AddNumberToObject(root,"input",int(s.input));
    cJSON_AddNumberToObject(root,"output",int(s.output));
    cJSON_AddNumberToObject(root,"apply",int(s.apply));
    cJSON_AddNumberToObject(root,"result",int(s.result));
    cJSON_AddNumberToObject(root,"failure",int(s.failure));
    cJSON_AddNumberToObject(root,"lastSwitchMs",s.switchedAt / 1000);
    cJSON_AddBoolToObject(root,"ready",s.ready);
    cJSON_AddBoolToObject(root,"usbReady",usbReady());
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
    if (!usbInit()) ESP_LOGE("km","USB init failed");
    if (!bleInit(config)) ESP_LOGE("km","BLE init failed");
    if (config.ledPin >= 0) gpio_set_direction(gpio_num_t(config.ledPin), GPIO_MODE_OUTPUT);
    if (xTaskCreate(serial,"km_uart",8192,nullptr,3,nullptr) != pdPASS)
        ESP_LOGE("km","Cannot start UART");
    HardwareTransport transport;
    VendorAdapter vendor;
    Router router(config, vendor, transport);
    uint32_t usbEpoch = usbGeneration(), bleEpoch = bleGeneration();
    unsigned published = 0;
    bool lastUsbReady = false, lastBleReady = false;
    int64_t saveAt = 0;
    ESP_LOGI("km","v0.1.0 started; type status or wifi on on UART");
    for (;;) {
        InputEvent event{};
        const bool received = xQueueReceive(inputs, &event, pdMS_TO_TICKS(2)) == pdTRUE;
        const auto usb = usbGeneration(), ble = bleGeneration();
        if (usb != usbEpoch) { router.outputLost(Link::Usb); usbEpoch = usb; }
        if (ble != bleEpoch) { router.outputLost(Link::Ble); bleEpoch = ble; }
        auto overflow = dropped.exchange(0);
        if (overflow) {
            xQueueReset(inputs);
            router.quiesce();
            ESP_LOGW("km","Input overload, cleared pending reports");
        } else if (received) {
            if (event.kind == InputEvent::Lost) router.inputLost(event.role == 0);
            else {
                const auto& report = event.report;
                if (report.keyboard) router.keyboard(report.keys);
                if (report.mouse) router.pointer(report.pointer);
                if (report.media) router.consumer(report.consumer);
            }
        }
        uint8_t target;
        if (xQueueReceive(switches,&target,0) == pdTRUE) router.switchDevice(target);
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
        if (router.last != status.result && router.last >= SwitchResult::Unavailable) {
            status.failure = router.last;
            ESP_LOGW("km","Switch failed reason=%d layout=%d", int(router.last), int(router.layout.last));
        }
        if (router.last != status.result && router.last == SwitchResult::Ok)
            ESP_LOGI("km","Target=%u input=%d output=%d layout=%d",
                     status.active, int(router.layout.input), int(router.layout.output), int(router.layout.last));
        status.result = router.last;
        status.apply = router.layout.last;
        status.ready = transport.ready(config.profiles[router.active].link);
        if (saveAt && now >= saveAt && !stagedPending) {
            if (!saveConfig(config)) ESP_LOGE("km","Cannot save last target");
            saveAt = 0;
        }
        xSemaphoreGive(stateLock);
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
    }
}
}
extern "C" void app_main() { km::run(); }
