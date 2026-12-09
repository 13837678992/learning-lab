#include "hid_router.h"
#include <algorithm>
namespace km {
const char* switchName(SwitchResult r) {
    constexpr const char* names[]{"OK","ALREADY_ACTIVE","UNAVAILABLE","RELEASE_FAILED","LAYOUT_FAILED",
                                  "USB_NOT_MOUNTED","USB_SUSPENDED","BLE_NOT_READY","LAYOUT_UNKNOWN","SWITCH_BUSY"};
    return names[static_cast<unsigned>(r)];
}
void Router::neutral(Link link) {
    auto& next = neutralNext[static_cast<uint8_t>(link)];
    const uint8_t zero[8]{};
    constexpr size_t sizes[]{8, 5, 2};
    while (next <= Consumer && tx.send(link, Report(next), zero, sizes[next - 1])) ++next;
}
SwitchResult Router::switchDevice(uint8_t target) {
    ++attempts;
    attemptedTarget = target;
    attemptedFrom = active;
    attemptedLayout = false;
    if (target > 1) return last = SwitchResult::Unavailable;
    if (target == active) return last = SwitchResult::Same;
    const auto& oldProfile = config.profiles[active];
    const auto& newProfile = config.profiles[target];
    if (!tx.ready(newProfile.link)) return last = tx.unavailable(newProfile.link);
    const auto previousInput = layout.input;
    attemptedLayout = true;
    const auto result = layout.apply(newProfile);
    if (!applied(result) || !tx.ready(newProfile.link)) {
        if (layout.input != previousInput || result == Apply::VendorApplied)
            layout.rollback(oldProfile, previousInput);
        else layout.output = layoutFor(oldProfile.os);
        if (applied(result)) return last = tx.unavailable(newProfile.link);
        return last = result == Apply::InputUnknown ? SwitchResult::LayoutUnknown : SwitchResult::LayoutFailed;
    }
    const bool heldMouse = pending.buttons != 0 || mouseSuppress;
    clearMotion();
    pending = {};
    desiredKeys = {};
    desiredConsumer = 0;
    keysDirty = mouseDirty = consumerDirty = false;
    suppress = std::any_of(physicalKeys.begin(), physicalKeys.end(), [](auto k) { return k != 0; });
    mouseSuppress = heldMouse;
    neutralNext[static_cast<uint8_t>(oldProfile.link)] = Keys;
    neutralNext[static_cast<uint8_t>(newProfile.link)] = Keys;
    sentButtons = 0;
    active = target;
    ++switches;
    // Endpoint backpressure can defer release. Normal reports to the new
    // session remain gated until its own three neutral reports are submitted.
    if (tx.ready(oldProfile.link)) neutral(oldProfile.link);
    poll();
    return last = SwitchResult::Ok;
}
bool Router::send(Report id, const uint8_t* bytes, size_t length) {
    const auto link = config.profiles[active].link;
    return tx.ready(link) && neutralNext[static_cast<uint8_t>(link)] > Consumer &&
           tx.send(link, id, bytes, length);
}
ShortcutHit Router::keyboard(const Keyboard& keys) {
    physicalKeys = keys;
    auto held = [&](uint8_t key) {
        return key && std::find(keys.begin() + 2, keys.end(), key) != keys.end();
    };
    if (!held(chordLatch)) chordLatch = 0;
    auto match = [&](Shortcut shortcut) {
        return !chordLatch && keys[0] == shortcut.modifiers && held(shortcut.key);
    };
    auto consume = [&](Shortcut shortcut) {
        chordLatch = shortcut.key;
        suppress = true;
        desiredKeys = {};
        keysDirty = true;
    };
    for (uint8_t i = 0; i < 2; ++i) {
        if (match(config.profiles[i].shortcut)) {
            consume(config.profiles[i].shortcut);
            switchDevice(i);
            poll();
            return ShortcutHit::Primary;
        }
        if (match(config.alternate[i])) {
            consume(config.alternate[i]);
            switchDevice(i);
            poll();
            return ShortcutHit::Alternate;
        }
    }
    if (match(WIFI_SHORTCUT)) {
        consume(WIFI_SHORTCUT);
        poll();
        return ShortcutHit::Wifi;
    }
    const bool modifiersOnly = std::all_of(keys.begin() + 2, keys.end(), [](auto k) { return !k; });
    if (suppress) {
        if (modifiersOnly && !keys[0]) suppress = false;
        else return ShortcutHit::None;
    }
    if (modifiersOnly && keys[0] && !desiredKeys[0]) {
        auto prefix = [&](Shortcut s) { return s.key && (keys[0] & s.modifiers) == keys[0]; };
        if (prefix(WIFI_SHORTCUT)) return ShortcutHit::None;
        for (uint8_t i = 0; i < 2; ++i)
            if (prefix(config.profiles[i].shortcut) || prefix(config.alternate[i])) return ShortcutHit::None;
    }
    desiredKeys = layout.convert(keys);
    keysDirty = true;
    poll();
    return ShortcutHit::None;
}
void Router::pointer(Pointer p) {
    if (mouseSuppress) {
        if (!p.buttons) mouseSuppress = false;
        p.buttons = 0;
    }
    if (!tx.ready(config.profiles[active].link)) { clearMotion(); pending = {}; return; }
    const auto now = tx.timeUs();
    if (mouseDirty && now - motionSince > 40000) clearMotion();
    if (!pending.x && !pending.y && !pending.wheel && !pending.pan) motionSince = now;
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
    neutralNext[0] = neutralNext[1] = Keys;
    poll();
}
void Router::inputLost(bool keyboardInput) {
    if (keyboardInput) {
        desiredKeys = {};
        desiredConsumer = 0;
        suppress = false;
        chordLatch = 0;
        physicalKeys = {};
        keysDirty = consumerDirty = true;
    } else {
        clearMotion();
        pending = {};
        mouseSuppress = false;
        mouseDirty = true;
    }
    poll();
}
void Router::outputLost(Link link) {
    neutralNext[static_cast<uint8_t>(link)] = Keys;
    if (config.profiles[active].link != link) return;
    mouseSuppress = mouseSuppress || pending.buttons;
    clearMotion();
    pending = {};
    sentButtons = 0;
    desiredKeys = {};
    desiredConsumer = 0;
    keysDirty = mouseDirty = consumerDirty = false;
}
void Router::poll() {
    const auto link = config.profiles[active].link;
    for (auto candidate : {link, link == Link::Ble ? Link::Usb : Link::Ble}) {
        auto i = static_cast<uint8_t>(candidate);
        bool ready = tx.ready(candidate);
        if (!ready && readyBefore[i]) outputLost(candidate);
        readyBefore[i] = ready;
        if (ready && neutralNext[i] <= Consumer) neutral(candidate);
    }
    if (!tx.ready(link)) {
        outputLost(link);
        return;
    }
    if (keysDirty && send(Keys, desiredKeys.data(), desiredKeys.size())) keysDirty = false;
    const uint8_t media[]{uint8_t(desiredConsumer), uint8_t(desiredConsumer >> 8)};
    if (consumerDirty && send(Consumer, media, sizeof media)) consumerDirty = false;
    auto chunk = [](int32_t n) { return std::clamp<int32_t>(n, -127, 127); };
    if (mouseDirty && tx.timeUs() - motionSince > 40000) clearMotion();
    if (mouseDirty && neutralNext[int(link)] > Consumer) {
        if (!pending.x && !pending.y && !pending.wheel && !pending.pan &&
            pending.buttons == sentButtons) {
            mouseDirty = false;
            return;
        }
        const int x = chunk(pending.x), y = chunk(pending.y);
        const int w = chunk(pending.wheel), p = chunk(pending.pan);
        const uint8_t bytes[]{pending.buttons, uint8_t(x), uint8_t(y), uint8_t(w), uint8_t(p)};
        const bool sent = send(Mouse, bytes, sizeof bytes);
        tx.pointerResult(link, sent);
        if (sent) {
            sentButtons = pending.buttons;
            pending.x -= x; pending.y -= y; pending.wheel -= w; pending.pan -= p;
            mouseDirty = pending.x || pending.y || pending.wheel || pending.pan;
        }
    }
}
void Router::clearMotion() {
    if (pending.x || pending.y || pending.wheel || pending.pan) tx.motionDropped();
    pending.x = pending.y = pending.wheel = pending.pan = 0;
}
bool Router::releasePending() {
    return (tx.ready(Link::Usb) && neutralNext[int(Link::Usb)] <= Consumer) ||
           (tx.ready(Link::Ble) && neutralNext[int(Link::Ble)] <= Consumer);
}
bool Router::outputReady() {
    const auto link = config.profiles[active].link;
    return tx.ready(link) && neutralNext[int(link)] > Consumer;
}
bool Router::needsRetry() {
    const auto activeLink = config.profiles[active].link;
    return (tx.ready(activeLink) && (keysDirty || consumerDirty || mouseDirty)) ||
           (tx.ready(Link::Usb) && neutralNext[int(Link::Usb)] <= Consumer) ||
           (tx.ready(Link::Ble) && neutralNext[int(Link::Ble)] <= Consumer);
}
}
