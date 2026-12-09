# ESP32-KM-Switch 0.1.1

- 构建提交 `136eab7cdbb88e095e8735827678ed1a4d52d229`
- 固件文件时间（UTC）`2026-12-09T07:30:49.817095+00:00`
- `PlatformIO Core 6.1.19`
- ESP-IDF 软件包 `3.50500.0`（ESP-IDF 5.5.0）
- `esp32s3`，16MB Flash，DIO，80m
- 分区表 `partitions.csv`（NVS、PHY 初始化、factory 应用）

| 地址 | 文件 | 字节 |
|---|---|---:|
| `0x0` | `bootloader.bin` | 21088 |
| `0x8000` | `partition-table.bin` | 3072 |
| `0x10000` | `firmware.bin` | 1135920 |
| `0x0` | `merged-firmware.bin` | 1201456 |

使用 `shasum -a 256 -c SHA256SUMS` 校验。硬件验收见 ../docs/TESTING.md。
