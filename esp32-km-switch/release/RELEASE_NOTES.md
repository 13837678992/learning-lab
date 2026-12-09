# ESP32-KM-Switch 0.1.2

- 构建提交 `ff1989a4bc0968ff009c0b974fe6229c02794ea4`
- 固件文件时间（UTC）`2026-12-09T07:49:49.145373+00:00`
- `PlatformIO Core 6.1.19`
- ESP-IDF 软件包 `3.50500.0`（ESP-IDF 5.5.0）
- `esp32s3`，16MB Flash，DIO，80m
- 分区表 `partitions.csv`（NVS、PHY 初始化、factory 应用）

| 地址 | 文件 | 字节 |
|---|---|---:|
| `0x0` | `bootloader.bin` | 21088 |
| `0x8000` | `partition-table.bin` | 3072 |
| `0x10000` | `firmware.bin` | 1169072 |
| `0x0` | `merged-firmware.bin` | 1234608 |

使用 `shasum -a 256 -c SHA256SUMS` 校验。硬件验收见 ../docs/TESTING.md。
