#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
check_port "$@"
pio_cmd device monitor -p "$1" -b 115200 --echo --filter send_on_enter --eol LF --dtr 0 --rts 0
