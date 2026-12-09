# 开发

- `src/config` 定义设备配置、存储与配置服务。
- `src/core` 管理目标切换、快捷键、输入状态及布局。
- `src/input` 实现 BLE Host 和 HID 描述符解析，声明厂商接口。
- `src/output` 实现 TinyUSB 并提供共享 HID 描述符，BLE GATT HID Server 与中央角色共用 `src/input/ble.cpp` 中的 NimBLE Host。
- `web/index.html` 内嵌到固件，网页无需构建工具。
- `scripts/test.sh` 运行 C++ 宿主机测试，`scripts/package-release.sh` 打包目标产物。
- `scripts/clean.sh` 清理当前构建环境的缓存。

项目版本在根 CMake 文件中，状态和文档随版本维护。依赖由 PlatformIO 和 IDF Component Manager 解析，固件环境为 `esp32s3_n16r8`。
