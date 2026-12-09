#pragma once
#include "storage.h"
namespace km {
bool startWeb();
void stopWeb();
cJSON* runtimeStatus();
Config currentConfig();
bool stageConfig(const Config&);
bool requestSwitch(uint8_t);
void requestReboot(bool factory);
}
