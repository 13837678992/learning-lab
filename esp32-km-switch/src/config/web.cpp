#include "web.h"
#include <cinttypes>
#include "runtime.h"
#include "esp_event.h"
#include "esp_http_server.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_wifi.h"
#include "nvs.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

extern const char page[] asm("_binary_index_html_start");

namespace km {
namespace {
httpd_handle_t server = nullptr;
bool wifiInitialized = false;
char password[17]{};
esp_err_t jsonResponse(httpd_req_t* req, cJSON* json) {
    char* body = json ? cJSON_PrintUnformatted(json) : nullptr;
    cJSON_Delete(json);
    if (!body) return httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "JSON");
    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_hdr(req, "Cache-Control", "no-store");
    auto rc = httpd_resp_sendstr(req, body);
    cJSON_free(body);
    return rc;
}
esp_err_t pageHandler(httpd_req_t* req) {
    httpd_resp_set_type(req, "text/html; charset=utf-8");
    httpd_resp_set_hdr(req, "X-Frame-Options", "DENY");
    httpd_resp_set_hdr(req, "Content-Security-Policy",
                       "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    return httpd_resp_sendstr(req, page);
}
bool authorized(httpd_req_t* req) {
    char host[32]{}, key[32]{};
    if (httpd_req_get_hdr_value_str(req,"Host",host,sizeof host) != ESP_OK ||
        (std::strcmp(host,"192.168.4.1") && std::strcmp(host,"192.168.4.1:80")) ||
        httpd_req_get_hdr_value_str(req,"X-KM-Key",key,sizeof key) != ESP_OK) return false;
    unsigned diff = 0;
    for (size_t i = 0; i < sizeof password; ++i) diff |= unsigned(key[i] ^ password[i]);
    return diff == 0;
}
esp_err_t api(httpd_req_t* req) {
    if (!authorized(req))
        return httpd_resp_send_err(req, HTTPD_403_FORBIDDEN, "Configuration key required");
    if (req->method == HTTP_GET) {
        if (!std::strcmp(req->uri, "/config")) return jsonResponse(req, exportConfig(currentConfig()));
        return jsonResponse(req, runtimeStatus());
    }
    if (!req->content_len || req->content_len > 4096)
        return httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid request length");
    std::string buffer(req->content_len, '\0');
    for (size_t n = 0; n < buffer.size();) {
        int count = httpd_req_recv(req, buffer.data() + n, buffer.size() - n);
        if (count <= 0) return ESP_FAIL;
        n += count;
    }
    auto* doc = cJSON_ParseWithOpts(buffer.c_str(), nullptr, true);
    bool ok = false;
    if (!std::strcmp(req->uri, "/config")) {
        auto config = currentConfig();
        ok = importConfig(doc, config) && stageConfig(config);
    } else {
        auto* verb = cJSON_GetObjectItemCaseSensitive(doc, "action");
        auto* role = cJSON_GetObjectItemCaseSensitive(doc, "role");
        if (cJSON_IsString(verb)) {
            const auto* act = verb->valuestring;
            if (!std::strcmp(act,"reboot") || !std::strcmp(act,"factory")) {
                requestReboot(!std::strcmp(act,"factory"));
                ok = true;
            } else if (!std::strcmp(act,"debug")) {
                enableDiagnostics(); ok = true;
            } else if (cJSON_IsNumber(role) && role->valuedouble == role->valueint &&
                       role->valueint >= 0 && role->valueint <= 2) {
                auto r = uint8_t(role->valueint);
                if (!std::strcmp(act,"pair") && !bleBound(r)) { blePair(r); ok = true; }
                if (!std::strcmp(act,"forget")) { bleForget(r); ok = true; }
                if (!std::strcmp(act,"reconnect") && bleBound(r)) { bleReconnect(r); ok = true; }
                if (!std::strcmp(act,"switch") && r < 2) {
                    ok = requestSwitch(r);
                    if (!ok) {
                        cJSON_Delete(doc);
                        httpd_resp_set_status(req, "503 Service Unavailable");
                        return httpd_resp_sendstr(req, "SWITCH_BUSY");
                    }
                }
            }
        }
    }
    cJSON_Delete(doc);
    if (!ok) return httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid configuration or action");
    return httpd_resp_sendstr(req, "Accepted");
}
}
bool startWeb(bool showKey) {
    if (server) {
        if (showKey) std::printf("Wi-Fi ESP32-KM-Config / key %s / http://192.168.4.1\n", password);
        return true;
    }
    if (!wifiInitialized) {
        if (esp_netif_init() != ESP_OK || esp_event_loop_create_default() != ESP_OK) return false;
        if (!esp_netif_create_default_wifi_ap()) return false;
        wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
        if (esp_wifi_init(&init) != ESP_OK) return false;
        wifiInitialized = true;
    }
    nvs_handle_t nvs;
    if (nvs_open("km_config", NVS_READWRITE, &nvs) != ESP_OK) return false;
    size_t length = sizeof password;
    const auto read = nvs_get_str(nvs, "web_key", password, &length);
    bool stored = read == ESP_OK && length == sizeof password;
    if (read == ESP_ERR_NVS_NOT_FOUND) {
        std::snprintf(password, sizeof password, "%08" PRIx32 "%08" PRIx32, esp_random(), esp_random());
        stored = nvs_set_str(nvs, "web_key", password) == ESP_OK && nvs_commit(nvs) == ESP_OK;
    }
    nvs_close(nvs);
    if (!stored) return false;
    wifi_config_t c{};
    std::strcpy(reinterpret_cast<char*>(c.ap.ssid), "ESP32-KM-Config");
    std::strcpy(reinterpret_cast<char*>(c.ap.password), password);
    c.ap.authmode = WIFI_AUTH_WPA2_PSK;
    c.ap.channel = 6;
    c.ap.max_connection = 1;
    c.ap.pmf_cfg.capable = true;
    if (esp_wifi_set_storage(WIFI_STORAGE_RAM) != ESP_OK ||
        esp_wifi_set_mode(WIFI_MODE_AP) != ESP_OK ||
        esp_wifi_set_config(WIFI_IF_AP, &c) != ESP_OK || esp_wifi_start() != ESP_OK) return false;
    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.stack_size = 6144;
    if (httpd_start(&server, &config) != ESP_OK) { esp_wifi_stop(); return false; }
    const httpd_uri_t endpoints[]{
        {"/", HTTP_GET, pageHandler, nullptr},
        {"/status", HTTP_GET, api, nullptr},
        {"/config", HTTP_GET, api, nullptr},
        {"/config", HTTP_POST, api, nullptr},
        {"/action", HTTP_POST, api, nullptr},
    };
    for (const auto& e : endpoints) {
        if (httpd_register_uri_handler(server, &e) != ESP_OK) { stopWeb(); return false; }
    }
    ESP_LOGI("km-wifi", "Configuration AP started");
    // UART is the physical authorization boundary for configuration.
    if (showKey) std::printf("Wi-Fi ESP32-KM-Config / key %s / http://192.168.4.1\n", password);
    return true;
}
void stopWeb() {
    if (!server) return;
    httpd_stop(server);
    server = nullptr;
    esp_wifi_stop();
    std::memset(password, 0, sizeof password);
    ESP_LOGI("km-wifi", "Configuration AP stopped");
}
}
