# 0.1.2 UART 交互与鼠标性能复测

## 代码根因与修复

ESP-IDF 5.5.0 的 NimBLE 端口以 `NimBLE` tag 通过 ESP-IDF 日志接口输出 GATT 通知过程，每次通知可产生 INFO 日志。旧固件允许该 tag 输出 INFO，ESP 日志直接写串口。115200 baud、8N1 的链路理论上约 11.5 KB/s，发送密集日志时，UART 写入和日志格式化可能占用 Host 或路由任务的执行时间。旧 UART 命令依赖后台切换日志显示结果，且缺少编辑和输入溢出处理。

- `src/config/logging.cpp` 运行时调用 `esp_log_level_set`，并安装可重入的 `esp_log_set_vprintf` 回调。应用全局默认 INFO，编译上限 DEBUG，NimBLE tag 始终最高 WARN。后台日志进入 16 条有界队列，生产任务不等待 UART 或队列空间。UART 任务每次最多输出一条后台日志，每秒最多 25 条，队列满时累加丢弃计数。
- `src/main.cpp` 和 `src/core/uart_line.h` 使用各 4 KiB 的 UART RX/TX 驱动缓冲，实现提示符、CR/LF/CRLF、Backspace/Delete、空白和超长行处理。命令响应由 UART 任务直接写，后台 ESP 日志走独立队列。UART 输入行未完成时暂缓显示后台日志。配对码由独立提示队列交给 UART，不受后台日志级别控制。ESP ROM 和引导程序启动输出早于运行时配置。
- `src/main.cpp` 的 UART 切换请求等待路由任务的真实回复，包含当前目标、结果和是否已就绪。保留原始 HID 快捷键识别、USB 枚举检查和逐报告释放。无论 UART 日志开关如何，键鼠和切换任务继续运行。
- `src/input/ble.cpp` 限流 HID 元数据和纯鼠标采样，不输出键盘内容。Mac 在 HID 就绪后发起间隔请求。若 NimBLE 返回 EBUSY 或 EALREADY，延后重试一次。仍须以协商值和实测数据判断 45 ms 的来源。UART 的传输上限说明日志可能是影响因素，不能据此将现场 45 ms 归因于日志。
- `scripts/monitor.sh` 使用已在 PlatformIO 6.1.19 确认的 `send_on_enter`、LF、单层本地回显、DTR/RTS 初始关闭和 Ctrl+C。打开监视器时的电气行为仍由 USB 转串口器件与开发板电路决定。

## 命令

| 命令 | 作用 |
|---|---|
| `help` | 查看全部命令和设备编号 |
| `log off/on/error/warn/info/debug/status` | 修改或查看后台级别，`on` 恢复默认 |
| `log nimble/hid/usb/router/switch/wifi on/off` | 按实际模块 tag 过滤；命令响应独立输出 |
| `log save/reset` | 保存日志级别和模块设置，或清除专用日志设置并恢复默认 |
| `debug on/off/status` | HID 采样诊断。兼容旧 `debug`，开启 10 秒 |
| `switch debug on/off`、`switch status` | 切换诊断和主动查询 |
| `ble diag on/off`、`ble status` | 连接参数事件诊断和主动查询 |
| `perf on/off/reset/status` | 鼠标统计。输出仅在主动查询时生成 |

NimBLE 模块开关控制协议栈警告和错误以及本项目蓝牙连接日志。开启普通 INFO/DEBUG 不恢复逐通知日志。HID 后台采样同时要求显式诊断开启和该模块未静音。调试开关和性能计数默认不写入 NVS。日志保存仅写 `km_logging/policy`，原配置与绑定保留。

## 实机验收

1. 用分段更新脚本刷入 0.1.2。在监视器输入 `help`。连续移动鼠标并输入 `log off`，确认后台输出停止，键鼠继续转发。执行 `status`、`switch 0`、`switch 1`，确认失败能解释、成功后 active 正确。
2. 用 `log on` 恢复，逐个测试模块开关和诊断开关。执行 `log warn`、`log save` 后重启，确认级别恢复、配对仍有效。用 `log reset` 恢复默认。
3. 接原生 USB 到 Windows，复测枚举、拔插、挂起恢复以及 Mac/Windows 主键和备用键双向切换。Mac 是左 Ctrl+左 Shift+F11 或 1，Windows 是左 Ctrl+左 Shift+F12 或 2。
4. 保持主机、鼠标、USB 和 Wi-Fi 工况一致，先 `log off`，再 `log on`，各执行 `perf on` 后连续移动鼠标同样长时间。每轮用 `perf off`、`perf status` 记录输入及提交率、实际 BLE 间隔、P95、队列最大等待、鼠标解码/入队最大时间及丢弃。可另开 `debug on` 单独测采样诊断的影响。若输入间隔接近 45 ms，重点对照鼠标链路；若输入更快而 BLE 输出提交更慢，检查 Mac 链路和发送失败。应用统计无法直接测量 Mac 空口接收时间。
