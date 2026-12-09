#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
"${CXX:-clang++}" -std=c++17 -Wall -Wextra -Werror -fsanitize=undefined -Isrc \
    src/core/*.cpp src/config/device_profiles.cpp src/input/hid_parser.cpp test/core.cpp -o "$tmp/test"
"$tmp/test"
idf="${PLATFORMIO_CORE_DIR:-$HOME/.platformio}/packages/framework-espidf"
json="${KM_CJSON_DIR:-$idf/components/json/cJSON}"
if [[ ! -f "$json/cJSON.c" ]]; then
    echo '运行 ./scripts/setup-macos.sh 安装 ESP-IDF，以测试配置持久化。' >&2
    exit 1
fi
"${CC:-clang}" -fsanitize=undefined -I"$json" -c "$json/cJSON.c" -o "$tmp/cJSON.o"
"${CXX:-clang++}" -std=c++17 -Wall -Wextra -Werror -fsanitize=undefined -Isrc \
    -Itest/support -I"$json" src/config/storage.cpp src/config/device_profiles.cpp \
    test/storage.cpp "$tmp/cJSON.o" -o "$tmp/storage"
"$tmp/storage"
"${CXX:-clang++}" -std=c++17 -Wall -Wextra -Werror -fsanitize=undefined -Isrc \
    -Itest/support src/config/logging.cpp test/logging.cpp -o "$tmp/logging"
"$tmp/logging"
