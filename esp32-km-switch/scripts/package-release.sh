#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
[[ $# == 0 ]] || { echo "用法 $0" >&2; exit 2; }
pio_cmd run -e "$target"
build=".pio/build/$target"
core="${PLATFORMIO_CORE_DIR:-$HOME/.platformio}"
python3 scripts/package_release.py "$build" "$core" "$(pio_cmd --version)"
