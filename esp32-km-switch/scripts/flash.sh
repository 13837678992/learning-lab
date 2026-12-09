#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
check_port "$@"
pio_cmd run -e "$target" --target upload --upload-port "$1"
