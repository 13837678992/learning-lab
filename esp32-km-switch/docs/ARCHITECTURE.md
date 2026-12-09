# 固件架构

```mermaid
flowchart LR
  KM[BLE 键盘和鼠标] --> GAP[NimBLE Central + GATT Client]
  GAP --> P[Report Map 解析]
  P --> Q[FreeRTOS 输入队列]
  Q --> T[统一路由任务]
  T --> B[NimBLE HID GATT Server]
  T --> U[TinyUSB HID Device]
  B --> Mac[MacBook]
  U --> PC[Windows]
  T --- L[键位控制器]
  T --- N[NVS 配置]
  WEB[UART 按需启用 Web] --> N
```

NimBLE Host 任务负责发现、绑定、加密与报告订阅。输入仅以解码后的事件进入有界队列。报告积压溢出后执行中性状态恢复。输出状态变化带连接世代标记，路由任务在下一次输入处理前丢弃旧会话状态。USB 切换会等待端点可再提交，BLE 通知确认的是协议栈接收。

切换尝试按目标就绪、清理源与目标、布局动作、提交目标的顺序执行。厂商命令执行异常或执行后目标失效时尝试恢复旧输入布局，无法确认就标记未知。配置写入采用延迟写回，网络任务只提交配置或控制请求。
