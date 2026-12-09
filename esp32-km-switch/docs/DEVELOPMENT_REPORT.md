# ESP32-KM-Switch 0.1.0 开发报告

项目位于 `~/code/learning-lab/esp32-km-switch`。ESP-IDF 官方组件为实现基础，上游提交和许可证见 [调研](RESEARCH.md)。本机环境见 [环境记录](ENVIRONMENT.md)。

## 已验证的软件逻辑

宿主机测试覆盖设备配置、类型和连接校验、快捷键、同步路由、左右修饰键映射、切换释放、拖拽恢复、目标不可用、连续切换、模拟连接恢复、描述符解析和数值边界。独立的存储测试使用 ESP-IDF cJSON 与 NVS 测试替身，验证保存、重载、失败、迁移、损坏恢复和清除。Web JavaScript 和 Bash 脚本通过语法检查。

## 工程与默认操作

`src/config/device_profiles.h` 中的 `BLE_DEVICE_NAME` 和设备 `OS` 字段分别设置广播名和系统类型。也可以通过 UART 开启配置 Web。固件使用 BLE Central/GATT Client 接收两个外设，BLE Peripheral/GATT Server 输出到 Mac，TinyUSB HID 输出到 Windows。路由任务统一检查目标、发送中性报告、应用布局、提交目标。

默认 `Ctrl+Shift+F11` 选择 Mac，`Ctrl+Shift+F12` 选择 Windows。首次按物理 Fn+S，并在 UART 输入 `calibrate windows`。依次 `pair 0` 配键盘、`pair 1` 配鼠标、`pair 2` 在 Mac 系统设置完成配对。Windows 用原生 USB。确认实际 UART 端口后运行 `./scripts/flash.sh /dev/cu.usbserial-0001`。

## 实机与协议

待验证项目包括三条 BLE 并发链路、身份解析与自动重连、USB 枚举与恢复、真实键位、拖拽及修饰键释放、实际延迟、配置掉电恢复。见 [硬件验收清单](TESTING.md)。

厂商接口保留，当前没有经过验证的键盘专有协议。AUTO 使用软件布局映射。物理 Fn、BR/EDR 外设、Boot-only 和厂商私有报告的兼容范围见 [布局](KEYBOARD_LAYOUT.md) 和 [限制](LIMITATIONS.md)。
