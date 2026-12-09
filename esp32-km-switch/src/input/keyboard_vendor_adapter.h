#pragma once
#include "config/device_profiles.h"
namespace km {
enum class Apply { VendorApplied, SoftwareApplied, Unsupported, InputUnknown, Timeout, Failed };
class VendorAdapter {
public:
    virtual ~VendorAdapter() = default;
    virtual bool supported() const { return false; }
    // Success requires confirmation from the specific keyboard protocol.
    virtual Apply apply(Action) { return Apply::Unsupported; }
};
}
