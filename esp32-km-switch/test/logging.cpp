#include "config/logging.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "nvs.h"
#include "freertos/queue.h"
#include <cassert>
#include <cstring>
#include <deque>
#include <map>
#include <memory>
#include <string>
#include <vector>

struct QueueMock { size_t capacity, width; std::deque<std::vector<char>> items; };
namespace {
std::vector<std::unique_ptr<QueueMock>> queues;
std::map<std::string,esp_log_level_t> tags;
vprintf_like_t sink;
bool saved;
uint16_t policy;
unsigned writes;
int emit(const char* format, ...) {
    va_list args;
    va_start(args, format);
    const int result = sink(format,args);
    va_end(args);
    return result;
}
}
int64_t esp_timer_get_time() { return 100000; }
vprintf_like_t esp_log_set_vprintf(vprintf_like_t fn) { auto old = sink; sink = fn; return old; }
void esp_log_level_set(const char* tag, esp_log_level_t level) {
    if (!std::strcmp(tag,"*")) tags.clear();
    tags[tag] = level;
}
esp_log_level_t esp_log_level_get(const char* tag) {
    const auto it = tags.find(tag);
    return it == tags.end() ? tags.at("*") : it->second;
}
QueueHandle_t xQueueCreate(size_t capacity, size_t width) {
    queues.push_back(std::make_unique<QueueMock>(QueueMock{capacity,width,{}}));
    return queues.back().get();
}
int xQueueSend(QueueHandle_t q, const void* in, int) {
    if (!uxQueueSpacesAvailable(q)) return 0;
    auto* b = static_cast<const char*>(in);
    q->items.emplace_back(b,b+q->width);
    return 1;
}
int xQueueReceive(QueueHandle_t q, void* out, int) {
    if (q->items.empty()) return 0;
    std::memcpy(out,q->items.front().data(),q->width);
    q->items.pop_front();
    return 1;
}
void xQueueReset(QueueHandle_t q) { q->items.clear(); }
size_t uxQueueSpacesAvailable(QueueHandle_t q) { return q->capacity - q->items.size(); }
int nvs_open(const char* ns, int, nvs_handle_t* handle) {
    assert(!std::strcmp(ns,"km_logging"));
    *handle = 1;
    return ESP_OK;
}
int nvs_get_u16(nvs_handle_t, const char*, uint16_t* value) {
    *value = policy;
    return saved ? ESP_OK : ESP_ERR_NVS_NOT_FOUND;
}
int nvs_set_u16(nvs_handle_t, const char*, uint16_t value) {
    saved = true;
    policy = value;
    ++writes;
    return ESP_OK;
}
int nvs_erase_key(nvs_handle_t, const char*) { saved = false; return ESP_OK; }
int nvs_commit(nvs_handle_t) { return ESP_OK; }
void nvs_close(nvs_handle_t) {}
int main() {
    using namespace km;
    initLogging();
    assert(sink && esp_log_level_get("NimBLE") == ESP_LOG_WARN);
    assert(emit("background %d\n",1) > 0 && queues[0]->items.size() == 1);
    assert(logCommand("off"));
    assert(esp_log_level_get("NimBLE") == ESP_LOG_NONE && esp_log_level_get("km-switch") == ESP_LOG_NONE);
    assert(emit("muted\n") == 0 && queues[0]->items.empty());
    pairingNotice(12345);
    assert(queues[1]->items.size() == 1);
    assert(logCommand("on"));
    assert(esp_log_level_get("km-switch") == ESP_LOG_INFO);
    assert(logCommand("debug") && esp_log_level_get("other") == ESP_LOG_DEBUG);
    const char* modules[]{"nimble","hid","usb","router","switch","wifi"};
    const char* actual[]{"NimBLE","km-hid-in","TinyUSB","km-router","km-switch","wifi"};
    for (unsigned i = 0; i < 6; ++i) {
        assert(logCommand((std::string(modules[i]) + " off").c_str()));
        assert(esp_log_level_get(actual[i]) == ESP_LOG_NONE);
        assert(logCommand((std::string(modules[i]) + " on").c_str()));
        assert(esp_log_level_get(actual[i]) == (i ? ESP_LOG_DEBUG : ESP_LOG_WARN));
    }
    assert(logCommand("hid off") && !hidLogsEnabled());
    assert(logCommand("save") && logCommand("save") && writes == 1);
    assert(logCommand("on") && hidLogsEnabled());
    initLogging();
    assert(esp_log_level_get("other") == ESP_LOG_DEBUG && !hidLogsEnabled());
    assert(logCommand("reset") && !saved && hidLogsEnabled());
    assert(!logCommand("bad command"));
    puts("PASS: runtime global/module levels, queue mute, dedicated pairing notice, saved log policy");
}
