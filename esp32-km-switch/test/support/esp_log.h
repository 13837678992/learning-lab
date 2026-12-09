#pragma once
#include <cstdarg>
#define CONFIG_LOG_DEFAULT_LEVEL 3
#define CONFIG_LOG_MAXIMUM_LEVEL 4
enum esp_log_level_t {ESP_LOG_NONE, ESP_LOG_ERROR, ESP_LOG_WARN, ESP_LOG_INFO, ESP_LOG_DEBUG};
using vprintf_like_t = int(*)(const char*, va_list);
vprintf_like_t esp_log_set_vprintf(vprintf_like_t);
void esp_log_level_set(const char*, esp_log_level_t);
esp_log_level_t esp_log_level_get(const char*);
