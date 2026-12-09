#pragma once
#include <cstddef>
#include "keyboard_layout_controller.h"
namespace km {
enum Report : uint8_t { Keys = 1, Mouse, Consumer };
class Transport {
public:
    virtual ~Transport() = default;
    virtual bool ready(Link) = 0;
    virtual bool send(Link, Report, const uint8_t*, size_t) = 0;
};
enum class SwitchResult { Ok, Same, Unavailable, ReleaseFailed, LayoutFailed };
struct Pointer { uint8_t buttons; int32_t x, y, wheel, pan; };
class Router {
public:
    Router(Config& c, VendorAdapter& v, Transport& t)
        : active(c.remember ? c.lastTarget : c.defaultTarget), layout(c, v), config(c), tx(t) {
        layout.apply(config.profiles[active]);
    }
    SwitchResult switchDevice(uint8_t target);
    void keyboard(const Keyboard& keys);
    void pointer(Pointer p);
    void consumer(uint16_t usage);
    void poll();
    void inputLost(bool keyboard);
    void quiesce();
    void outputLost(Link link);
    uint8_t active;
    KeyboardLayoutController layout;
    SwitchResult last = SwitchResult::Same;
    unsigned switches = 0;
private:
    bool neutral(Link link);
    bool send(Report id, const uint8_t* bytes, size_t length);
    Config& config;
    Transport& tx;
    bool suppress = false;
    bool mouseSuppress = false;
    bool readyBefore[2]{};
    bool needsNeutral[2]{true, true};
    Keyboard desiredKeys{};
    uint16_t desiredConsumer = 0;
    Pointer pending{};
    bool keysDirty = false, consumerDirty = false, mouseDirty = false;
};
}
