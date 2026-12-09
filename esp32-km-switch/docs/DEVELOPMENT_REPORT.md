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

## 构建和发布结果

`pio run -e esp32s3_n16r8` 成功。目标配置为 ESP32-S3、16 MB Flash（DIO 80 MHz）、8 MB 八线 PSRAM（80 MHz）、NimBLE 三条连接和八项控制器活动、TinyUSB HID、UART0 115200。PlatformIO 报告静态 RAM 48,508 / 327,680 字节，应用 Flash 用量 1,126,837 / 4,194,304 字节。

构建源提交 `69b5c2cec187e1166ed6b16f0deaabb20aeec143`。固件生成于 2026-12-09 06:13:47 UTC。发布目录包含引导程序、分区表、应用镜像、合并镜像和烧录参数。地址分别为 bootloader `0x0`、分区表 `0x8000`、应用 `0x10000`。SHA-256 校验全部通过，应用镜像的 ESP 校验和及内置验证哈希有效。详见 [发布说明](../release/RELEASE_NOTES.md) 和 [SHA-256 校验清单](../release/SHA256SUMS)。

阶段性本地提交涵盖工程初始化（`b4ce2cc`）、桥接与配置（`a3f40d4`）、测试与文档（`3ec7cae`）、HID 和存储恢复（`c2b2854`）、BLE 设备信息（`7af316c`）、USB/UART 配置（`426c1e8`）、N16R8 板型（`175406f`）和编译修复（`69b5c2c`）。可使用 `git log --oneline -- .` 查看完整本地记录。

检测到 USB 串口枚举，但无法确认对应开发板。发布停在待烧录阶段。实机验收、真实布局切换延迟和厂商协议均未测量。
