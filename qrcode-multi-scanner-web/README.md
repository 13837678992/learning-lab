# qrcode-multi-scanner-web

[打开二维码扫描工具](https://zhihengdu.github.io/learning-lab/qrcode-multi-scanner-web/) · [安装与离线使用](#方案-c离线-pwa-版本)

完全离线的 **Web 二维码数据接收端**。用于在两台**没有任何网络连接**的设备之间，通过「生成端屏幕显示二维码 → 接收端摄像头扫码」的方式传输文本数据。

它是仓库中以下生成端工具的接收端（不修改生成端任何代码）：

| 工具 | 角色 | 当前实际输出的二维码内容 |
|---|---|---|
| [`qrcode-transfer-web`](../qrcode-transfer-web) | 生成端（单文件网页版） | 纯文本分片，每片 ≤1200 UTF-8 字节，无头部 |
| [`large-qrcode-transfer`](../large-qrcode-transfer) | 生成端（Electron + Vue3） | 纯文本分片（`App.vue` 纯文本重构后的实际行为） |
| [`qrcode-multi-scanner`](../qrcode-multi-scanner) | 原 Android 接收端（Kotlin + CameraX + ML Kit） | 第一阶段：按顺序直接拼接 rawValue，导出 TXT |

技术栈：纯 HTML5 + CSS3 + JavaScript ES Modules + Vite；解码引擎 [zxing-wasm](https://github.com/Sec-ant/zxing-wasm)（ZXing-C++ 编译的 WebAssembly）；无前端框架、无后端、无云服务、无统计、无任何运行时外部请求。

---

## 一、源码分析结论：协议兼容性（请先读）

开发前完整阅读了 `qrcode-multi-scanner`、`qrcode-transfer-web`、`large-qrcode-transfer` 的真实源码。**仓库里同时存在两套「协议」，但它们的状态不同：**

### 1. 当前生成端实际输出的协议：纯文本分片（主路径）

源码位置：`qrcode-transfer-web/src/main.js`（`splitPlainText` / `generateQrCode`）与 `large-qrcode-transfer/src/renderer/utils/split.js`、`core/encoder.js`。

- 把原文按 Unicode 码点切成 **每片 ≤1200 UTF-8 字节** 的片段（不会切坏 emoji 等代理对）；
- 每片**直接**生成二维码：纠错等级 M、margin 2、可选尺寸 500 / 1000 / 1500 px；
- **二维码里没有编号、没有总数、没有任务 ID、没有校验值、没有压缩**——扫出来就是原文的一个片段；
- 生成端支持「上一张 / 下一张 / 自动播放（500ms / 1s / 2s）」，自动播放到末尾会**循环回第一张**。

Android 端第一阶段（`qrcode-multi-scanner`）正是按这个协议实现的：每张 `rawValue` 独立保存、用户点「完成」后按扫描顺序直接拼接、导出 `二维码扫描_YYYYMMDD_HHmmss.txt`。Android README 里也写明：**分片编号解析、校验、gzip 解压属于第二阶段，尚未实现**；`ScanItem.partIndex/totalParts` 恒为 null。

### 2. 文档与历史代码中定义的协议：JSON 协议帧（兼容支持）

源码位置：`large-qrcode-transfer/docs/protocol.md`、`src/renderer/core/protocol.js`、`utils/compress.js`、`utils/checksum.js`、`README.md`。`docs/progress.md` 记录了「纯文本模式重构」——**当前生成端 UI 已不再使用这套 JSON 帧**，但文档与工具函数仍在仓库中。

```
{"app":"large-qrcode-transfer","version":"1.0","id":"<32位hex>","index":1,"total":30,
 "checksum":"<md5>","data":"<gzip+base64 数据分片>"}
```

- 生成流程（按文档）：原文 → UTF-8 → gzip → Base64 → 按 2000 字符分片 → 每片封装为协议帧；
- 接收流程：按 `index` 升序拼接 `data` → 对拼接后的 **Base64 字符串** 计算 MD5 并与 `checksum` 比对 → Base64 解码 → gzip 解压 → UTF-8 解码；
- 字段：`app`、`version`（仅支持 `1.0`）、`id`（任务标识）、`index`（1 起）、`total`、`checksum`、`data`。

### 3. Web 接收端的处理方式：自动识别、两套都兼容、不发明新协议

`src/protocol.js` 的 `parseQrPayload(raw)` 负责判定：

- 文本形如 JSON 且 `app === "large-qrcode-transfer"` → 按 JSON 协议帧解析与校验（版本不支持、字段非法会给出中文原因，不污染任务）；
- 其他任何内容 → 原样当作纯文本分片，**不 trim、不修改**。

| 能力 | 纯文本分片（当前生成端） | JSON 协议帧（文档格式） |
|---|---|---|
| 单次扫码展示原文 | ✅ | ✅（单片即可恢复时自动校验并解压展示） |
| 连续扫码自动接收 | ✅ | ✅ |
| 自动过滤重复分片 | ✅ 按内容去重（见下方限制） | ✅ 按 `index` 去重 |
| 分片编号 / 总数解析 | ❌ 协议无此字段 | ✅ |
| 乱序接收合并 | ❌ 协议无编号，只能按扫描顺序 | ✅ 按 `index` 排序 |
| 缺失分片编号 / 统计 / 补扫 | ❌ 协议无总数 | ✅ 缺失区间、补扫后自动合并 |
| 不同任务数据隔离 | 单一纯文本任务（无任务 ID） | ✅ 按 `id` 分任务，界面可切换 |
| 完整性校验 | ❌ 协议无校验字段（界面如实标注「协议无校验字段」） | ✅ MD5 校验，失败不标记完成 |
| 数据解压 | ❌ 无需解压 | ✅ gzip（pako） |
| 完成判定 | 无总数，**需用户自行判断并保存**（结果区实时可保存） | ✅ 全部到齐自动合并 + 校验 |
| 导出文件 | `二维码扫描_YYYYMMDD_HHmmss.txt`（UTF-8） | 同左 |

> **没有为了新功能修改任何生成端代码，也没有发明新的二维码协议。** 纯文本分片缺少编号/总数/校验是原协议本身的限制，界面与本文档都如实说明，而不是伪造这些能力。

#### 纯文本分片的固有限制（重要）

1. **内容去重**：摄像头会连续多帧识别到同一张二维码，自动播放循环时旧分片也会再次出现，所以纯文本模式按「内容是否已接收过」去重。代价是：如果原文里恰好存在内容完全相同的两个分片（例如整段重复字符、生成端测试数据 `'测试Test🎉\n'.repeat(...)` 这种 1200 字节恰好整除的重复内容），自动模式无法区分「同一张码又扫到」和「下一张内容相同的码」，会把后者当重复跳过。
   - 兜底：连续模式识别到重复内容时，状态栏会提示，并且「连续扫码」面板会出现 **「追加刚识别的重复分片」** 按钮，可对每一张内容相同的二维码手动追加（类似 Android 端手动「扫描下一张」）；也支持「撤销最后一片」。
   - 图片入口是用户逐张明确选择的文件，纯文本分片一律**强制追加**、不做内容去重（等价于 Android 端手动扫描），因此重复内容的多张 PNG 可以完整恢复。
2. **顺序即拼接顺序**：纯文本协议没有编号，乱序扫描会按扫描顺序拼接；需要乱序/缺失补扫/校验时只能使用带 `index/total/checksum` 的 JSON 协议帧。
3. **无自动完成**：纯文本模式没有总分片数，接收过程中随时可以保存当前已拼接结果；请确认全部扫完后再保存。

---

## 二、Android 端与 Web 端功能对照表

| 功能 | Android `qrcode-multi-scanner` | Web `qrcode-multi-scanner-web` |
|---|---|---|
| 单张扫描（识别后停止，展示原文、复制、再次扫描） | ✅ | ✅（摄像头 + 图片入口；单次结果不污染连续任务） |
| 多张合并（按顺序拼接） | ✅ 手动逐张扫描，点「完成」拼接 | ✅ 连续扫码自动接收，结果区实时可保存；也支持图片多选逐张识别 |
| 每张独立保存（不边扫边拼） | ✅ `ScanSession.items` | ✅ `ScanSession.tasks` 保存分片原文，结果按需计算 |
| 删除条目 | ✅ 条目详情删除并重排 | 部分：纯文本支持「撤销最后一片」与分片列表查看；完整按编号管理见协议帧 |
| 复制到剪贴板 | ✅ | ✅（Clipboard API + 降级 `execCommand`） |
| 保存为 TXT（`二维码扫描_YYYYMMDD_HHmmss.txt`，UTF-8） | ✅ MediaStore / SAF | ✅ Blob 下载；支持 Web Share 时显示「分享」按钮 |
| 完全离线、无网络权限/请求 | ✅ 移除 INTERNET 权限 | ✅ 无任何外部请求（测试监控确认），WASM/Worker/图标全部本地内联 |
| 后置摄像头优先 | ✅ `DEFAULT_BACK_CAMERA` | ✅ `facingMode: { ideal: 'environment' }`，可切换摄像头并保留数据 |
| 高分辨率分析流 | ✅ 1920×1440（4:3），协商失败自动降级 | ✅ 默认请求 1920×1080（ideal，可设 1280×720 / 1920×1440 / 3840×2160），不支持自动降级 |
| 高密度二维码优化 | ✅ 高分辨率 + 对焦 + 缩放档位 + 0.85 取景框 | ✅ 实际视频分辨率采集、扫描框坐标映射优先识别、整帧回退、缩放档位、连续对焦请求 |
| 缩放档位 | ✅ 按设备能力推导 | ✅ 同逻辑移植（1× / 2× / 3× / 5× / max，≤8×），无能力时隐藏 |
| 手电筒 | ❌（未实现） | ✅ 设备暴露 `torch` 能力时显示 |
| 点击对焦 | ✅ 测光对焦 3 秒自动取消 | 简化：点击画面重新请求 `focusMode: continuous`（浏览器不暴露点对焦，能力因设备而异） |
| 持续失败引导提示 | ✅ 5 秒后提示一次 | ❌ 未实现（仅固定引导文案） |
| 连续自动扫码（无需逐张点按） | ❌ 第一阶段手动点「扫描下一张」 | ✅ 摄像头保持工作、单任务串行解码、动态节流、重复快速忽略、不弹阻塞提示 |
| 协议帧：编号/总数/乱序/缺失/任务隔离/MD5/gzip | ❌ 第二阶段（未实现） | ✅ 兼容 `docs/protocol.md` 的 JSON 帧（当前生成端未输出该格式） |
| 进度显示（已接收/总数/缺失/百分比/缺失区间） | ❌ | ✅（纯文本协议如实显示「—」并说明原因） |
| 重置任务二次确认 | ✅ 重新扫描确认 | ✅ 确认弹窗；暂停/切换摄像头保留数据 |
| 扫码内容日志脱敏 | ✅ 不记录内容 | ✅ 不记录、不上报、不写 localStorage（仅设置项写 localStorage） |
| 任务持久化（进程/刷新后保留） | ❌ 仅内存（README 说明） | ❌ 仅内存（刷新页面任务丢失；设置项保留） |
| 从本地图片识别二维码 | ❌ | ✅ 单张/多张依次识别，结果加入当前连续任务（摄像头不可用时的备用入口） |
| PWA 离线安装 / 单 HTML 自包含 | ❌（APK 安装） | ✅ PWA（Service Worker 预缓存）+ 单文件 HTML（约 1.37 MB） |
| 设置 | ❌ | ✅ 分辨率偏好、扫描框优先、震动/提示音、调试信息 |

---

## 三、快速开始

```bash
cd qrcode-multi-scanner-web
npm ci
npm run dev        # 开发：http://127.0.0.1:5175
npm run build      # 生成 dist/ 标准版 + dist/single.html + 根目录单文件版
npm test           # 单元测试（node --test，34 项）
npm run test:e2e   # 浏览器端到端（真实生成端数据/图片入口/协议帧/下载）
```

其他验证脚本（先 `npm run build`）：

```bash
node tests/e2e/real-generator.mjs   # 直接打开原 Web 生成端产生真实二维码 PNG，再交给本接收端恢复
node tests/e2e/camera.mjs           # 模拟 1920×1080 摄像头流，走完整摄像头扫码链路
node tests/e2e/offline.mjs          # PWA 预缓存 → 断网刷新 → 断网解码/保存
node tests/e2e/single-html.mjs      # 单文件 HTML 在 file:// 下的解码/摄像头/离线验证
node tests/e2e/permission.mjs       # 摄像头权限拒绝与图片入口回退
node tests/e2e/bench-decode.mjs     # 高密度二维码识别基准（zxing-wasm vs BarcodeDetector）
node tests/e2e/perf.mjs             # 连续扫码性能（约 12 秒）
```

> 端到端脚本使用 `playwright-core` 驱动本机已安装的 Google Chrome（默认 macOS 路径 `/Applications/Google Chrome.app/...`，其他平台请设置 `CHROME_PATH` 或修改 `tests/e2e/helpers.mjs` 的 `chromePath()`）。

### 构建产物

```
dist/
├── index.html                     # 标准版入口（引用 assets/、manifest、sw.js）
├── assets/index-*.js              # 应用 + zxing-wasm JS + 内联 Worker（含 base64 wasm，约 1.4 MB）
├── assets/index-*.css
├── manifest.webmanifest           # PWA manifest
├── icons/icon-192.png / icon-512.png / apple-touch-icon.png
├── sw.js                          # 离线 Service Worker（构建时注入预缓存列表与版本号）
└── single.html                    # 单 HTML 自包含版（1.37 MB）
二维码接收工具-单文件版.html          # 单文件版的项目根目录副本（与 dist/single.html 相同）
```

- 标准版 `dist/` 是 **PWA 版本**：约 2.8 MB，除 `single.html` 外全部在首次加载时由 `sw.js` 预缓存（HTML、JS、CSS、manifest、3 个图标，共 7 项；WASM 与 Worker 已内联在 JS 中）。
- 单文件版：CSS / JS / 图标（内联 SVG / data URL）/ Worker（base64 Blob）/ WASM（base64 内联进 Worker 代码）全部在**一个 HTML** 内，无任何外部引用。

---

## 四、完全离线使用说明

### 运行时网络行为

- 无 CDN、无远程字体、无远程图标、无统计、无在线校验、无远程二维码识别；
- zxing-wasm 默认会从 jsDelivr 拉取 wasm —— 本项目在构建时把 `zxing_reader.wasm` **base64 内联进 Worker**，并调用 `prepareZXingModule({ overrides: { wasmBinary, locateFile } })` 完全绕过默认路径；构建时还把库内残留的 jsDelivr 地址字符串改写为本地相对路径，产物中不残留 CDN 地址；
- 离线扫码测试监听 `page.on('request')`，断言除当前页面来源、`data:`、`blob:`、`file:` 外**零外部请求**，结果见「测试结果」。

### 方案 A：完整静态资源版本（`dist/`）

- 把整个 `dist/` 复制到接收设备/本机任意目录；
- **必须通过 HTTP(S) 静态服务访问**（不能直接双击 `dist/index.html`：ES Module 脚本在 `file://` 下会被浏览器 CORS 拦截，且 Service Worker 无法注册）；
- 浏览器调用摄像头要求**安全上下文**：`https://` 或 `http://localhost` / `http://127.0.0.1`。在本机运行 `python3 -m http.server 8080`（或 `npm run preview`）后访问 `http://localhost:8080` 即可调用摄像头，全程不需要互联网；
- 静态服务只提供本机文件，不涉及与生成设备的任何网络通信。

### 方案 B：单 HTML 自包含版本

文件：`dist/single.html`（或项目根目录 `二维码接收工具-单文件版.html`），可直接双击用浏览器打开（`file://`）。

| 平台 / 浏览器 | 图片识别（内联 Worker + WASM） | 实时摄像头扫码 | 说明 |
|---|---|---|---|
| 桌面 Chrome / Edge（macOS/Windows/Linux） | ✅ 实测可用 | ✅ 实测可用（无头 Chrome + 模拟摄像头设备，`file://` 下 `isSecureContext === true`，`getUserMedia` 成功返回 1920×1080 流） | 需系统授予浏览器摄像头权限；无物理摄像头的无头环境会得到 `NotAllowedError` |
| Android Chrome | 预期可用（同 Chromium 内核，**待真机验证**） | **待真机验证**（桌面 Chrome `file://` 可调用；部分 Android 版本对 `file://` 摄像头有限制） | 若 `file://` 摄像头被拒，请改用方案 C 的 PWA |
| iOS Safari（本地文件 / 文件 App 打开） | 预期可用（**待真机验证**） | ❌ 不可用（Safari 对 `file://` 不提供摄像头，且 `getUserMedia` 需要 HTTPS 安全上下文） | iOS 请使用方案 C（HTTPS 首次加载后离线），详见下文 |
| Firefox | 预期可用（**待验证**） | 取决于版本，**待验证** | — |

> 结论：**不能为了单文件交付牺牲真实扫码能力** —— 单文件版保留了完整的内联 Worker + WASM 解码链路，桌面 Chrome 可实时扫码；但 iOS Safari 无法通过本地 HTML 使用摄像头，这是平台限制，不是页面缺陷，请用 PWA。

### 方案 C：离线 PWA 版本

#### 安装与断网验收

1. 接收设备联网打开 [GitHub Pages 扫码工具](https://zhihengdu.github.io/learning-lab/qrcode-multi-scanner-web/)。iPhone 用 Safari 点「分享 → 添加到主屏幕」，如有「作为 Web App 打开」选项请开启。Android 用 Chrome 菜单选择「安装应用」或「添加到主屏幕」。
2. **保持联网，从主屏幕图标启动一次**。浏览器与独立窗口可能使用不同的存储。打开设置，等待「正在准备离线资源……」变成「离线资源已就绪，可以断网使用。」。首次打开前必须能访问 HTTPS 站点或 localhost。开发服务器不注册 SW。
3. 点「开启摄像头」并允许访问。设置中的「支持」表示浏览器提供摄像头接口，权限与硬件仍需实际开启验证。解码器在开启摄像头或首次选图时初始化。若失败，检查系统和站点相机权限、关闭占用相机的应用，避免内嵌浏览器和普通 HTTP。
4. 关闭应用，关闭 Wi-Fi 和蜂窝网络，再从图标启动。先用测试码确认识别，再让隔离的生成端逐张展示分片，接收端选择连续模式并导出 TXT。摄像头画面、二维码内容和结果都在本机处理。Pages 只提供静态文件，生成端无需联网。

#### 缓存与更新

自定义 Service Worker 只控制扫码子目录。构建脚本枚举运行资源，为每项生成 SHA-256 完整性值。当前 ZXing WASM 为 958,792 字节，构建会核对 JS 中的完整 Base64 内容。Worker 同样内联，运行时无需 CDN、独立 WASM 下载或 Workbox 文件大小配置。单 HTML 单独分发。设置中的就绪提示要求 SW 已激活、控制本页且全部缓存条目存在。

缓存失败时查看设置中的出错路径，检查网络、存储空间和浏览器站点数据策略后联网重试。清除站点数据、隐私模式或系统回收空间都可能导致离线缓存丢失。先导出任务再清理站点数据并重新安装。iOS 和 Android 的安装、相机授权、刘海屏布局与飞行模式冷启动待真机验证。

版本号来自 `package.json`，SW 缓存版本由资源内容和 SW 模板生成。更新时联网打开应用等待下载，保存任务后关闭全部扫码标签页和独立窗口，再打开核对设置中的版本及离线状态。不会强制刷新或立即接管扫描中的页面。不要在未导出时关闭应用。

#### GitHub Pages 部署

仓库 Settings → Pages → Build and deployment 中选择 GitHub Actions。先确认没有其他站点需要合并，Pages 每次发布都会替换整个站点。`.github/workflows/deploy-pages.yml` 在 master 的扫码目录或部署文件变化时串行发布，也可从 Actions 选择 master 手动运行。工作流使用 Node 22、`npm ci`、`npm test` 和 `npm run build:pages`，只上传子项目的 `site/`，其中包含导航首页和 `qrcode-multi-scanner-web/`。无需提交 site。

本地在子项目目录运行 `npm ci && npm run build:pages && npm run test:pages`，通过 Chrome 在实际子路径模拟断网重开、图片识别、连续扫码、导出、安装失败及等待更新。普通 `npm run build` 仍生成相对路径 dist 和单文件版。

### 各平台推荐方式

| 平台 | 推荐离线方式 | 首次是否需要网络/安全来源 | 实时摄像头 | 备注 |
|---|---|---|---|---|
| macOS / Windows / Linux 桌面 Chrome/Edge | 方案 C（PWA）或方案 B（单 HTML） | PWA 首次需 HTTPS 或 localhost；单 HTML 不需要 | 均可用 | 单 HTML 最省事 |
| Android Chrome | 方案 C（PWA，HTTPS 首次加载后完全离线）或单 HTML（待真机验证 `file://` 摄像头） | PWA 首次需安全来源 | PWA 可用（HTTPS/localhost） | 手机上没有 localhost 服务，推荐用任意 HTTPS 静态托管完成首次加载/安装 |
| iOS Safari / iOS PWA | 方案 C（必须 HTTPS 首次加载并安装到主屏幕） | **需要**（HTTPS） | 仅 HTTPS / 已安装 PWA 可用 | `file://` 本地 HTML 无法调用摄像头；**待真机验证** |

### 通过原二维码生成工具完成传输（不修改生成端）

1. 在生成设备打开 `qrcode-transfer-web/大容量二维码文本传输工具.html`（或 `large-qrcode-transfer`）；
2. 粘贴/输入文本 → 点击「生成二维码」；
3. 接收设备打开本工具 → 选择「连续扫码」→ 开启摄像头（或摄像头不可用时点「从图片识别」选择生成端导出的 PNG）；
4. 将生成端二维码（含四周白边）完整放入扫描框，保持 10–20 厘米；生成端可手动切换或自动播放（500ms/1s/2s）；
5. 接收端自动去重、按顺序拼接，下方实时显示进度与结果；确认全部扫完后点击「保存 TXT」（文件名 `二维码扫描_YYYYMMDD_HHmmss.txt`）；
6. 数据量大、或需要乱序/缺失补扫/校验时：本接收端已兼容 `large-qrcode-transfer/docs/protocol.md` 的 JSON 协议帧（当前生成端 UI 未输出该格式，若使用旧版/自定义发送端按该格式生成的二维码，可自动识别、乱序合并、缺失统计、MD5 校验与 gzip 解压）。

---

## 五、高密度二维码识别与解码引擎选择

### 引擎选择

- **采用 zxing-wasm（ZXing-C++ WebAssembly，reader 子包约 940 KB）**，在 Web Worker 中运行，WASM 以 base64 内联；
- **没有使用浏览器原生 `BarcodeDetector`**：它在 iOS Safari 上不可用（不满足跨平台要求），且在本机实测（Chrome 159，干净图片）耗时明显高于 zxing-wasm；仅作为对比基准测量，不参与运行时；
- 解码参数：`formats: ['QRCode']`、`maxNumberOfSymbols: 1`（同一帧最多处理一个二维码）、`tryHarder: true`、`tryRotate: true`、`tryInvert: false`、`tryDownscale: false`（不主动缩小高密度图）、`binarizer: 'LocalAverage'`、`textMode: 'Plain'`、`characterSet: 'UTF8'`。

### 高密度识别优化实现

- **采集分辨率 = 视频真实分辨率**：`canvas` 宽高取自 `video.videoWidth/videoHeight`，与 CSS 显示尺寸无关；默认请求 `width/height ideal 1920×1080`（可设置 1280×720 / 1920×1440 / 3840×2160，均为 ideal，设备不支持自动降级）；不设 `frameRate` 硬约束，避免为帧率牺牲分辨率。
- **扫描框映射到原始视频坐标**：`main.js` 的 `mapScanBoxToVideo()` 按 `object-fit: cover` 的缩放 + 居中裁切反算扫描框在视频像素中的矩形（含 3% 余量），直接裁剪该区域解码；与下一帧整帧解码交替进行（`cropNext`），框内优先、失败自动回退整帧。实测：二维码 1000px 大于 918px 扫描框时，裁剪 0/3、整帧 3/3。
- **单任务串行、不排队**：`Scanner` 同一时间只允许一个解码任务；上一帧未完成时不采集新帧，避免任务积压与内存增长。
- **动态扫描节奏**：每帧解码耗时越长，下一帧间隔越短（下限 20–30ms，上限 100–150ms），不为固定帧率降低画质；解码在 Worker 中执行，不阻塞预览与界面。
- **摄像头能力**：后置优先（`facingMode ideal environment`），启动后探测 `track.getCapabilities()`：缩放（推导档位 1×/2×/3×/5×/max）、手电筒、`focusMode: continuous`；不支持的能力自动隐藏，`applyConstraints` 全部 try/catch，绝不因参数不兼容导致启动失败；权限错误映射为中文提示（`NotAllowedError` / `NotFoundError` / `NotReadableError` / `SecurityError` 等）。
- **图片扫码**：按图片原始像素尺寸读取（仅在超过 6000px 时等比缩小防内存爆炸），使用图片原始分辨率解码，不缩小高密度二维码；多张图片严格串行处理。
- **内存/拷贝**：复用单个采集 canvas；`ImageData` 的 `ArrayBuffer` 通过 `postMessage` transfer 给 Worker（零拷贝）；解码只取 1 个结果。

### 实测数据（Chrome 159 无头，macOS；`tests/e2e/bench-decode.mjs`）

**测试二维码（真实生成端分片规则，纠错 M）：**

| 用例 | 字节数 | modules | QR Version |
|---|---|---|---|
| 中文 + emoji 分片 | 1200 | 133×133 | 29 |
| 随机 ASCII（Base64）分片 | 1200 | 133×133 | 29 |
| JSON 协议帧（约 150 字符 data） | 316 | 69×69 | 13 |

**图片尺寸 → 识别成功率 / 平均耗时（每格 3 次）：**

| 尺寸（px/module） | V29 中文+emoji zxing-wasm | V29 中文+emoji BarcodeDetector | V29 随机 ASCII zxing-wasm | V29 随机 ASCII BarcodeDetector | V13 协议帧 zxing-wasm | V13 协议帧 BarcodeDetector |
|---|---|---|---|---|---|---|
| 300px（2.19） | 3/3 · 2.8ms | 3/3 · 308ms* | 3/3 · 1.3ms | 3/3 · 12.3ms | 3/3 · 0.7ms | 3/3 · 13.3ms |
| 400px（2.92） | 3/3 · 2.2ms | 3/3 · 16.4ms | 3/3 · 1.5ms | 3/3 · 14.6ms | 3/3 · 0.9ms | 3/3 · 14.6ms |
| 500px（3.65） | 3/3 · 2.4ms | 3/3 · 16.5ms | 3/3 · 2.0ms | 3/3 · 16.5ms | 3/3 · 1.2ms | 3/3 · 10.2ms |
| 750px（5.47） | 3/3 · 3.0ms | 3/3 · 19.5ms | 3/3 · 2.9ms | 3/3 · 13.1ms | 3/3 · 2.2ms | 3/3 · 12.3ms |
| 1000px（7.30） | 3/3 · 4.0ms | 3/3 · 16.9ms | 3/3 · 3.9ms | 3/3 · 18.3ms | 3/3 · 3.3ms | 3/3 · 13.7ms |
| 1500px（10.95） | 3/3 · 8.1ms | 3/3 · 34.1ms | 3/3 · 8.1ms | 3/3 · 25.6ms | 3/3 · 7.2ms | 3/3 · 20.0ms |

\* BarcodeDetector 首次调用包含模型初始化开销。两者在**干净合成图片**上都能识别到约 2.2 px/module；选 zxing-wasm 的原因：iOS Safari 无 BarcodeDetector、耗时低一个量级、跨平台行为一致。

**模拟 1920×1080 摄像头整帧（V29 中文+emoji 1200 字节，二维码居中）：**

| 二维码摆放尺寸 | 扫描框裁剪 918×918（ROI） | 整帧 1920×1080 |
|---|---|---|
| 400px | 3/3 · 4.4ms | 3/3 · 9.0ms |
| 600px | 3/3 · 4.4ms | 3/3 · 8.9ms |
| 800px | 3/3 · 4.7ms | 3/3 · 9.1ms |
| 1000px（超出扫描框） | **0/3** · 3.4ms（被裁剪） | **3/3** · 8.9ms |

→ 验证了「扫描框优先 + 整帧回退」交替策略的必要性。

**真实生成端 500px 默认尺寸数据（`tests/e2e/real-generator.mjs`）**：直接运行 `qrcode-transfer-web/大容量二维码文本传输工具.html` 生成 6047 字节文本的 6 张二维码（500px，V29 左右），接收端图片入口 6/6 识别，单张约 11ms，恢复结果与原文本 SHA-256 完全一致。

> 以上均为**合成/生成端 PNG 与无头浏览器**测量，未在真机摄像头的运动模糊、反光、低光条件下测试；真机成功率**待真机验证**。

---

## 六、连续扫码性能与稳定性

`tests/e2e/perf.mjs`（Chrome 159 无头，模拟 1920×1080 摄像头流，循环播放 5 张不同的 V29 高密度二维码，每 900ms 切换，持续约 12.7 秒）：

| 指标 | 实测值 |
|---|---|
| 解码尝试 | 387 次（约 30.5 次/秒；单任务串行，无队列积压） |
| 成功解码 | 386 次 |
| 单次解码耗时（最近样本） | 5.2 ms |
| JS 堆占用 | 4.5 MB → 5.4 MB（无持续增长趋势） |
| 接收分片 | 5 / 5（自动播放循环期间重复分片全部被忽略） |
| 页面错误 | 无 |

其他连续扫码行为验证（`tests/e2e/camera.mjs`，模拟摄像头流）：

- 单次扫码：识别后自动暂停，结果不写入连续任务；
- 连续扫码：9 张不同分片依次接收，每张停留 600ms（多帧重复）不重复计数，恢复文本 SHA-256 与原文一致；
- 暂停摄像头保留数据，暂停期间不识别；继续后恢复；
- 重置任务需二次确认，取消保留数据，确认后清空；
- JSON 协议帧 75 帧：乱序接收（缺第 1 帧）→ 缺失 1 / 总数 75；补扫后自动合并、MD5 校验通过、恢复原文；
- 切换摄像头保留已接收数据；页面 hidden/visible 切换后无错误。

> 说明：无头 Chrome 的模拟摄像头流与真机 CPU/摄像头差异较大，以上数字仅代表本机桌面环境的参考值；Android/iOS 真机性能与发热**待真机验证**。

---

## 七、测试结果汇总（全部为实际运行输出，未编造）

环境：macOS Darwin 24.6.0，Node v20.20.2，Google Chrome 159.0.8154.108（无头），Vite 6.3.5，zxing-wasm 3.1.9。

| 脚本 | 结果 | 覆盖内容 |
|---|---|---|
| `npm test`（`tests/protocol.test.mjs` / `session.test.mjs` / `util.test.mjs`） | **34 通过 / 0 失败** | MD5 与 Node crypto 一致；协议帧解析/校验/版本拒绝；gzip+base64 还原；checksum 失败/损坏数据/非法 UTF-8；纯文本分片码点安全；内容去重/强制追加；乱序合并；缺失统计与补扫；冲突不覆盖；多任务隔离；reset；SHA-256 字节一致；文件命名；摄像头约束 |
| `node tests/e2e/real-generator.mjs` | **7 通过 / 0 失败** | 真实生成端 HTML 生成 6 张（6047 字节文本，500px PNG）→ 本接收端 6/6 识别 → 分片数一致 → SHA-256 字节一致 → 无外部请求 |
| `node tests/e2e/run.mjs` | **20 通过 / 0 失败** | 生成端方式 11 片（V2–V29）图片批量识别；连续合并 SHA-256 一致；协议帧重复分片过滤；47 帧乱序/缺失/补扫/校验；两任务隔离；TXT 文件名与内容；无 JS 报错；无外部请求（图片入口解码 min 3 / avg 5 / max 9 ms） |
| `node tests/e2e/camera.mjs` | **22 通过 / 0 失败** | 模拟 1920×1080 摄像头流：启动、实际分辨率、缩放档位/手电筒能力显示、单次扫码、连续扫码去重与合并、暂停/继续、重置确认、协议帧乱序补扫、切换摄像头、后台切换、无外部请求 |
| `node tests/e2e/offline.mjs` | **13 通过 / 0 失败** | SW 激活与作用域、7 项预缓存、断网重开与解码、SHA-256 比对、TXT 保存、无外部请求 |
| `node tests/e2e/single-html.mjs` | **9 通过 / 0 失败** | 单文件 1.37 MB；无外部 script/link/manifest；`file://` 下 `isSecureContext=true`、`mediaDevices` 存在；图片解码 17ms 成功；恢复一致；无外部请求；断网刷新仍可解码；桌面 Chrome + 模拟摄像头在 `file://` 下成功启动 1920×1080 流 |
| `node tests/e2e/permission.mjs` | **5 通过 / 0 失败** | 拒绝摄像头权限时的中文提示/重试按钮/状态；图片扫码备用入口仍可用；无 JS 报错 |
| `node tests/e2e/bench-decode.mjs` | 基准数据 | 见「五、高密度二维码识别与解码引擎选择」 |
| `node tests/e2e/perf.mjs` | 性能数据 | 见「六、连续扫码性能与稳定性」 |

### 未测试 / 待真机验证事项（如实列出）

以下内容**没有**在本次开发环境中验证（无 iOS/Android 真机、无物理摄像头、无法自动化 Safari）：

1. **iOS Safari**：实时摄像头扫码、PWA 安装/离线启动、内联 Worker/WASM 兼容性、`file://` 单文件限制（按平台知识预期 `file://` 无法调用摄像头，需 HTTPS PWA）——全部**待真机验证**；
2. **Android Chrome 真机**：后置摄像头选择、分辨率协商实际档位、对焦/缩放/手电筒能力差异、`file://` 单文件摄像头行为、PWA 安装与离线启动——**待真机验证**；
3. **桌面物理摄像头**：真实对焦/曝光/运动模糊/反光/低光下的高密度识别成功率（本次仅用合成 PNG 与 canvas 模拟流）；
4. **真机性能/发热/内存**：模拟流与真机 CPU 差异大；
5. **长时间（分钟/小时级）稳定性**：仅测约 12 秒循环，未做小时级浸泡测试；
6. **大文本端到端**：浏览器内实测到约 12 KB / 11 片、协议帧 75 片；原生成端 500KB–1MB（数百片）在浏览器中的渲染与合并耗时未实测（结果区一次性渲染全文，超大文本可能卡顿）；
7. **Firefox / Edge**：仅测 Chrome 159；其余 Chromium 内核预期一致但未实测；
8. **iOS 本地文件（文件 App）打开单 HTML**：未实测；
9. **JSON 协议帧与旧版/真实发送端联调**：当前仓库生成端 UI 不输出 JSON 帧，测试帧按 `docs/protocol.md` 与 `protocol.js`/`compress.js`/`checksum.js` 语义构造；若历史版本对 `checksum` 的计算对象不同（如对压缩字节而非 Base64 字符串），会校验失败（按文档实现为 Base64 字符串）。

---

## 八、已知问题与限制

1. **纯文本协议能力边界**：无编号/总数/任务 ID/校验；不能乱序合并、不能统计缺失分片、不能自动判断完成、不能校验完整性。界面明确显示「—」与说明文字，不伪造能力。
2. **纯文本内容去重与重复分片**：自动模式按内容去重（详见「一、3」）；如原文存在内容完全相同的多个分片，自动模式会跳过后续相同分片，需要手动点「追加刚识别的重复分片」，或改用图片入口（强制追加），或使用 JSON 协议帧。
3. **刷新/关闭页面丢失当前任务**：任务状态仅在内存中（与 Android 端一致）；设置项保存在 `localStorage`；如需保留结果请及时保存 TXT。
4. **结果区一次性渲染全文**：超大文本（数百 KB 以上）会占用 DOM 与渲染时间；未做虚拟滚动。
5. **点击对焦**：浏览器没有统一的点对焦 API，仅实现「点击画面重新请求连续对焦」；与 Android 的测光对焦体验不同。
6. **摄像头能力差异**：缩放/手电筒/连续对焦依赖浏览器是否通过 `track.getCapabilities()` 暴露；iOS Safari 上这些能力可能不可用，控件会自动隐藏。
7. **单文件版与 iOS**：`file://` 单文件在 iOS Safari 无法实时扫码（平台限制），请用 PWA（HTTPS）。
8. **PWA 首次部署**：必须从安全来源（HTTPS 或 localhost）加载一次才能安装/缓存；完全从未接触任何安全来源的设备无法首次安装 PWA。
9. **构建产物包含 pako 的 GitHub 链接字符串**（源码注释/元数据），不是运行时请求；所有端到端网络监控均确认零外部请求。
10. **文件类型**：原协议只传输文本，本工具只导出 UTF-8 TXT（沿用 Android 命名），不涉及二进制文件恢复。

---

## 九、项目结构

```
qrcode-multi-scanner-web/
├── index.html                 # 页面结构（顶部模式切换/设置、摄像头舞台、进度、结果、图片入口、弹层）
├── package.json
├── package-lock.json
├── vite.config.js             # 标准构建 + wasm 内联虚拟模块 + 去除 zxing CDN 地址 + Worker 配置
├── vite.config.single.js      # 单文件构建（vite-plugin-singlefile）
├── README.md
├── 二维码接收工具-单文件版.html  # 单文件构建产物副本（由 scripts/build.mjs 生成）
├── scripts/
│   ├── build.mjs              # 构建标准版 + 单文件版 + 注入 Service Worker 预缓存清单
│   └── make-icons.mjs         # 生成 PWA PNG 图标（纯 Node，无依赖）
├── public/
│   ├── manifest.webmanifest
│   ├── sw.js                  # 离线 Service Worker 模板（占位符由构建脚本替换）
│   └── icons/icon-192.png, icon-512.png, apple-touch-icon.png
├── src/
│   ├── main.js                # UI 绑定、摄像头循环、扫描框坐标映射、会话渲染、图片识别、设置
│   ├── styles.css
│   ├── camera.js              # getUserMedia、分辨率/能力探测、缩放档位、手电筒、对焦、错误映射
│   ├── scanner.js             # Worker 封装（单任务串行、transfer buffer）
│   ├── decode.worker.js       # zxing-wasm 解码 Worker（wasmBinary 内联）
│   ├── protocol.js            # 纯文本分片 / JSON 协议帧解析、MD5、gzip 还原、区间格式化
│   ├── session.js             # 连续任务会话：任务隔离、去重、乱序、缺失统计、自动合并
│   └── file.js                # TXT 命名/下载/分享/复制、本地图片读取
├── tests/
│   ├── protocol.test.mjs
│   ├── session.test.mjs
│   ├── util.test.mjs
│   └── e2e/
│       ├── helpers.mjs        # 本地静态服务器、Chrome 启动、生成端分片/二维码工具
│       ├── frame-fixtures.mjs # 按 docs/protocol.md 构造 JSON 协议帧测试数据
│       ├── run.mjs            # 图片入口 / 协议帧 / 隔离 / 下载
│       ├── camera.mjs         # 模拟摄像头流全链路
│       ├── real-generator.mjs # 原 Web 生成端真实数据兼容
│       ├── offline.mjs        # PWA 断网验证
│       ├── single-html.mjs    # 单文件 file:// 验证
│       ├── permission.mjs     # 权限异常
│       ├── bench-decode.mjs   # 高密度识别基准
│       └── perf.mjs           # 连续扫码性能
└── dist/                      # 构建产物（标准 PWA 版 + single.html）
```

---

## 十、隐私与安全

- 二维码内容只在浏览器内存中处理：不写日志、不上报、不写入 localStorage/IndexedDB；
- 设置项（分辨率偏好、开关）保存在本机 `localStorage`；
- 联网时浏览器可请求同源静态资源并检查应用更新。扫码、合并与导出无需网络。
- 摄像头视频流只在本机 `<video>` 与 canvas 中用于解码，不上传、不录制；
- 与原 Android 端一样，扫描内容可能是密码/Token，请按敏感数据处理。

## 许可证

MIT，与仓库其余部分一致。
