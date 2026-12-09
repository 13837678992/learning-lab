# ESP32-KM-Switch

ESP32-S3 接收 BLE 键盘和鼠标输入，通过 BLE HID 控制 MacBook，通过原生 USB HID 控制 Windows。两种外设始终共用一个目标。就绪后，切换只改变转发目标，已有连接保持在线。

| 默认快捷键（左侧修饰键） | 目标 | 布局动作 |
|---|---|---|
| Ctrl + Shift + F11 | MacBook / BLE | FN_A 的软件等效动作 |
| Ctrl + Shift + F12 | Windows-PC / USB | FN_S 的软件等效动作 |

## 需要的硬件

- ESP32-S3-N16R8 双 Type-C 开发板，确认两个接口分别接 USB OTG 与 UART 转串口。
- 支持 BLE HID 的键盘和鼠标。
- 两条 USB 数据线。先确认具体开发板的双口供电隔离。详见 [硬件与供电](docs/HARDWARE.md)。

## macOS 编译与烧录

```bash
./scripts/setup-macos.sh
./scripts/check-env.sh
./scripts/build.sh
./scripts/list-devices.sh
./scripts/flash.sh /dev/cu.usbserial-0001
./scripts/monitor.sh /dev/cu.usbserial-0001
```

将示例串口替换为你从 UART 接口确认的设备。Windows 接原生 USB 接口。烧录参数和交付文件见 [烧录](docs/FLASHING.md)。

## 配对与布局

首次在原键盘上按一次 **Fn+S**，并在串口发送 `calibrate windows` 保存确认。让键盘进入 BLE 配对模式，在 UART 执行 `pair 0`。键盘就绪后，让鼠标进入配对模式，再执行 `pair 1`。最后执行 `pair 2`，在 Mac 系统设置里选择 **ESP32-KM-Switch**，并等待就绪。Windows 通过 USB 直接枚举。详见 [配对](docs/PAIRING.md)。

ESP32 切换时先检查新目标，再发送全释放报告、应用目标布局并更新共享目标。软件映射在 Windows 输入与 Mac 输出之间互换左右 Alt/GUI，原键盘内部模式保持在首次校准所选的布局。真实 Fn 控制需要针对键盘型号验证厂商命令。通用适配接口当前返回 `Unsupported`。详见 [键位布局](docs/KEYBOARD_LAYOUT.md)。

默认变量在 [device_profiles.h](src/config/device_profiles.h)。在 UART 执行 `wifi on` 可打开 [Web 配置](docs/WEB_CONFIG.md)，修改广播名称、输入设备名称和设备 A/B 的显式系统类型。改系统类型时布局动作跟随系统。保存后设备重启。调整源代码默认值后，既有 NVS 配置仍优先加载。

宿主机测试执行 `./scripts/test.sh`。实机按 [硬件测试清单](docs/TESTING.md) 逐项验证，尤其检查三条 BLE 链路、休眠唤醒和切换延迟。仅支持 BLE HID，特殊报告和按键限制见 [兼容性](docs/LIMITATIONS.md)。

0.1.1 的备用快捷键、无线诊断及鼠标性能统计见 [实机修复与复测](docs/FIELD_FIX_0.1.1.md)。

0.1.2 的 UART 日志、命令和 45 ms 鼠标间隔复测见 [串口修复与复测](docs/FIELD_FIX_0.1.2.md)。
