# macOS 开发环境

在项目根目录运行 `./scripts/check-env.sh` 核对环境。执行 `./scripts/setup-macos.sh` 安装缺少的 PlatformIO 并构建。脚本优先使用现有 PlatformIO，否则在项目目录建立 Python 虚拟环境。PlatformIO 管理 ESP-IDF、交叉编译器、CMake 和 Ninja。

若缺少 Apple Command Line Tools，运行 `xcode-select --install` 并完成确认。Node、npm 和 VS Code 为可选工具。编译和 Web 页面构建无需 Node。
