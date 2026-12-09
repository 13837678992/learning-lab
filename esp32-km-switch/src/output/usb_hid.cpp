#include "descriptors.h"
#include "runtime.h"
#include "tinyusb.h"
#include "tusb.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <atomic>
#include <algorithm>

namespace {
std::atomic<bool> initialized{false};
std::atomic<uint32_t> generation{0};
uint8_t currentReports[3][8]{};
portMUX_TYPE reportsLock = portMUX_INITIALIZER_UNLOCKED;
void clearReports() {
    portENTER_CRITICAL(&reportsLock);
    for (auto& report : currentReports) std::fill_n(report, 8, 0);
    portEXIT_CRITICAL(&reportsLock);
}
constexpr uint8_t usbConfig[] = {
    TUD_CONFIG_DESCRIPTOR(1, 1, 0, TUD_CONFIG_DESC_LEN + TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(0, 0, HID_ITF_PROTOCOL_NONE, sizeof(km::reportMap), 0x81, 16, 1),
};
const char* strings[] = {"\x09\x04", "Espressif", "ESP32-KM-Switch", "KM-0.1.0"};
}

extern "C" {
uint8_t const* tud_hid_descriptor_report_cb(uint8_t) { return km::reportMap; }
uint16_t tud_hid_get_report_cb(uint8_t, uint8_t id, hid_report_type_t type, uint8_t* out, uint16_t len) {
    constexpr uint8_t sizes[]{8, 5, 2};
    if (type != HID_REPORT_TYPE_INPUT || id < 1 || id > 3) return 0;
    auto count = std::min(len, uint16_t(sizes[id - 1]));
    portENTER_CRITICAL(&reportsLock);
    std::copy_n(currentReports[id - 1], count, out);
    portEXIT_CRITICAL(&reportsLock);
    return count;
}
void tud_hid_set_report_cb(uint8_t, uint8_t, hid_report_type_t, uint8_t const*, uint16_t) {
    // The descriptor exposes no host-writable HID reports.
}
void tud_mount_cb() { clearReports(); ++generation; km::wakeRouter(); }
void tud_umount_cb() { ++generation; km::wakeRouter(); }
void tud_suspend_cb(bool) { ++generation; km::wakeRouter(); }
void tud_resume_cb() { clearReports(); ++generation; km::wakeRouter(); }
void tud_hid_report_complete_cb(uint8_t, uint8_t const* report, uint16_t length) {
    if (length && report[0] == km::Mouse) km::usbPointerComplete(true);
    km::wakeRouter();
}
void tud_hid_report_failed_cb(uint8_t, hid_report_type_t type, uint8_t const*, uint16_t) {
    if (type == HID_REPORT_TYPE_INPUT) km::usbPointerComplete(false);
    // Force neutral state on the next routing pass if the transfer failed.
    ++generation;
    km::wakeRouter();
}
}

namespace km {
bool usbInit() {
    tinyusb_config_t c{};
    c.configuration_descriptor = usbConfig;
    c.string_descriptor = strings;
    c.string_descriptor_count = 4;
    initialized = tinyusb_driver_install(&c) == ESP_OK;
    return initialized;
}
UsbState usbState() {
    if (!initialized) return {};
    return {true, tud_connected(), tud_mounted(), tud_suspended(), tud_hid_ready()};
}
bool usbReady() { return usbState().available(); }
uint32_t usbGeneration() { return generation; }
bool usbSend(uint8_t id, const uint8_t* data, size_t length) {
    const auto session = generation.load();
    const auto usb = usbState();
    if (!usb.available() || !usb.endpointReady || session != generation ||
        !tud_hid_report(id, data, length)) return false;
    portENTER_CRITICAL(&reportsLock);
    if (session == generation) {
        std::copy_n(data, length, currentReports[id - 1]);
        if (id == Mouse) std::fill_n(currentReports[id - 1] + 1, 4, 0);
    }
    portEXIT_CRITICAL(&reportsLock);
    return generation == session;
}
}
