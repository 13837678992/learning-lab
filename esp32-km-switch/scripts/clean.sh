#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
[[ $# == 0 ]] || { echo "用法 $0" >&2; exit 2; }
pio_cmd run -e "$target" --target clean
