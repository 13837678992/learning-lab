#include "device_profiles.h"
#include <cstring>
namespace km {
bool valid(const Config& c) {
    auto name = [](const char (&s)[32]) {
        if (!std::memchr(s, 0, sizeof s)) return false;
        for (auto p = s; *p; ++p) if (static_cast<unsigned char>(*p) < 32) return false;
        return true;
    };
    if (c.version != 2 || c.wifiBoot > 1 || c.defaultTarget > 1 || c.lastTarget > 1 ||
        c.input > Layout::Windows || c.lastOutput > Layout::Windows || c.strategy > Strategy::Vendor ||
        c.remember > 1 || c.reconnect > 1 || c.ledActiveHigh > 1 ||
        (c.ledPin != -1 && c.ledPin != 2 && c.ledPin != 48) ||
        !name(c.bleName) || !c.bleName[0] || !name(c.keyboardName) || !name(c.mouseName)) return false;
    for (const auto& p : c.profiles)
        if (!name(p.name) || !p.name[0] || p.os > OS::Windows || p.link > Link::Usb ||
            p.action != actionFor(p.os) || !p.shortcut.modifiers ||
            p.shortcut.key < 4 || p.shortcut.key > 0xdf) return false;
    const auto& a = c.profiles[0];
    const auto& b = c.profiles[1];
    if (a.link == b.link || (a.shortcut.key == b.shortcut.key &&
                            a.shortcut.modifiers == b.shortcut.modifiers)) return false;
    const Shortcut shortcuts[]{a.shortcut, b.shortcut, c.alternate[0], c.alternate[1]};
    for (unsigned i = 0; i < 4; ++i) {
        auto chord = shortcuts[i];
        if (i >= 2 && i <= 3 && chord.key == 0) continue;
        if (!chord.modifiers || chord.key < 4 || chord.key > 0xdf) return false;
        for (unsigned j = 0; j < i; ++j)
            if (chord.key == shortcuts[j].key && chord.modifiers == shortcuts[j].modifiers) return false;
    }
    for (const auto& m : c.maps) {
        if (!m.from) continue;
        if (m.input == Layout::Unknown || m.input > Layout::Windows ||
            m.output == Layout::Unknown || m.output > Layout::Windows ||
            m.from < 4 || m.from > 0xdf || m.to < 4 || m.to > 0xdf) return false;
    }
    return true;
}
}
