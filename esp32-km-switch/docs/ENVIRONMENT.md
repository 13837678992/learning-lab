# 开发环境

| 工具 | 本机检测结果 |
|---|---|
| 架构 | arm64 |
| macOS | 15.7.7（24G720） |
| Xcode Command Line Tools | `/Library/Developer/CommandLineTools` |
| Homebrew | 7.0.20 |
| Git | 2.39.5（Apple Git-154） |
| Python | 3.9.6（系统现有版本） |
| PlatformIO Core | 6.1.19（项目 `.venv`） |
| Node.js / npm | 20.20.2 / 10.8.2（现有版本） |
| VS Code CLI | 未加入 PATH |
| ESP-IDF / CMake / Ninja | 由 PlatformIO 管理 |

`./scripts/check-env.sh` 可重查本机版本。系统 Python 和 Node 默认版本保持原样。

PlatformIO 已安装 ESP-IDF 5.5.0（`3.50500.0`）、Xtensa ESP32-S3 GCC 14.2.0+20241119、CMake 3.30.2、Ninja 1.13.2。工具链镜像曾在传输中途断开，恢复下载后按 PlatformIO 注册表 SHA-256 校验再重新构建。
