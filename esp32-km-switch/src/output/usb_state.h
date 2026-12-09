#pragma once
#include "core/hid_router.h"
namespace km {
struct UsbState {
    bool initialized, connected, mounted, suspended, endpointReady;
    bool available() const { return initialized && mounted && !suspended; }
    SwitchResult unavailable() const {
        return mounted && suspended ? SwitchResult::UsbSuspended : SwitchResult::UsbNotMounted;
    }
};
}
