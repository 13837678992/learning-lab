#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
pio_cmd device list || true
system_profiler SPUSBDataType
