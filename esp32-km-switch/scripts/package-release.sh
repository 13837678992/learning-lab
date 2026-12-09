#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
[[ $# == 0 ]] || { echo "用法 $0" >&2; exit 2; }
pio_cmd run -e "$target"
build=".pio/build/$target"
python3 scripts/package_release.py "$build" "$(pio_cmd system info --json-output)"
