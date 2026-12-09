#pragma once
#include "core/hid_router.h"
#include "input/hid_parser.h"
#include <atomic>

namespace km {
struct InputEvent {
    enum Kind : uint8_t { Report, Lost } kind;
    uint8_t role;
    Input report;
};
void postInput(const InputEvent&);
bool usbInit();
bool usbReady();
uint32_t usbGeneration();
bool usbSend(uint8_t, const uint8_t*, size_t);
bool bleInit(const Config&);
bool bleReady();
uint32_t bleGeneration();
bool bleSend(Report, const uint8_t*, size_t);
void blePair(uint8_t role);
void bleForget(uint8_t role);
void blePasskey(uint32_t passkey);
void bleReconnect(uint8_t role);
void bleDebug();
bool bleConnected(uint8_t role);
bool bleBound(uint8_t role);
void bleIdentity(uint8_t role, char (&out)[24]);
}
