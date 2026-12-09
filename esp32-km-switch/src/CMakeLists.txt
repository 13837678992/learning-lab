file(GLOB_RECURSE sources CONFIGURE_DEPENDS "*.cpp")
idf_component_register(SRCS ${sources} INCLUDE_DIRS "." REQUIRES bt nvs_flash esp_wifi esp_netif esp_http_server driver
                       EMBED_TXTFILES "../web/index.html")
