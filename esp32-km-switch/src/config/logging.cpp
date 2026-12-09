#include "logging.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "nvs.h"
#include <atomic>
#include <cstdarg>
#include <cstdio>
#include <cstring>

namespace km {
namespace {
struct Module { const char* name; const char* tags[10]; };
constexpr Module modules[]{
    {"nimble", {"NimBLE","km-ble"}},
    {"hid", {"km-hid-in","km-hid-out"}},
    {"usb", {"km-usb","TinyUSB","tusb_tsk","tusb_desc","USB_PHY","usb_phy"}},
    {"router", {"km-router"}},
    {"switch", {"km-switch"}},
    {"wifi", {"km-wifi","wifi","wifi_init","esp_netif_lwip","httpd","httpd_uri","httpd_txrx"}},
};
constexpr uint8_t allModules = (1 << 6) - 1;
constexpr uint8_t defaultModules = allModules;
constexpr const char* levels[]{"off","error","warn","info","debug"};
constexpr char ns[] = "km_logging";
struct LogLine { char text[320]; };
QueueHandle_t logs, notices;
std::atomic<unsigned> dropped{0};
std::atomic<unsigned> level{ESP_LOG_INFO}, mask{defaultModules};

int enqueueLog(const char* format, va_list args) {
    if (!level || !logs || !uxQueueSpacesAvailable(logs)) {
        if (level) ++dropped;
        return 0;
    }
    LogLine line{};
    const int count = vsnprintf(line.text, sizeof line.text, format, args);
    if (count <= 0) return count;
    if (count >= int(sizeof line.text)) {
        line.text[sizeof line.text - 2] = '\n';
        line.text[sizeof line.text - 1] = 0;
    }
    if (level && xQueueSend(logs, &line, 0) != pdPASS) ++dropped;
    return count;
}
void applyLevels() {
    const auto global = esp_log_level_t(level.load());
    esp_log_level_set("*", global);
    for (unsigned i = 0; i < sizeof modules / sizeof modules[0]; ++i)
        for (auto* tag : modules[i].tags) {
            if (!tag) break;
            auto effective = mask & (1 << i) ? global : ESP_LOG_NONE;
            if (!std::strcmp(tag, "NimBLE") && effective > ESP_LOG_WARN) effective = ESP_LOG_WARN;
            esp_log_level_set(tag, effective);
        }
    // Pending background lines predate this policy.
    if (logs) xQueueReset(logs);
}
bool save(bool clear) {
    nvs_handle_t handle;
    if (nvs_open(ns, NVS_READWRITE, &handle) != ESP_OK) return false;
    const uint16_t value = (mask.load() << 8) | level.load();
    uint16_t previous = 0;
    const auto found = nvs_get_u16(handle, "policy", &previous);
    esp_err_t rc = ESP_OK;
    if (clear && found != ESP_ERR_NVS_NOT_FOUND) rc = nvs_erase_key(handle, "policy");
    if (!clear && (found != ESP_OK || previous != value)) rc = nvs_set_u16(handle, "policy", value);
    if (rc == ESP_OK && (clear || found != ESP_OK || previous != value)) rc = nvs_commit(handle);
    nvs_close(handle);
    return rc == ESP_OK;
}
}
void initLogging() {
    logs = xQueueCreate(16, sizeof(LogLine));
    notices = xQueueCreate(4, sizeof(int32_t));
    nvs_handle_t handle;
    if (nvs_open(ns, NVS_READONLY, &handle) == ESP_OK) {
        uint16_t value = 0;
        if (nvs_get_u16(handle, "policy", &value) == ESP_OK &&
            (value & 255) <= ESP_LOG_DEBUG && (value >> 8) <= allModules) {
            level = value & 255;
            mask = value >> 8;
        }
        nvs_close(handle);
    }
    applyLevels();
    esp_log_set_vprintf(enqueueLog);
}
bool hidLogsEnabled() {
    return level >= ESP_LOG_INFO && (mask & (1 << 1));
}
void pairingNotice(int32_t passkey) {
    if (notices) xQueueSend(notices, &passkey, 0);
}
void drainPairingNotices() {
    int32_t passkey;
    if (!notices || xQueueReceive(notices, &passkey, 0) != pdTRUE) return;
    if (passkey < 0) puts("\n[PAIR] Enter the peer's code with passkey N.");
    else std::printf("\n[PAIR] Code: %06ld\n", long(passkey));
    std::printf("ESP32-KM> ");
    fflush(stdout);
}
void drainLogs() {
    static int64_t next = 0;
    const auto now = esp_timer_get_time();
    LogLine line{};
    if (!level || now < next || !logs || xQueueReceive(logs, &line, 0) != pdTRUE) return;
    next = now + 40000;
    std::printf("\n%s", line.text);
    std::printf("ESP32-KM> ");
    fflush(stdout);
}
bool logCommand(const char* args) {
    if (!std::strcmp(args, "status")) {
        std::printf("level=%s ESP-IDF default=%d maximum=%d dropped=%u\n", levels[level],
                    CONFIG_LOG_DEFAULT_LEVEL, CONFIG_LOG_MAXIMUM_LEVEL, dropped.load());
        for (unsigned i = 0; i < sizeof modules / sizeof modules[0]; ++i) {
            std::printf("%s=%s", modules[i].name, mask & (1 << i) ? "on" : "off");
            for (auto* tag : modules[i].tags) {
                if (!tag) break;
                std::printf(" %s:%d", tag, esp_log_level_get(tag));
            }
            putchar('\n');
        }
        return true;
    }
    if (!std::strcmp(args, "save")) {
        puts(save(false) ? "[OK] Log policy saved." : "[ERROR] Could not save log policy.");
        return true;
    }
    if (!std::strcmp(args, "reset") || !std::strcmp(args, "on")) {
        level = ESP_LOG_INFO;
        mask = defaultModules;
        applyLevels();
        puts(!std::strcmp(args, "on") || save(true) ?
             "[OK] Default logging restored." : "[ERROR] Defaults applied; saved policy could not be removed.");
        return true;
    }
    for (unsigned i = 0; i < sizeof levels / sizeof levels[0]; ++i) {
        if (std::strcmp(args, levels[i])) continue;
        level = i;
        applyLevels();
        std::printf("[OK] Background logging: %s.\n", args);
        return true;
    }
    for (unsigned i = 0; i < sizeof modules / sizeof modules[0]; ++i) {
        const auto length = std::strlen(modules[i].name);
        if (std::strncmp(args, modules[i].name, length) || args[length] != ' ') continue;
        auto* setting = args + length + 1;
        if (!std::strcmp(setting, "on")) mask.fetch_or(1 << i);
        else if (!std::strcmp(setting, "off")) mask.fetch_and(~(1U << i));
        else return false;
        applyLevels();
        std::printf("[OK] %s logging: %s.\n", modules[i].name, setting);
        return true;
    }
    return false;
}
}
