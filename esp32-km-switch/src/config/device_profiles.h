#pragma once
#include <array>
#include <cstdint>

namespace km {
enum class OS : uint8_t { Mac, Windows };
enum class Link : uint8_t { Ble, Usb };
enum class Layout : uint8_t { Unknown, Mac, Windows };
enum class Action : uint8_t { FnA, FnS };
enum class Strategy : uint8_t { Auto, Software, Vendor };
struct Shortcut { uint8_t modifiers, key; };
struct Profile { char name[32]; OS os; Link link; Action action; Shortcut shortcut; };
struct Mapping { Layout input, output; uint8_t from, to; };

constexpr Profile DEVICE_A{"MacBook", OS::Mac, Link::Ble, Action::FnA, {3, 0x44}};
constexpr Profile DEVICE_B{"Windows-PC", OS::Windows, Link::Usb, Action::FnS, {3, 0x45}};
constexpr Shortcut WIFI_SHORTCUT{3, 0x20}; // Ctrl+Shift+3
constexpr char BLE_DEVICE_NAME[] = "ESP32-KM-Switch";
constexpr char KEYBOARD_NAME[] = "";
constexpr char MOUSE_NAME[] = "";
struct Config {
    uint32_t version = 2;
    Profile profiles[2]{DEVICE_A, DEVICE_B};
    char bleName[32]{};
    char keyboardName[32]{};
    char mouseName[32]{};
    Layout input = Layout::Windows;
    Layout lastOutput = Layout::Unknown;
    Strategy strategy = Strategy::Auto;
    uint8_t defaultTarget = 1, lastTarget = 1;
    uint8_t reconnect = 1, remember = 1;
    int8_t ledPin = -1;
    uint8_t ledActiveHigh = 1;
    Mapping maps[16]{};
    alignas(4) Shortcut alternate[2]{{3, 0x1e}, {3, 0x1f}};
    uint8_t wifiBoot = 0;
    constexpr Config() {
        for (unsigned i = 0; i < sizeof BLE_DEVICE_NAME; ++i) bleName[i] = BLE_DEVICE_NAME[i];
        for (unsigned i = 0; i < sizeof KEYBOARD_NAME; ++i) keyboardName[i] = KEYBOARD_NAME[i];
        for (unsigned i = 0; i < sizeof MOUSE_NAME; ++i) mouseName[i] = MOUSE_NAME[i];
    }
};
constexpr Layout layoutFor(OS os) { return os == OS::Mac ? Layout::Mac : Layout::Windows; }
constexpr Action actionFor(OS os) { return os == OS::Mac ? Action::FnA : Action::FnS; }
bool valid(const Config& c);
}
