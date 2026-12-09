#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
"${CXX:-clang++}" -std=c++17 -Wall -Wextra -Werror -fsanitize=undefined -Isrc \
    src/core/*.cpp src/config/device_profiles.cpp src/input/hid_parser.cpp test/core.cpp -o "$tmp/test"
"$tmp/test"
