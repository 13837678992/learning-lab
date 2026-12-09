#pragma once
#include "device_profiles.h"
#include "cJSON.h"
namespace km {
Config loadConfig();
bool saveConfig(const Config&);
bool resetConfig();
cJSON* exportConfig(const Config&);
bool importConfig(const cJSON*, Config&);
}
