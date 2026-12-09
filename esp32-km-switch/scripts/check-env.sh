#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
uname -m
sw_vers || true
xcode-select -p || true
for app in brew git python3 cmake ninja code node npm; do
    if command -v "$app" >/dev/null; then "$app" --version; else echo "$app 未加入 PATH"; fi
done
pio_cmd --version || true
pio_cmd pkg list -e "$target" || true
