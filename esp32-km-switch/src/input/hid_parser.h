#pragma once
#include "core/hid_router.h"
#include <vector>
namespace km {
struct Input {
    Keyboard keys{};
    Pointer pointer{};
    uint16_t consumer = 0;
    uint8_t buttonMask = 0;
    bool keyboard = false, mouse = false, media = false, vendor = false;
};
class HidMap {
public:
    bool parse(const uint8_t* bytes, size_t count);
    bool decode(uint8_t id, const uint8_t* bytes, size_t count, Input& input) const;
    bool keyboard = false, mouse = false;
private:
    struct Field {
        uint32_t usage;
        uint16_t offset;
        uint8_t id, width;
        bool variable, signedValue, relative;
    };
    std::vector<Field> fields;
};
}
