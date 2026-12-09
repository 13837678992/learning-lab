#pragma once
#include "core/hid_router.h"
#include "input/hid_parser.h"
#include <atomic>
#include "output/usb_state.h"

namespace km {
struct InputEvent {
    enum Kind : uint8_t { Report, Lost } kind;
    uint8_t role;
    Input report;
    int64_t receivedAt = 0;
};
void postInput(const InputEvent&);
void wakeRouter();
void enableDiagnostics();
void bleCallbackTiming(int64_t elapsedUs);
UsbState usbState();
void usbPointerComplete(bool ok);
bool usbInit();
bool usbReady();
uint32_t usbGeneration();
bool usbSend(uint8_t, const uint8_t*, size_t);
bool bleInit(const Config&);
bool bleReady();
struct BleTiming { uint16_t interval, latency, timeout; };
BleTiming bleTiming(uint8_t role);
uint32_t bleGeneration();
bool bleSend(Report, const uint8_t*, size_t);
void blePair(uint8_t role);
void bleForget(uint8_t role);
void blePasskey(uint32_t passkey);
void bleReconnect(uint8_t role);
void bleDebug(int64_t until);
void setBleDiag(bool enabled);
bool bleConnected(uint8_t role);
bool bleBound(uint8_t role);
void bleIdentity(uint8_t role, char (&out)[24]);
}
