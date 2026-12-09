# 自动键位布局

首次在物理键盘按 Fn+S，确认键盘处于 Windows 模式，再通过 UART 发送 `calibrate windows`，或在 Web 把原始输入布局设为 Windows 后保存。此后用切换快捷键切换电脑。若误按物理 Fn+A/S，可重新按 Fn+S 并再次校准，或在确认当前模式后选择相符的输入布局。

| 输入键 | Mac 输出 | Windows 输出 |
|---|---|---|
| Ctrl | Control | Ctrl |
| Shift | Shift | Shift |
| Win | Option | Win |
| Alt | Command | Alt |

切换 Mac 时应用 FN_A 等效动作，切换 Windows 时应用 FN_S 等效动作。软件映射互换左右两组 Alt/GUI 位并保留 Ctrl 和 Shift。它改变 ESP32 的输出报告，原键盘固件模式保持由键盘管理。媒体和功能键依赖键盘以标准 HID Usage 报告。最多 16 条自定义键值规则可覆盖已测的功能差异。输入布局未知时不做自动互换，并报告布局失败。

AUTO 优先验证键盘专用适配，返回 Unsupported 时走软件映射。SOFTWARE_MAPPING 直接使用映射。VENDOR_COMMAND 要求实现适配。实现新适配时必须记录匹配身份、Service UUID、Characteristic UUID、Report ID、真实写入数据及方式、成功与超时条件和读回确认。确认原键盘进入目标布局后直接转发匹配报告。
