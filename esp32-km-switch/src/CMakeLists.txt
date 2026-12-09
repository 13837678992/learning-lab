idf_component_register(
    SRCS "main.cpp" "config/device_profiles.cpp" "config/storage.cpp" "config/logging.cpp" "config/web.cpp"
         "core/hid_router.cpp" "core/keyboard_layout_controller.cpp"
         "input/ble.cpp" "input/hid_parser.cpp" "output/usb_hid.cpp"
    INCLUDE_DIRS "."
    REQUIRES bt nvs_flash esp_wifi esp_netif esp_http_server driver json esp_timer esp_app_format
    EMBED_TXTFILES "../web/index.html")
