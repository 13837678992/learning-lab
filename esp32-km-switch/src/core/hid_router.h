#pragma once
#include <cstddef>
#include "keyboard_layout_controller.h"
namespace km {
enum Report : uint8_t { Keys = 1, Mouse, Consumer };
enum class SwitchResult { Ok, Same, Unavailable, ReleaseFailed, LayoutFailed,
                          UsbNotMounted, UsbSuspended, BleNotReady, LayoutUnknown, Busy };
const char* switchName(SwitchResult result);
class Transport {
public:
    virtual ~Transport() = default;
    virtual bool ready(Link) = 0;
    virtual bool send(Link, Report, const uint8_t*, size_t) = 0;
    virtual SwitchResult unavailable(Link) { return SwitchResult::Unavailable; }
    virtual int64_t timeUs() { return 0; }
    virtual void motionDropped() {}
    virtual void pointerResult(Link, bool) {}
};
struct Pointer { uint8_t buttons; int32_t x, y, wheel, pan; };
enum class ShortcutHit : uint8_t { None, Primary, Alternate, Wifi };
class Router {
public:
    Router(Config& c, VendorAdapter& v, Transport& t)
        : active(c.remember ? c.lastTarget : c.defaultTarget), layout(c, v), config(c), tx(t) {
        layout.apply(config.profiles[active]);
    }
    SwitchResult switchDevice(uint8_t target);
    ShortcutHit keyboard(const Keyboard& keys);
    void pointer(Pointer p);
    void consumer(uint16_t usage);
    void poll();
    void inputLost(bool keyboard);
    void quiesce();
    void outputLost(Link link);
    bool needsRetry();
    bool releasePending();
    bool outputReady();
    uint8_t active;
    KeyboardLayoutController layout;
    SwitchResult last = SwitchResult::Same;
    unsigned switches = 0, attempts = 0;
    uint8_t attemptedTarget = 0, attemptedFrom = 0;
    bool attemptedLayout = false;
private:
    void neutral(Link link);
    bool send(Report id, const uint8_t* bytes, size_t length);
    void clearMotion();
    Config& config;
    Transport& tx;
    bool suppress = false;
    bool mouseSuppress = false;
    uint8_t chordLatch = 0, sentButtons = 0;
    bool readyBefore[2]{};
    uint8_t neutralNext[2]{Keys, Keys};
    Keyboard physicalKeys{}, desiredKeys{};
    uint16_t desiredConsumer = 0;
    Pointer pending{};
    int64_t motionSince = 0;
    bool keysDirty = false, consumerDirty = false, mouseDirty = false;
};
}
