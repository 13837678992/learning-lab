# 上游调研

| 项目 | 实际查看的提交 | 许可证与复用 |
|---|---|---|
| [mosquito/ble-hid-bridge](https://github.com/mosquito/ble-hid-bridge) | `201babbc067106529c14c23fa0df1aeeba30f16f` | 检出的树无项目级许可证。查看了 README、PlatformIO、Bluedroid 桥接任务和 Web 配置处理。未移植代码。 |
| [Miao-a123/esp32-ble-usb-hid-bridge](https://github.com/Miao-a123/esp32-ble-usb-hid-bridge) | `fc87068655b5cf1a4fdc81c9aeabd44ad34b1b42` | 检出的树无项目级许可证。查看 README、主组件构建和 BLE/USB 源文件。README 还依赖本地 Bluedroid 补丁。未移植代码。 |
| [Espressif ESP-IDF](https://github.com/espressif/esp-idf/tree/v5.5) | `8489484d18ba4354f44efefab6bdf93652ad7390`（v5.5 标签） | 框架 Apache-2.0，组件和第三方依赖保留其许可证。基于官方框架构建，调用 NimBLE、NVS、FreeRTOS、Wi-Fi 和 HTTP Server，另使用 Espressif TinyUSB 集成组件。 |

官方 [HID Host](https://github.com/espressif/esp-idf/tree/v5.5/examples/bluetooth/esp_hid_host) 和 [HID Device](https://github.com/espressif/esp-idf/tree/v5.5/examples/bluetooth/esp_hid_device) 提供协议参考。使用一套 NimBLE Host 实现 GAP 双角色与 GATT 双角色，并消费 NimBLE 提供的身份解析和加密状态。Report Map 读取按照 NimBLE v5.5 子模块 `cc3ac5416b46e6e9363dae357378c03b4975cfdb` 的 GATT Client 分片回调语义实现。路由、布局控制、HID 位域解码、配置界面与发布流程是本项目新增。
