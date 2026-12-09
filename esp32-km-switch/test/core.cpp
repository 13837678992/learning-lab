#include "config/device_profiles.h"
#include "core/hid_router.h"
#include "input/hid_parser.h"
#include "output/descriptors.h"
#include "output/usb_state.h"
#include "core/perf.h"
#include "core/uart_line.h"
#include <algorithm>
#include <cassert>
#include <cstring>
#include <iostream>
#include <vector>
using namespace km;
namespace {
struct Sent {
    Link link;
    Report id;
    std::vector<uint8_t> data;
};
struct Wire : Transport {
    bool online[2]{true,true};
    bool reject = false, usbOneAtATime = false, usbBusy = false, rejectBle = false;
    int64_t now = 0;
    unsigned motionDiscards = 0;
    UsbState usb{true,true,true,false,true};
    bool physicalUsb = false;
    ReportRate mouseSent;
    int64_t timeUs() override { return now; }
    void motionDropped() override { ++motionDiscards; }
    void pointerResult(Link, bool sent) override { if (sent) mouseSent.add(now); }
    SwitchResult unavailable(Link l) override {
        return l == Link::Usb && physicalUsb ? usb.unavailable() : SwitchResult::Unavailable;
    }
    std::vector<Sent> reports;
    bool ready(Link l) override { return l == Link::Usb && physicalUsb ? usb.available() : online[int(l)]; }
    bool send(Link l, Report id, const uint8_t* data, size_t n) override {
        if (!ready(l) || reject || (l == Link::Ble && rejectBle)) return false;
        if (l == Link::Usb && usbOneAtATime) {
            if (usbBusy) return false;
            usbBusy = true;
        }
        reports.push_back({l,id,{data,data+n}});
        return true;
    }
};
struct Verified : VendorAdapter {
    std::vector<Action> calls;
    Apply response = Apply::VendorApplied;
    Wire* disconnect = nullptr;
    bool supported() const override { return true; }
    Apply apply(Action a) override {
        calls.push_back(a);
        if (disconnect && a == Action::FnA) disconnect->online[int(Link::Ble)] = false;
        return response;
    }
};
Keyboard key(uint8_t modifiers, uint8_t usage = 0) { return {modifiers,0,usage}; }
bool zero(const Sent& report) {
    return std::all_of(report.data.begin(),report.data.end(),[](auto x){return x == 0;});
}
void configuration() {
    Config c;
    assert(valid(c));
    std::strcpy(c.profiles[0].name,"Windows label on Mac");
    std::strcpy(c.profiles[1].name,"Mac label on Windows");
    std::strcpy(c.bleName,"Bridge-local");
    assert(valid(c) && c.profiles[0].os == OS::Mac && c.profiles[0].link == Link::Ble);
    assert(c.profiles[1].os == OS::Windows && c.profiles[1].link == Link::Usb);
    c.profiles[0].action = Action::FnS;
    assert(!valid(c));
    c.profiles[0].os = OS::Windows;
    assert(valid(c));
    c.profiles[0].link = Link::Usb;
    assert(!valid(c));
    c.profiles[0] = DEVICE_A;
    c.profiles[0].shortcut = c.profiles[1].shortcut;
    assert(!valid(c));
    c.profiles[0] = DEVICE_A;
    c.version = 99;
    assert(!valid(c));
    c = Config{};
    std::memset(c.bleName, 'x', sizeof c.bleName);
    assert(!valid(c));
}
void switching() {
    Config c;
    VendorAdapter vendor;
    Wire wire;
    Router router(c,vendor,wire);
    assert(router.active == 1);
    router.poll();
    wire.reports.clear();
    router.keyboard(key(1));
    router.keyboard(key(3));
    assert(wire.reports.empty());
    router.pointer({1,10,-12,0,0});
    assert(wire.reports.back().link == Link::Usb);
    router.keyboard(key(3,0x44));
    assert(router.active == 0 && router.switches == 1 && router.layout.output == Layout::Mac);
    assert(router.layout.last == Apply::SoftwareApplied);
    assert(wire.reports.size() == 7);
    for (size_t i=1;i<wire.reports.size();++i) {
        assert(zero(wire.reports[i]));
        assert(wire.reports[i].link == (i <= 3 ? Link::Usb : Link::Ble));
    }
    router.keyboard(key(3,0x44));
    router.keyboard(key(1));
    assert(router.switches == 1 && wire.reports.size() == 7);
    router.pointer({1,2,0,0,0});
    assert(wire.reports.back().link == Link::Ble && wire.reports.back().data[0] == 0);
    router.pointer({});
    router.keyboard({});
    router.keyboard(key(4,6));
    assert(wire.reports.back().link == Link::Ble && wire.reports.back().data[0] == 8);
    router.consumer(0xe9);
    assert(wire.reports.back().id == Consumer && wire.reports.back().data[0] == 0xe9);
    router.keyboard(key(3,0x45));
    assert(router.active == 1 && router.layout.output == Layout::Windows);
    router.keyboard({});
    router.keyboard(key(4,6));
    assert(wire.reports.back().link == Link::Usb && wire.reports.back().data[0] == 4);
    for (unsigned i=0;i<100;++i) {
        assert(router.switchDevice(i&1) == SwitchResult::Ok);
        router.keyboard({});
    }
    assert(router.switches == 102);
}
void layoutControl() {
    Config c;
    Wire wire;
    Verified vendor;
    Router router(c,vendor,wire);
    assert(vendor.calls == std::vector<Action>{Action::FnS});
    router.poll();
    wire.online[int(Link::Ble)] = false;
    assert(router.switchDevice(0) == SwitchResult::Unavailable && vendor.calls.size() == 1);
    wire.online[int(Link::Ble)] = true;
    assert(router.switchDevice(0) == SwitchResult::Ok);
    assert(vendor.calls.back() == Action::FnA && router.layout.input == Layout::Mac);
    assert(router.layout.convert(key(4,6))[0] == 4);
    assert(router.switchDevice(0) == SwitchResult::Same && vendor.calls.size() == 2);
    assert(router.switchDevice(1) == SwitchResult::Ok && vendor.calls.back() == Action::FnS);
    vendor.disconnect = &wire;
    assert(router.switchDevice(0) == SwitchResult::Unavailable);
    assert(router.active == 1 && vendor.calls.back() == Action::FnS);
    assert(router.layout.input == Layout::Windows && router.layout.output == Layout::Windows);
    vendor.disconnect = nullptr;
    vendor.response = Apply::Timeout;
    wire.online[int(Link::Ble)] = true;
    assert(router.switchDevice(0) == SwitchResult::LayoutFailed);
    assert(router.layout.last == Apply::Timeout && router.layout.input == Layout::Unknown);
    assert(router.active == 1);
    VendorAdapter generic;
    KeyboardLayoutController layout(c,generic);
    layout.input = Layout::Unknown;
    assert(layout.apply(c.profiles[0]) == Apply::InputUnknown);
    assert(layout.convert(key(4,6)) == key(4,6));
    c.strategy = Strategy::Vendor;
    assert(layout.apply(c.profiles[0]) == Apply::Unsupported);
    c.strategy = Strategy::Software;
    layout.input = Layout::Windows;
    assert(layout.apply(c.profiles[0]) == Apply::SoftwareApplied);
    assert(layout.convert(key(0x57,6))[0] == 0x9b);
    assert(layout.convert(key(0xa8,6))[0] == 0x64);
    c.maps[0] = {Layout::Windows,Layout::Mac,6,7};
    assert(layout.convert(key(0x44,6)) == key(0x88,7));
}
void connectionAndMotion() {
    Config c;
    VendorAdapter vendor;
    Wire wire;
    Router router(c,vendor,wire);
    router.poll();
    wire.reports.clear();
    for (auto link : {Link::Usb,Link::Ble}) {
        wire.online[int(link)] = false;
        router.poll();
        wire.online[int(link)] = true;
        router.poll();
        assert(wire.reports.size() == 3);
        for (const auto& r : wire.reports) assert(r.link == link && zero(r));
        wire.reports.clear();
    }
    router.pointer({4,330,-204,128,-130});
    router.poll();
    router.poll();
    int x=0,y=0,w=0,p=0;
    for (auto& r : wire.reports) {
        assert(r.id == Mouse && r.data[0] == 4);
        x+=int8_t(r.data[1]); y+=int8_t(r.data[2]); w+=int8_t(r.data[3]); p+=int8_t(r.data[4]);
    }
    assert(x == 330 && y == -204 && w == 128 && p == -130);
    wire.reject = true;
    router.pointer({16,INT32_MAX,INT32_MIN,0,0});
    router.pointer({16,INT32_MAX,INT32_MIN,0,0});
    assert(router.switchDevice(0) == SwitchResult::Ok && router.active == 0);
    wire.reject = false;
    router.poll();
    assert(router.switchDevice(0) == SwitchResult::Same);
    wire.reports.clear();
    router.pointer({16,0,0,0,0});
    assert(wire.reports.empty()); // Held buttons were already neutralized.
    router.pointer({0,0,0,0,0});
    router.pointer({1,0,0,0,0});
    router.inputLost(false);
    assert(wire.reports.size() == 2 && zero(wire.reports.back()));
}
void windowsEnumeration() {
    Config c;
    c.lastTarget = 0;
    Wire wire;
    wire.physicalUsb = wire.usbOneAtATime = true;
    wire.usb = {true,true,false,false,false};
    VendorAdapter vendor;
    Router router(c,vendor,wire);
    assert(!wire.usb.available());
    assert(router.keyboard(key(3,0x45)) == ShortcutHit::Primary);
    assert(router.last == SwitchResult::UsbNotMounted && router.active == 0);
    assert(router.keyboard(key(3,0x45)) == ShortcutHit::None);
    router.keyboard(key(3));
    wire.usb.mounted = true;
    wire.usb.suspended = true;
    assert(router.keyboard(key(3,0x1f)) == ShortcutHit::Alternate);
    assert(router.last == SwitchResult::UsbSuspended);
    router.keyboard(key(3));
    wire.usb.suspended = false;
    assert(wire.usb.available() && !wire.usb.endpointReady);
    wire.usbBusy = true;
    wire.rejectBle = true; // Old link cannot submit releases yet.
    wire.reports.clear();
    assert(router.keyboard(key(3,0x45)) == ShortcutHit::Primary);
    assert(router.active == 1 && router.last == SwitchResult::Ok && router.releasePending());
    router.pointer({0,3,0,0,0});
    assert(wire.reports.empty());
    for (auto report : {Keys,Mouse,Consumer,Mouse}) {
        wire.usbBusy = false;
        const auto previous = wire.reports.size();
        router.poll();
        assert(wire.reports.size() == previous+1);
        assert(wire.reports.back().link == Link::Usb && wire.reports.back().id == report);
    }
    assert(wire.reports.back().data[1] == 3);
    wire.rejectBle = false;
    router.keyboard(key(3));
    assert(router.keyboard(key(3,0x1e)) == ShortcutHit::Alternate && router.active == 0);
    router.keyboard({});
    assert(router.keyboard(key(3,0x20)) == ShortcutHit::Wifi && router.active == 0);
}
void highRateMotion() {
    Config c;
    VendorAdapter vendor;
    Wire wire;
    Router router(c,vendor,wire);
    router.poll();
    wire.reports.clear();
    for (int n = 0; n < 125; ++n) {
        wire.now += 8000;
        router.pointer({0, 1, -1, 0, 0});
        router.poll();
    }
    assert(wire.mouseSent.count == 125 && wire.mouseSent.p95Ms() == 8);
    assert(wire.mouseSent.meanMs() == 8 && wire.reports.size() == 125);
    wire.reject = true;
    router.pointer({0, 40, 0, 0, 0});
    wire.now += 45000;
    wire.reject = false;
    router.pointer({0, 2, 0, 0, 0});
    assert(wire.motionDiscards == 1 && wire.reports.back().data[1] == 2);
    assert(std::count_if(wire.reports.begin(), wire.reports.end(), [](auto& r){ return r.data[1] == 40; }) == 0);
}
void descriptors() {
    HidMap parser;
    assert(parser.parse(reportMap,sizeof reportMap) && parser.keyboard && parser.mouse);
    Input out;
    const uint8_t keys[]{0x44,0,4,0x52,0x44,0,0,0};
    assert(parser.decode(Keys,keys,sizeof keys,out) && out.keyboard && out.keys[3] == 0x52);
    assert(!parser.decode(Keys,keys,3,out));
    const uint8_t mouse[]{0x19,100,0x9c,0x7f,0x81};
    assert(parser.decode(Mouse,mouse,sizeof mouse,out) && out.mouse);
    assert(out.pointer.buttons == 0x19 && out.pointer.x == 100 && out.pointer.y == -100);
    assert(out.pointer.wheel == 127 && out.pointer.pan == -127);
    const uint8_t media[]{0xe9,0};
    assert(parser.decode(Consumer,media,sizeof media,out) && out.media && out.consumer == 0xe9);
    const uint8_t wide[]{0x05,1,0x09,2,0xa1,1,0x09,0x30,0x09,0x31,0x16,0,0x80,0x26,0xff,0x7f,
                         0x75,16,0x95,2,0x81,6,0xc0};
    const uint8_t raw[]{0xff,0x7f,0,0x80};
    assert(parser.parse(wide,sizeof wide));
    assert(parser.decode(0,raw,sizeof raw,out) && out.pointer.x == 32767 && out.pointer.y == -32768);
    for (size_t i=0;i<sizeof reportMap;++i) parser.parse(reportMap,i);
}
}
void uartEditing() {
    UartLine line;
    std::vector<std::string> commands;
    auto feed = [&](const std::string& bytes) {
        for (auto ch : bytes)
            if (line.feed(ch) == UartLine::Ready) commands.emplace_back(line.text());
    };
    feed("  \tlog ofx\bf \t\r\nstaZ\x7f" "tus\nswitch 0\rswitch 1\n\n");
    assert((commands == std::vector<std::string>{"log off","status","switch 0","switch 1",""}));
    feed(std::string(96, 'x') + "\bhelp");
    assert(line.editing() && line.feed('\n') == UartLine::Overflow);
    feed("help\n");
    assert(!line.editing() && commands.back() == "help");
}
int main() {
    configuration();
    switching();
    layoutControl();
    connectionAndMotion();
    descriptors();
    windowsEnumeration();
    highRateMotion();
    uartEditing();
    std::cout << "PASS: configuration, routing, layout, connection recovery, HID descriptors\n";
}
