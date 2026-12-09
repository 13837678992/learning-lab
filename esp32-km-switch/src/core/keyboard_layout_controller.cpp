#include "keyboard_layout_controller.h"
#include <cstddef>
namespace km {
Apply KeyboardLayoutController::apply(const Profile& profile) {
    passthrough = false;
    const auto desired = layoutFor(profile.os);
    last = Apply::Unsupported;
    if (config.strategy != Strategy::Software && vendor.supported()) {
        last = vendor.apply(profile.action);
        if (last == Apply::VendorApplied) {
            input = output = desired;
            passthrough = true;
            return last;
        }
        if (last != Apply::Unsupported) {
            input = Layout::Unknown;
            return last;
        }
    }
    if (config.strategy == Strategy::Vendor) return last;
    if (input == Layout::Unknown) return last = Apply::InputUnknown;
    output = desired;
    return last = Apply::SoftwareApplied;
}
void KeyboardLayoutController::rollback(const Profile& profile, Layout previousInput) {
    if (previousInput != Layout::Unknown && vendor.supported() &&
        vendor.apply(previousInput == Layout::Mac ? Action::FnA : Action::FnS) == Apply::VendorApplied)
        input = previousInput;
    else input = Layout::Unknown;
    output = layoutFor(profile.os);
}
Keyboard KeyboardLayoutController::convert(Keyboard keys) const {
    if (passthrough || input == Layout::Unknown || output == Layout::Unknown) return keys;
    if (input != output) {
        const auto modifiers = keys[0];
        keys[0] = (modifiers & 0x33) | ((modifiers & 0x44) << 1) | ((modifiers & 0x88) >> 1);
    }
    for (size_t i = 2; i < keys.size(); ++i)
        for (const auto& m : config.maps)
            if (m.from && m.input == input && m.output == output && keys[i] == m.from) {
                keys[i] = m.to;
                break;
            }
    return keys;
}
}
