# 设备配置

默认值在 `src/config/device_profiles.h`。修改 `BLE_DEVICE_NAME` 设置广播名，`KEYBOARD_NAME` 和 `MOUSE_NAME` 设置首次发现条件。名称使用最多 31 字节，BLE 扫描响应里最多 29 字节。外设已绑定时使用 BLE 地址类型和解析后的身份管理，修改名称后绑定继续有效。

`DEVICE_A` 和 `DEVICE_B` 分别配置名称、`OS::Mac` / `OS::Windows`、`Link::Ble` / `Link::Usb`、对应的 `Action::FnA` / `Action::FnS` 以及快捷键。两个配置共享各一种输出传输。配置导入要求操作系统、布局动作一致。默认目标与最近目标以索引 0/1 表示。自动重连、记忆和 LED 为独立选项。

NVS 配置损坏或当前二进制版本无法识别时回到默认值。JSON 格式版本 0 会补入默认 LED 极性并迁移到版本 1。导出仅包含配置数据，身份及配对密钥留在设备上。NVS 记录最近一次成功切换的输出布局。开机按恢复目标重新执行布局控制。保存配置后重启应用。
