#include "config/storage.h"
#include "support/nvs.h"
#include <cassert>
#include <cstring>
#include <iostream>
#include <vector>

namespace {
std::vector<unsigned char> stored, pending;
bool commitFailure = false;
}
int nvs_open(const char*, int mode, nvs_handle_t* handle) {
    pending = stored;
    *handle = 1;
    return mode == NVS_READONLY && stored.empty() ? ESP_ERR_NVS_NOT_FOUND : ESP_OK;
}
int nvs_get_blob(nvs_handle_t, const char*, void* out, size_t* size) {
    if (stored.size() > *size || stored.empty()) return ESP_ERR_NVS_NOT_FOUND;
    std::memcpy(out,stored.data(),stored.size());
    *size = stored.size();
    return ESP_OK;
}
int nvs_set_blob(nvs_handle_t, const char*, const void* in, size_t size) {
    auto* bytes = static_cast<const unsigned char*>(in);
    pending.assign(bytes, bytes + size);
    return ESP_OK;
}
int nvs_erase_key(nvs_handle_t, const char*) {
    if (stored.empty()) return ESP_ERR_NVS_NOT_FOUND;
    pending.clear();
    return ESP_OK;
}
int nvs_commit(nvs_handle_t) {
    if (commitFailure) return ESP_ERR_NVS_NOT_FOUND;
    stored = pending;
    return ESP_OK;
}
void nvs_close(nvs_handle_t) {}
int main() {
    using namespace km;
    assert(loadConfig().defaultTarget == 1);
    Config c;
    std::strcpy(c.profiles[0].name,"Laptop");
    std::strcpy(c.bleName,"My Bridge");
    c.defaultTarget = 0;
    c.lastTarget = 0;
    c.input = Layout::Mac;
    c.maps[0] = {Layout::Mac,Layout::Windows,4,5};
    assert(saveConfig(c));
    const auto restored = loadConfig();
    assert(restored.defaultTarget == 0 && restored.lastTarget == 0 && restored.input == Layout::Mac);
    assert(!std::strcmp(restored.profiles[0].name,"Laptop") && restored.maps[0].to == 5);
    commitFailure = true;
    c.defaultTarget = 1;
    assert(!saveConfig(c) && loadConfig().defaultTarget == 0);
    commitFailure = false;
    c.wifiBoot = 1;
    c.alternate[0].key = 0x21;
    auto* json = exportConfig(c);
    Config imported;
    assert(importConfig(json,imported));
    assert(!std::strcmp(imported.bleName,"My Bridge") && imported.lastTarget == 1);
    assert(imported.wifiBoot && imported.alternate[0].key == 0x21);
    cJSON_SetNumberValue(cJSON_GetObjectItem(json,"version"), 0);
    cJSON_DeleteItemFromObject(json,"ledActiveHigh");
    assert(importConfig(json,imported) && imported.ledActiveHigh == 1);
    cJSON_SetNumberValue(cJSON_GetObjectItem(json,"version"), 200);
    assert(!importConfig(json,imported));
    cJSON_Delete(json);
    assert(saveConfig(c));
    stored.resize(offsetof(Config, alternate));
    uint32_t oldVersion = 1;
    std::memcpy(stored.data(), &oldVersion, sizeof oldVersion);
    const auto migrated = loadConfig();
    assert(migrated.version == 2 && migrated.lastTarget == 0 && migrated.input == Layout::Mac);
    assert(migrated.alternate[1].key == 0x1f && !migrated.wifiBoot);
    stored.resize(3);
    assert(loadConfig().defaultTarget == 1 && loadConfig().input == Layout::Windows);
    assert(resetConfig() && stored.empty());
    std::cout << "PASS: configuration persistence, migration, corruption recovery and reset (NVS mock)\n";
}
