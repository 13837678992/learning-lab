#include "hid_parser.h"
#include <algorithm>

namespace km {
static int32_t signedBits(uint32_t v, unsigned bits) {
    if (!bits) return 0;
    const uint32_t sign = uint32_t(1) << (bits - 1);
    return static_cast<int32_t>((v ^ sign) - sign);
}
bool HidMap::parse(const uint8_t* data, size_t size) {
    fields.clear();
    keyboard = mouse = false;
    struct Global { uint32_t page = 0, width = 0, count = 0, id = 0; bool sign = false; } g;
    std::vector<Global> stack;
    std::vector<uint32_t> local;
    uint32_t first = 0, last = 0;
    uint16_t offsets[256]{};
    for (size_t i = 0; i < size;) {
        const auto prefix = data[i++];
        if (prefix == 0xfe) {
            if (size - i < 2 || size - i - 2 < data[i]) return false;
            i += 2 + data[i];
            continue;
        }
        const unsigned n = (prefix & 3) == 3 ? 4 : prefix & 3;
        if (size - i < n) return false;
        uint32_t value = 0;
        for (unsigned b = 0; b < n; ++b) value |= uint32_t(data[i++]) << (8*b);
        const auto usage = n == 4 ? value : (g.page << 16) | value;
        switch (prefix & 0xfc) {
        case 0x04: g.page = value; break;
        case 0x14: g.sign = signedBits(value, n * 8) < 0; break;
        case 0x74: g.width = value; break;
        case 0x84: if (!value || value > 255) return false; g.id = value; break;
        case 0x94: g.count = value; break;
        case 0xa4: if (stack.size() >= 8) return false; stack.push_back(g); break;
        case 0xb4: if (stack.empty()) return false; g = stack.back(); stack.pop_back(); break;
        case 0x08: local.push_back(usage); break;
        case 0x18: first = usage; break;
        case 0x28: last = usage; break;
        case 0xa0:
            keyboard |= value == 1 && !local.empty() && local.front() == 0x10006;
            mouse |= value == 1 && !local.empty() && local.front() == 0x10002;
            break;
        case 0x80: {
            if (!g.width || g.width > 32 || g.count > 512 ||
                offsets[g.id] + g.width * g.count > 4096) return false;
            for (unsigned f = 0; f < g.count; ++f) {
                if (!(value & 1)) {
                    uint32_t u = first ? first : g.page << 16;
                    if (value & 2) {
                        if (first && last >= first) u = std::min(first + f, last);
                        if (!local.empty()) u = local[std::min(size_t(f), local.size() - 1)];
                    }
                    fields.push_back({u, offsets[g.id], uint8_t(g.id), uint8_t(g.width),
                                      bool(value & 2), g.sign, bool(value & 4)});
                }
                offsets[g.id] += g.width;
            }
            break;
        }
        }
        if ((prefix & 0x0c) == 0) { local.clear(); first = last = 0; }
    }
    return !fields.empty();
}
bool HidMap::decode(uint8_t id, const uint8_t* data, size_t count, Input& out) const {
    out = {};
    bool found = false;
    unsigned keys = 0;
    for (const auto& f : fields) {
        if (f.id != id) continue;
        if (size_t(f.offset + f.width) > count * 8) return false;
        found = true;
        uint32_t raw = 0;
        for (unsigned b = 0; b < f.width; ++b) {
            const unsigned bit = f.offset + b;
            raw |= uint32_t((data[bit / 8] >> (bit % 8)) & 1) << b;
        }
        int32_t v = f.signedValue ? signedBits(raw, f.width)
                                  : static_cast<int32_t>(std::min(raw, uint32_t(INT32_MAX)));
        const uint32_t page = f.usage >> 16;
        const uint32_t u = f.variable ? f.usage & 0xffff : raw;
        if (page == 7) {
            out.keyboard = true;
            if (!raw) continue;
            if (u >= 0xe0 && u <= 0xe7) out.keys[0] |= 1U << (u - 0xe0);
            else if (u >= 4 && u <= 0xdf) {
                if (keys < 6) out.keys[2 + keys] = uint8_t(u);
                ++keys;
            } else if (u >= 1 && u <= 3) keys = 7;
        } else if (page == 9 && u >= 1 && u <= 5) {
            out.mouse = true;
            out.buttonMask |= 1U << (u - 1);
            if (raw) out.pointer.buttons |= 1U << (u - 1);
        } else if (page == 1 && f.relative && (u == 0x30 || u == 0x31 || u == 0x38)) {
            out.mouse = true;
            if (u == 0x30) out.pointer.x = v;
            if (u == 0x31) out.pointer.y = v;
            if (u == 0x38) out.pointer.wheel = v;
        } else if (page == 0x0c && f.relative && u == 0x238) {
            out.mouse = true;
            out.pointer.pan = v;
        } else if (page == 0x0c) {
            out.media = true;
            if (raw && u <= 0xffff && !out.consumer) out.consumer = uint16_t(u);
        } else if (page >= 0xff00) out.vendor = true;
    }
    if (keys > 6) std::fill(out.keys.begin() + 2, out.keys.end(), 1);
    return found;
}
}
