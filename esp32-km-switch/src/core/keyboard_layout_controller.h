#pragma once
#include "input/keyboard_vendor_adapter.h"
namespace km {
using Keyboard = std::array<uint8_t, 8>;
class KeyboardLayoutController {
public:
    KeyboardLayoutController(const Config& c, VendorAdapter& v)
        : input(c.input), config(c), vendor(v) {}
    Apply apply(const Profile& profile);
    void rollback(const Profile& profile, Layout previousInput);
    Keyboard convert(Keyboard keys) const;
    Layout input, output = Layout::Unknown;
    Apply last = Apply::InputUnknown;
private:
    const Config& config;
    VendorAdapter& vendor;
    bool passthrough = false;
};
constexpr bool applied(Apply r) { return r == Apply::VendorApplied || r == Apply::SoftwareApplied; }
}
