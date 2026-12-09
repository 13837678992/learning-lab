#include "storage.h"
#include "nvs.h"
#include <cstring>
#include <cstddef>

namespace km {
namespace {
constexpr char space[] = "km_config";
constexpr char key[] = "profile";
const cJSON* field(const cJSON* object, const char* name) {
    return cJSON_GetObjectItemCaseSensitive(object, name);
}
template<class T> bool number(const cJSON* object, const char* name, T& out, int low, int high) {
    auto* v = field(object, name);
    if (!cJSON_IsNumber(v) || v->valuedouble != v->valueint || v->valueint < low || v->valueint > high)
        return false;
    out = static_cast<T>(v->valueint);
    return true;
}
bool string(const cJSON* object, const char* name, char (&out)[32]) {
    auto* v = field(object, name);
    if (!cJSON_IsString(v) || std::strlen(v->valuestring) >= sizeof out) return false;
    std::strcpy(out, v->valuestring);
    return true;
}
}
Config loadConfig() {
    nvs_handle_t nvs;
    Config config{};
    if (nvs_open(space, NVS_READONLY, &nvs) != ESP_OK) return config;
    size_t size = sizeof config;
    constexpr size_t v1Size = offsetof(Config, alternate);
    static_assert(v1Size == 248);
    if (nvs_get_blob(nvs, key, &config, &size) == ESP_OK) {
        if (size == v1Size && config.version == 1) {
            config.version = 2;
            // Existing primary bindings take precedence over newly added shortcuts.
            for (auto& alt : config.alternate)
                for (const auto& p : config.profiles)
                    if (alt.key == p.shortcut.key && alt.modifiers == p.shortcut.modifiers) alt.key = 0;
        } else if (size != sizeof config || config.version != 2) config = Config{};
        if (!valid(config)) config = Config{};
    } else config = Config{};
    nvs_close(nvs);
    return config;
}
bool saveConfig(const Config& c) {
    if (!valid(c)) return false;
    nvs_handle_t nvs;
    if (nvs_open(space, NVS_READWRITE, &nvs) != ESP_OK) return false;
    bool ok = nvs_set_blob(nvs, key, &c, sizeof c) == ESP_OK && nvs_commit(nvs) == ESP_OK;
    nvs_close(nvs);
    return ok;
}
bool resetConfig() {
    nvs_handle_t nvs;
    if (nvs_open(space, NVS_READWRITE, &nvs) != ESP_OK) return false;
    auto rc = nvs_erase_key(nvs, key);
    auto committed = nvs_commit(nvs);
    nvs_close(nvs);
    return (rc == ESP_OK || rc == ESP_ERR_NVS_NOT_FOUND) && committed == ESP_OK;
}
cJSON* exportConfig(const Config& c) {
    auto* root = cJSON_CreateObject();
    if (!root) return nullptr;
    cJSON_AddNumberToObject(root, "version", c.version);
    cJSON_AddStringToObject(root, "bleName", c.bleName);
    cJSON_AddStringToObject(root, "keyboardName", c.keyboardName);
    cJSON_AddStringToObject(root, "mouseName", c.mouseName);
    cJSON_AddNumberToObject(root, "input", int(c.input));
    cJSON_AddNumberToObject(root, "strategy", int(c.strategy));
    cJSON_AddNumberToObject(root, "defaultTarget", c.defaultTarget);
    cJSON_AddNumberToObject(root, "reconnect", c.reconnect);
    cJSON_AddNumberToObject(root, "remember", c.remember);
    cJSON_AddNumberToObject(root, "ledPin", c.ledPin);
    cJSON_AddNumberToObject(root, "ledActiveHigh", c.ledActiveHigh);
    cJSON_AddNumberToObject(root, "wifiBoot", c.wifiBoot);
    auto* profiles = cJSON_AddArrayToObject(root, "profiles");
    for (int i = 0; i < 2; ++i) {
        const auto& p = c.profiles[i];
        auto* row = cJSON_CreateObject();
        cJSON_AddItemToArray(profiles, row);
        cJSON_AddStringToObject(row, "name", p.name);
        cJSON_AddNumberToObject(row, "os", int(p.os));
        cJSON_AddNumberToObject(row, "link", int(p.link));
        cJSON_AddNumberToObject(row, "action", int(p.action));
        cJSON_AddNumberToObject(row, "modifiers", p.shortcut.modifiers);
        cJSON_AddNumberToObject(row, "key", p.shortcut.key);
        cJSON_AddNumberToObject(row, "altModifiers", c.alternate[i].modifiers);
        cJSON_AddNumberToObject(row, "altKey", c.alternate[i].key);
    }
    auto* maps = cJSON_AddArrayToObject(root, "maps");
    for (const auto& m : c.maps) if (m.from) {
        auto* row = cJSON_CreateObject();
        cJSON_AddItemToArray(maps, row);
        cJSON_AddNumberToObject(row, "input", int(m.input));
        cJSON_AddNumberToObject(row, "output", int(m.output));
        cJSON_AddNumberToObject(row, "from", m.from);
        cJSON_AddNumberToObject(row, "to", m.to);
    }
    return root;
}
bool importConfig(const cJSON* json, Config& config) {
    Config c{};
    if (!number(json, "version", c.version, 0, 2)) return false;
    const bool legacy = c.version == 0;
    const bool extended = c.version == 2;
    c.version = 2;
    if (extended && !number(json, "wifiBoot", c.wifiBoot, 0, 1)) return false;
    if (!string(json, "bleName", c.bleName) || !string(json, "keyboardName", c.keyboardName) ||
        !string(json, "mouseName", c.mouseName) || !number(json, "input", c.input, 0, 2) ||
        !number(json, "strategy", c.strategy, 0, 2) ||
        !number(json, "defaultTarget", c.defaultTarget, 0, 1) ||
        !number(json, "reconnect", c.reconnect, 0, 1) ||
        !number(json, "remember", c.remember, 0, 1) ||
        !number(json, "ledPin", c.ledPin, -1, 48)) return false;
    if (!legacy && !number(json, "ledActiveHigh", c.ledActiveHigh, 0, 1)) return false;
    const auto* profiles = field(json, "profiles");
    const auto* maps = field(json, "maps");
    if (!cJSON_IsArray(profiles) || cJSON_GetArraySize(profiles) != 2 ||
        !cJSON_IsArray(maps) || cJSON_GetArraySize(maps) > 16) return false;
    for (int i = 0; i < 2; ++i) {
        auto& p = c.profiles[i];
        const auto* row = cJSON_GetArrayItem(profiles, i);
        if (!string(row, "name", p.name) || !number(row, "os", p.os, 0, 1) ||
            !number(row, "link", p.link, 0, 1) || !number(row, "action", p.action, 0, 1) ||
            !number(row, "modifiers", p.shortcut.modifiers, 1, 255) ||
            !number(row, "key", p.shortcut.key, 4, 223)) return false;
        if (extended && (!number(row, "altModifiers", c.alternate[i].modifiers, 1, 255) ||
                         !number(row, "altKey", c.alternate[i].key, 0, 223))) return false;
    }
    for (int i = 0; i < cJSON_GetArraySize(maps); ++i) {
        auto& m = c.maps[i];
        const auto* row = cJSON_GetArrayItem(maps, i);
        if (!number(row, "input", m.input, 1, 2) || !number(row, "output", m.output, 1, 2) ||
            !number(row, "from", m.from, 4, 223) || !number(row, "to", m.to, 4, 223)) return false;
    }
    if (!extended)
        for (auto& alt : c.alternate)
            for (const auto& p : c.profiles)
                if (alt.key == p.shortcut.key && alt.modifiers == p.shortcut.modifiers) alt.key = 0;
    if (!valid(c)) return false;
    c.lastTarget = config.lastTarget;
    c.lastOutput = config.lastOutput;
    config = c;
    return true;
}
}
