#!/usr/bin/env bash
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target=esp32s3_n16r8
pio_cmd() {
    if command -v pio >/dev/null 2>&1; then pio "$@"
    elif [[ -x .venv/bin/pio ]]; then .venv/bin/pio "$@"
    elif [[ -x "$HOME/.platformio/penv/bin/pio" ]]; then "$HOME/.platformio/penv/bin/pio" "$@"
    else echo 'PlatformIO 缺失。请执行 ./scripts/setup-macos.sh' >&2; return 127
    fi
}
check_port() {
    if [[ $# != 1 || "$1" != /dev/cu.* || ! -c "$1" ]]; then
        echo "用法 $0 /dev/cu.<UART串口>" >&2
        return 2
    fi
}
