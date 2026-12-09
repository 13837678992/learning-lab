#pragma once
#include <array>
#include <cstdint>
namespace km {
struct ReportRate {
    uint32_t count = 0;
    int64_t first = 0, last = 0;
    std::array<uint32_t, 101> intervals{};
    void add(int64_t now) {
        if (!count) first = now;
        else {
            const auto ms = (now - last + 999) / 1000;
            ++intervals[ms < 100 ? ms : 100];
        }
        last = now;
        ++count;
    }
    double meanMs() const { return count < 2 ? 0 : double(last - first) / (1000.0 * (count - 1)); }
    uint32_t p95Ms() const {
        uint64_t rank = (uint64_t(count ? count - 1 : 0) * 95 + 99) / 100;
        if (!rank) return 0;
        for (uint32_t ms = 0; ms < intervals.size(); ++ms) {
            if (rank <= intervals[ms]) return ms;
            rank -= intervals[ms];
        }
        return 0;
    }
};
}
