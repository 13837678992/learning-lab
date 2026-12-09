# 开发板与供电

使用 ESP32-S3-N16R8，16 MB Flash、8 MB 八线 PSRAM。本工程以 ESP32-S3 DevKitC-1 为 PlatformIO 板型基线，Flash DIO、八线 PSRAM 80 MHz。启动后通过 UART 日志核实 PSRAM 容量和板型。LED 默认关闭。GPIO 2 或 GPIO 48 选项仅适用于确认接了普通 LED 的板。板载 WS2812 需要专用驱动。

原生 USB OTG 接口用于 Windows HID，USB 转 UART 接口用于烧录和 115200 串口日志。根据板上标识和原理图确认接口。ESP32-S3 支持 BLE，BR/EDR 外设无法连接。

Windows 关机可能使 USB VBUS 断电，进而中断整个桥接器及 Mac 蓝牙控制。独立供电需确认板上的电源输入、电压、电流、公共地、VBUS 检测以及反向灌电保护。双口同时接不同电脑前核对原理图上的二极管、负载开关或电源路径设计。板型尚未确认电源隔离时，避免并联两路 USB 电源。独立供电且 USB 数据连接的方案也需按具体板型确认。

原键盘 Fn+A/S 由键盘固件处理。无需改造原键盘的默认方案是软件映射，厂商控制依赖专有协议。

当前 TinyUSB 配置按总线供电 USB 设备运行。若实际改为自供电设备，需按所用开发板确定 VBUS 检测电路与 GPIO，并调整 TinyUSB 的自供电和 VBUS 监测配置，再完成拔插及挂起验收。
