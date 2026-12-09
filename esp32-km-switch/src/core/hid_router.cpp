#include "hid_router.h"
#include <algorithm>
namespace km {
bool Router::neutral(Link link) {
    const uint8_t zero[8]{};
    return tx.send(link, Keys, zero, 8) &&
           tx.send(link, Mouse, zero, 5) &&
           tx.send(link, Consumer, zero, 2);
}
SwitchResult Router::switchDevice(uint8_t target) {
    if (target > 1) return last = SwitchResult::Unavailable;
    if (target == active) return last = SwitchResult::Same;
    const auto& oldProfile = config.profiles[active];
    const auto& newProfile = config.profiles[target];
    if (!tx.ready(newProfile.link)) return last = SwitchResult::Unavailable;
    const bool heldMouse = pending.buttons != 0 || mouseSuppress;
    pending = {};
    desiredKeys = {};
    desiredConsumer = 0;
    keysDirty = mouseDirty = consumerDirty = false;
    suppress = true;
    mouseSuppress = heldMouse;
    needsNeutral[static_cast<uint8_t>(oldProfile.link)] = true;
    if (tx.ready(oldProfile.link)) {
        if (!neutral(oldProfile.link)) return last = SwitchResult::ReleaseFailed;
        needsNeutral[static_cast<uint8_t>(oldProfile.link)] = false;
    }
    needsNeutral[static_cast<uint8_t>(newProfile.link)] = true;
    if (!neutral(newProfile.link)) return last = SwitchResult::ReleaseFailed;
    const auto previousInput = layout.input;
    const auto result = layout.apply(newProfile);
    if (!applied(result) || !tx.ready(newProfile.link)) {
        if (layout.input != previousInput || result == Apply::VendorApplied)
            layout.rollback(oldProfile, previousInput);
        else layout.output = layoutFor(oldProfile.os);
        return last = applied(result) ? SwitchResult::Unavailable : SwitchResult::LayoutFailed;
    }
    needsNeutral[static_cast<uint8_t>(newProfile.link)] = false;
    active = target;
    ++switches;
    return last = SwitchResult::Ok;
}
bool Router::send(Report id, const uint8_t* bytes, size_t length) {
    const auto link = config.profiles[active].link;
    return tx.ready(link) && !needsNeutral[static_cast<uint8_t>(link)] && tx.send(link, id, bytes, length);
}
void Router::keyboard(const Keyboard& keys) {
    const bool empty = std::all_of(keys.begin(), keys.end(), [](auto k) { return k == 0; });
    if (suppress) {
        if (empty) suppress = false;
        return;
    }
    for (uint8_t i = 0; i < 2; ++i) {
        const auto shortcut = config.profiles[i].shortcut;
        if (keys[0] == shortcut.modifiers &&
            std::find(keys.begin() + 2, keys.end(), shortcut.key) != keys.end()) {
            suppress = true;
            desiredKeys = {};
            keysDirty = true;
            switchDevice(i);
            poll();
            return;
        }
    }
    const bool modifiersOnly = std::all_of(keys.begin() + 2, keys.end(), [](auto k) { return !k; });
    if (modifiersOnly && keys[0])
        for (const auto& profile : config.profiles)
            if ((keys[0] & profile.shortcut.modifiers) == keys[0] && !desiredKeys[0]) return;
    desiredKeys = layout.convert(keys);
    keysDirty = true;
    poll();
}
void Router::pointer(Pointer p) {
    if (mouseSuppress) {
        if (!p.buttons) mouseSuppress = false;
        p.buttons = 0;
    }
    if (!tx.ready(config.profiles[active].link)) { pending = {}; return; }
    auto add = [](int32_t a, int32_t b) {
        return static_cast<int32_t>(std::clamp(int64_t(a) + b, int64_t(-1048576), int64_t(1048576)));
    };
    pending = {p.buttons, add(pending.x,p.x), add(pending.y,p.y),
               add(pending.wheel,p.wheel), add(pending.pan,p.pan)};
    mouseDirty = true;
    poll();
}
void Router::consumer(uint16_t usage) {
    if (suppress && usage) return;
    desiredConsumer = usage;
    consumerDirty = true;
    poll();
}
void Router::quiesce() {
    inputLost(true);
    inputLost(false);
    needsNeutral[0] = needsNeutral[1] = true;
    poll();
}
void Router::inputLost(bool keyboardInput) {
    if (keyboardInput) {
        desiredKeys = {};
        desiredConsumer = 0;
        suppress = false;
        keysDirty = consumerDirty = true;
    } else {
        pending = {};
        mouseSuppress = false;
        mouseDirty = true;
    }
    poll();
}
void Router::outputLost(Link link) {
    needsNeutral[static_cast<uint8_t>(link)] = true;
    if (config.profiles[active].link != link) return;
    mouseSuppress = mouseSuppress || pending.buttons;
    pending = {};
    desiredKeys = {};
    desiredConsumer = 0;
    keysDirty = mouseDirty = consumerDirty = false;
}
void Router::poll() {
    const auto link = config.profiles[active].link;
    for (auto candidate : {Link::Ble, Link::Usb}) {
        auto i = static_cast<uint8_t>(candidate);
        bool ready = tx.ready(candidate);
        if (!ready && readyBefore[i]) outputLost(candidate);
        readyBefore[i] = ready;
        if (ready && needsNeutral[i]) needsNeutral[i] = !neutral(candidate);
    }
    if (!tx.ready(link)) {
        outputLost(link);
        return;
    }
    if (keysDirty && send(Keys, desiredKeys.data(), desiredKeys.size())) keysDirty = false;
    const uint8_t media[]{uint8_t(desiredConsumer), uint8_t(desiredConsumer >> 8)};
    if (consumerDirty && send(Consumer, media, sizeof media)) consumerDirty = false;
    auto chunk = [](int32_t n) { return std::clamp<int32_t>(n, -127, 127); };
    if (mouseDirty) {
        const int x = chunk(pending.x), y = chunk(pending.y);
        const int w = chunk(pending.wheel), p = chunk(pending.pan);
        const uint8_t bytes[]{pending.buttons, uint8_t(x), uint8_t(y), uint8_t(w), uint8_t(p)};
        if (send(Mouse, bytes, sizeof bytes)) {
            pending.x -= x; pending.y -= y; pending.wheel -= w; pending.pan -= p;
            mouseDirty = pending.x || pending.y || pending.wheel || pending.pan;
        }
    }
}
}
