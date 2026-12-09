# 烧录到已确认的 ESP32-S3

从项目目录运行 `./scripts/list-devices.sh`，确认 UART 所对应的串口。选择目标设备后执行

```bash
./scripts/flash.sh /dev/cu.usbserial-0001
./scripts/monitor.sh /dev/cu.usbserial-0001
```

如果只使用发布的分段固件，先在发布目录执行 `shasum -a 256 -c SHA256SUMS`，再以 `flash-args.json` 中的参数和地址调用 esptool。分段烧录用于常规更新，保留 NVS 分区。合并固件从地址 0 开始，填充区可能覆盖 NVS，仅用于已明确授权初始化的设备。USB HID 连接电脑时使用原生 USB 接口。
