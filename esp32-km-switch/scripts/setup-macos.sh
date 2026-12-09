#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
[[ "$(uname -s)" == Darwin ]] || { echo '此脚本适用于 macOS'; exit 2; }
if ! xcode-select -p >/dev/null 2>&1; then
    echo '请运行 xcode-select --install 并完成系统安装。' >&2
    exit 1
fi
if ! command -v python3 >/dev/null || ! command -v git >/dev/null; then
    command -v brew >/dev/null || { echo '请先安装 Homebrew，再重新运行。'; exit 1; }
    command -v git >/dev/null || brew install git
    command -v python3 >/dev/null || brew install python
fi
if ! pio_cmd --version >/dev/null 2>&1; then
    python3 -m venv .venv
    .venv/bin/python -m pip install 'platformio==6.1.19' 'urllib3<2; sys_platform=="darwin"'
fi
# PlatformIO 安装 ESP-IDF、CMake、Ninja 及目标工具链。
pio_cmd run -e "$target"
