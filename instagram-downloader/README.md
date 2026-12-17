# Instagram Downloader

轻量、免费、完全本地运行的 macOS Instagram 图片下载工具。使用 Swift + SwiftUI 构建原生界面，下载引擎为 [gallery-dl](https://github.com/mikf/gallery-dl)。

- 默认只下载图片，忽略视频、视频封面、音频和 Reels；可在设置中开启视频。
- 支持单图、多图（按原顺序完整下载）、批量帖子链接和用户主页（需确认范围与最大帖子数）。
- 使用 gallery-dl 官方浏览器 Cookie 机制（Chrome / Safari / Firefox / Edge），不要求输入 Instagram 密码。
- 串行队列、取消、自动/手动重试、429 与登录失效暂停、下载历史和失败记录。
- 使用 gallery-dl download archive 去重；已存在文件默认跳过，不覆盖。
- **统一目录保存**（可选）：所有图片/视频直接保存到下载根目录，文件名 `用户名_帖子ID_序号.扩展名`。
- **剪贴板自动下载**（可选）：复制 Instagram 帖子链接后自动加入队列并下载，无需手动粘贴。
- 保留下载引擎返回的原始图片格式和质量，不二次压缩、不加水印、不强制转换格式。

> 仅用于下载你拥有或已获授权访问的内容，请遵守 Instagram 服务条款和当地法律。本项目不解析 Instagram 私有接口，不绕过平台限制，也不属于 Instagram 官方产品。

---

## 1. 系统要求

| 项目 | 要求 |
| --- | --- |
| 设备 | Apple Silicon Mac（arm64） |
| 系统 | macOS 15 及以上 |
| 下载引擎 | gallery-dl（Homebrew 安装） |
| 构建环境（仅从源码构建时需要） | Xcode Command Line Tools（Swift 6.1 测试通过） |
| 可选 | Homebrew、yt-dlp（视频下载时使用） |

应用不会使用 Electron、Node.js、Docker 或额外的 Web 服务，也不会修改 Node、Volta、Python 的全局开发环境。

---

## 2. 安装与运行

### 2.1 使用打包好的应用（推荐）

最终产物位于 `dist/`：

```
dist/Instagram Downloader.app
dist/InstagramDownloader-1.1.0.dmg
```

安装步骤：

1. 打开 `dist/InstagramDownloader-1.1.0.dmg`。
2. 将 **Instagram Downloader.app** 拖入 `Applications`。
3. 从“应用程序”启动。首次运行会检测 gallery-dl；如果缺失且已安装 Homebrew，会提示/执行 `brew install gallery-dl`。

应用使用 ad-hoc 签名（没有 Apple Developer 证书）。如果从网络下载后被 Gatekeeper 阻止，可在 Finder 中右键应用 → **打开**，或在“系统设置 → 隐私与安全性”中允许打开。也可以对拷贝后的应用执行：

```bash
xattr -dr com.apple.quarantine "/Applications/Instagram Downloader.app"
```

### 2.2 从源码构建

需要 Xcode Command Line Tools：

```bash
xcode-select --install
```

在项目根目录执行：

```bash
./scripts/build_app.sh
```

脚本会：

1. 检查 Swift / Command Line Tools；
2. 以 release 模式编译；
3. 生成应用图标；
4. 组装并 ad-hoc 签名 `.app`；
5. 生成 DMG。

产物输出到 `dist/`。

开发运行与测试：

```bash
swift run InstagramDownloader          # 开发模式运行
swift run -c release InstagramDownloaderSelfTest   # 自测（含模拟下载进程）
```

> 当前机器只有 Command Line Tools，没有完整的 Xcode，因此项目使用 Swift Package Manager + 手动 `.app` 打包，而不是 `.xcodeproj`。自测使用项目内置的轻量测试框架（不是 XCTest，避免依赖完整 Xcode）。

### 2.3 安装 gallery-dl

应用会自动查找以下位置，兼容 GUI 应用无法继承终端 `PATH` 的情况：

```
/opt/homebrew/bin/gallery-dl
/opt/homebrew/opt/gallery-dl/bin/gallery-dl
/usr/local/bin/gallery-dl
~/.local/bin/gallery-dl
/opt/homebrew/Cellar/gallery-dl/*/bin/gallery-dl
```

推荐安装方式：

```bash
brew install gallery-dl
gallery-dl --version
```

视频下载可选安装：

```bash
brew install yt-dlp
```

如果缺少 Homebrew，应用只显示安装提示，不会静默执行来源不明的远程安装脚本。请访问 <https://brew.sh> 按官方步骤安装。

---

## 3. 使用说明

### 3.1 下载单个或多个帖子

1. 在“帖子链接”标签下粘贴 Instagram 链接。
2. 每行一个链接，支持帖子、多图帖子、分享链接、Reel/TV 链接（Reel/TV 属于视频，仅在开启视频下载后允许）。
3. 点击 **开始下载**，或使用应用内快捷键 **⌘⇧D**。
4. 链接会逐条加入串行队列。

仅接受 Instagram 官方 HTTPS 域名（`instagram.com`、`www.instagram.com`、`m.instagram.com`）和合法路径。非法链接会显示中文原因并阻止开始，避免把任意输入传给下载引擎。

### 3.2 下载用户主页

1. 切换到“用户主页”。
2. 输入 `@username`、`username` 或主页链接。
3. 设置“最多下载 N 条帖子”（1–500）。
4. 点击开始，应用弹出确认面板，显示范围、最大帖子数、是否含视频以及保存位置；确认后才入队。

范围说明：

- 默认“仅图片”：访问该主页的 `/photos/` 列表，不下载 Reels / 视频。
- 开启“同时下载视频”：访问 `/posts/` 列表，可能包含视频。
- 不下载快拍、Highlights、私密内容或无权访问的内容。
- 下载数量通过 gallery-dl 的 `extractor.instagram.max-posts` 限制。

### 3.3 登录与 Cookie

- 默认读取 **Chrome** 的 Instagram 域 Cookie，可切换 Safari、Firefox、Edge。
- Chrome/Edge/Firefox 可选择浏览器配置文件；Safari 使用默认配置。
- 只会向 gallery-dl 传入 `--cookies-from-browser chrome/instagram.com[:profile]` 形式的参数，读取范围限制在 `instagram.com` 域名。
- 应用不会要求输入 Instagram 密码，不保存、不上传、不打印 Cookie / Token / Session。
- 登录失效时，任务会暂停，并提示在对应浏览器重新登录后点“重试”。
- Chrome/Edge 读取 Cookie 时可能触发 macOS 钥匙串授权；Safari 可能需要在“系统设置 → 隐私与安全性 → 完全磁盘访问权限”中授权。应用不会关闭或绕过系统安全机制。

如果提示 Cookie 数据库被占用或损坏，请完全退出对应浏览器后重试。

### 3.4 保存位置与目录结构

默认保存到：

```
~/Downloads/Instagram/
```

目录结构：

```
Instagram/
  用户名/
    帖子ID/
      01.jpg
      02.jpg
      03.webp
```

- 扩展名来自平台返回的文件格式，不做格式转换。
- 多图帖子按原始顺序命名（`01`、`02`……）。
- 非法文件名字符由 gallery-dl 清理；Swift 构造进度目录时也会做额外安全处理。
- 可在主界面或设置中自定义保存目录。
- 下载完成后可在任务行、历史记录或工具栏打开文件所在目录；也可开启“完成后自动打开文件夹”。
- 已存在的文件默认跳过；去重档案保存在保存目录下的隐藏文件 `.instagram-downloader-archive.txt`（由 gallery-dl 管理）。

### 3.5 队列、进度与历史

- 下载严格串行，一次只运行一个 gallery-dl 进程，避免并发触发平台限制。
- 队列支持：取消单个/全部任务、自动重试、手动重试、重试失败、移除、清除已结束。
- 计算进度：从 gallery-dl 的结构化事件读取已完成的图片/视频数量、当前文件名和帖子目录；无法得到稳定总数时使用不确定进度条，并显示已下载数量。
- 网络错误会有限次重试（默认 1 次，可在设置中调整 0–3 次），并配合 gallery-dl 自身的 HTTP 重试和请求间隔。
- 遇到 HTTP 429、账号验证、登录失效或 Cookie 权限问题时，**暂停整个队列**并给出中文提示，不尝试绕过平台限制。处理后点“恢复队列”或“重试”。
- 右侧“下载历史”保存最近记录，失败/暂停/取消记录可直接重新加入队列；清空历史不会删除已下载文件。

### 3.6 统一目录保存

设置页、主界面“下载选项”或菜单栏中的 **统一目录保存** 开关（默认关闭，三个入口共享同一份设置并实时同步）：

| 状态 | 保存位置 | 示例 |
| --- | --- | --- |
| 关闭（默认） | `Instagram/用户名/帖子ID/01.jpg` | `Instagram/user1/post1/01.jpg` |
| 开启 | 下载根目录，文件名为 `用户名_帖子ID_序号.扩展名` | `Instagram/user1_post1_01.jpg` |

说明：

- 开启后通过 gallery-dl 的 `-D` / `--directory` 参数直接把文件写入下载根目录，不再创建用户名或帖子子目录。
- 文件名包含用户名、帖子唯一 ID 和序号，不同用户/不同帖子的同名序号不会互相覆盖；扩展名保留平台返回的原始格式，不压缩、不转换。
- 统一模式使用独立的 download archive（`<保存目录>/.instagram-downloader-archive-unified.txt`），原有嵌套目录的 archive（`.instagram-downloader-archive.txt`）保持不变，切换开关不会迁移或删除已下载文件。
- 已存在文件默认跳过，不覆盖用户文件。
- 如果删除了已下载的文件，可在任务行或历史记录中点击 **重新下载**（或右键“重新下载（恢复已删除文件）”）。重新下载会跳过 archive 以便恢复缺失文件，但已存在的文件仍会被跳过，不会覆盖。
- 设置变更即时生效，只影响之后新创建的任务；已经在执行或排队的任务保留创建时的目录模式。

### 3.7 剪贴板自动下载

设置页、主界面“下载选项”或菜单栏中的 **监听剪贴板并自动下载** 开关（默认关闭）。开启后：

1. 应用在运行期间每 500ms 通过 `NSPasteboard.general.changeCount` 检测剪贴板变化；只有变化后才读取文本。
2. 仅识别 Instagram **帖子/Reel/Reels/TV** 链接：`https://www.instagram.com/p/<ID>/`、`/reel/<ID>/`、`/reels/<ID>/`、`/tv/<ID>/`，支持不带 `www` 的域名、分享参数、嵌入普通文本、单次多个链接、换行/空格以及官方 `/share/...` 链接（通过域名与路径校验后）。
3. 链接会被标准化（移除 `?igsh=` 等分享参数），并与现有队列、下载历史去重：
   - 排队中、下载中、已暂停、已完成的同一帖子不会重复创建任务；
   - 失败或取消的任务，重新复制链接可再次下载；
   - 手动重试、手动重新下载不受自动去重限制。
4. 自动任务复用现有下载设置与串行队列（保存目录、统一目录保存、视频开关、浏览器/配置文件、重试、去重），不会创建独立的下载进程。
5. 自动任务继承当前视频开关：默认仅图片模式下复制 Reel/TV 链接也会入队，但可能没有可下载图片并提示无媒体内容；需要下载 Reel 视频时请先在设置中开启“同时下载视频”。
6. 以下内容不会触发自动下载：非 Instagram 链接、伪造 Instagram 域名、普通文本/图片/非文本剪贴板、登录/注册/设置/探索等非媒体页面、**用户主页链接**（主页下载仍需手动输入并在确认面板中确认范围与数量）。
7. 开启监听时只记录当前剪贴板状态，不会下载剪贴板中历史遗留的链接；关闭开关后立即停止监听并释放任务；应用启动时若开关为开启则自动恢复监听。
8. 主窗口关闭、最小化或隐藏但应用进程仍在运行时，监听继续生效；完全退出应用后停止。
9. 剪贴板内容仅在本地内存中处理，不保存历史，不记录与任务无关的内容，不上传至任何第三方。

### 3.8 通知

剪贴板自动下载会通过 macOS 通知中心反馈状态（首次开启监听时会请求通知权限）：

- 检测到 Instagram 链接并加入下载队列；
- 下载完成，显示图片/视频数量；
- 下载失败，显示具体中文失败原因。

重复链接、非 Instagram 内容和普通文本不会弹出通知。手动下载不发送系统通知（保留原有界面内 toast 与队列/历史显示）。

### 3.9 菜单栏与快捷键

- 菜单栏图标提供：打开主窗口、粘贴剪贴板并开始、取消当前任务、恢复队列、剪贴板监听状态、**剪贴板自动下载**开关、**统一目录保存**开关、打开下载目录、在浏览器登录、检查 gallery-dl 更新、退出。
- **⌘⇧D** 为应用内快捷键（需要应用在前台，且开始按钮可用）。没有引入全局热键依赖。
- 设置页、主界面与菜单栏的开关绑定同一份 `AppSettings`，状态实时同步。
- 关闭主窗口后应用仍可通过菜单栏使用；选择“退出”彻底结束应用。

### 3.10 检查更新与更新 gallery-dl

- 工具栏扳手按钮或应用菜单中的“依赖与更新…”打开依赖面板。
- 可查看 gallery-dl、Homebrew、yt-dlp 版本和路径。
- **检查 gallery-dl 更新**：运行 `gallery-dl --update-check`。
- **更新 gallery-dl**：运行 `brew upgrade gallery-dl`，过程与结果日志会脱敏显示。
- 应用本身是本地构建，没有远程自动更新源；更新应用请重新构建或替换 `.app`。

---

## 4. 隐私与日志

- 应用不会上传任何数据，不包含统计/遥测。
- 剪贴板内容只在本地内存中处理；不保存剪贴板历史，不记录与下载任务无关的剪贴板内容；仅通过严格校验的 Instagram 媒体链接才会传给下载引擎。
- Cookie、Token、Session、带签名的 CDN 链接不会写入日志或历史。
- 日志写入前会统一脱敏：隐藏所有 `http/https` URL，遮蔽 `sessionid`、`csrftoken`、`token` 等键值，移除 ANSI 控制字符。
- 本地日志目录：`~/Library/Application Support/Instagram Downloader/Logs/`
- 下载历史：`~/Library/Application Support/Instagram Downloader/history.json`
- 进度文件：`~/Library/Application Support/Instagram Downloader/Progress/`（临时结构化进度，可安全删除）
- 浏览器 Cookie 由 gallery-dl 在本地直接读取；应用不接触密码，也不会把认证信息作为命令行参数传递。

应用只使用 gallery-dl 官方参数：

```
--cookies-from-browser
--download-archive
--destination
--option
--filename
--Print-to-file
```

所有子进程均通过 Swift `Process` 以**参数数组**启动，不拼接 Shell 命令，不经过 `sh -c`。

---

## 5. 故障排查

| 现象 | 处理 |
| --- | --- |
| 提示“缺少 gallery-dl” | 运行 `brew install gallery-dl`，或在依赖面板点击安装；确认 `/opt/homebrew/bin/gallery-dl` 存在 |
| 提示缺少 Homebrew | 打开 <https://brew.sh> 按官方步骤安装，再重试 |
| `Unable to find ... cookies` / Cookie 权限不足 | 完全退出浏览器后重试；在“系统设置 → 隐私与安全性”中授权；Safari 可能需要“完全磁盘访问权限” |
| `database disk image is malformed` | 浏览器正在写入 Cookie 数据库；完全退出浏览器后重试 |
| 登录失效 / `401 Unauthorized` | 在对应浏览器重新登录 Instagram，确认配置文件选择正确，再点“重试” |
| `checkpoint_required` / 账号验证 | 在浏览器中按 Instagram 提示完成验证后重新登录 |
| HTTP 429 / 请求过于频繁 | 队列会自动暂停；等待一段时间后再恢复，不要频繁重试 |
| 无法写入保存目录 | 在“系统设置 → 隐私与安全性”中允许应用访问“下载/桌面/文稿”，或更换保存目录 |
| 视频下载失败 / `Cannot import yt-dlp` | 视频通常仍有直链回退；可安装 `brew install yt-dlp`，或暂时关闭视频下载 |
| 帖子没有可下载内容 | 可能只有视频；开启视频下载，或确认你有权访问该内容 |
| 应用被 Gatekeeper 阻止 | 右键 → 打开；或执行 `xattr -dr com.apple.quarantine`（见 2.1） |
| 找不到菜单栏图标 | macOS 菜单栏空间不足时图标可能被隐藏；仍可从 Dock/应用程序打开主窗口 |
| 需要查看原因 | 打开“依赖与更新 → 打开日志目录”，或查看失败任务的中文提示；历史记录保留失败原因 |
| 剪贴板自动下载没有反应 | 确认菜单栏/设置页开关为“剪贴板监听中”；仅帖子/Reel 链接会触发，主页链接需手动下载；重复链接或已下载内容会被去重忽略 |
| 复制 Reel 链接没有下载到文件 | Reel 属于纯视频内容，默认仅图片模式不会下载；在设置中开启“同时下载视频”后重试 |
| 收不到系统通知 | 首次开启监听时 macOS 会请求通知权限；可在“系统设置 → 通知 → Instagram Downloader”中允许通知 |
| 统一目录模式下找不到分类文件夹 | 这是预期行为：开启后文件直接保存在下载根目录，文件名为 `用户名_帖子ID_序号.扩展名` |
| 删除文件后想恢复 | 在任务行或历史记录中点击“重新下载”（或右键“重新下载（恢复已删除文件）”）；已存在文件不会被覆盖 |

---

## 6. 更新与卸载

### 更新

```bash
# 更新下载引擎
brew upgrade gallery-dl

# 更新应用（源码方式）
git pull
./scripts/build_app.sh
# 然后用 dist 中的新 .app 替换旧的
```

### 卸载

1. 退出 Instagram Downloader（菜单栏 → 退出）。
2. 将应用从“应用程序”移到废纸篓。
3. 可选：删除下载内容与本地数据：

```bash
# 下载文件（确认不再需要后）
rm -rf ~/Downloads/Instagram

# 历史、日志、临时进度与偏好设置
rm -rf "$HOME/Library/Application Support/Instagram Downloader"
defaults delete com.weicheng.instagram-downloader
```

gallery-dl / Homebrew / yt-dlp 若不再需要，可自行用 Homebrew 卸载；应用不会自动卸载全局依赖。

---

## 7. 开发与测试

### 项目结构

```
Package.swift
Sources/
  InstagramDownloaderCore/     # 可测试核心：链接解析、剪贴板监听/去重、命令构建、进程、队列、历史
  InstagramDownloader/         # SwiftUI 应用、设置、菜单栏、依赖面板
  InstagramDownloaderSelfTest/ # 轻量自测与模拟下载进程
packaging/                     # Info.plist、图标
scripts/build_app.sh           # 构建 .app 与 DMG
scripts/generate_icon.swift    # 程序化生成应用图标
dist/                          # 最终产物
```

### 自测覆盖

`swift run -c release InstagramDownloaderSelfTest` 当前覆盖 21 组测试：

- Instagram HTTPS 链接严格校验、查询参数清理、Reel/分享链接、批量行号；
- gallery-dl 参数数组、Cookie 域名/配置文件、目录格式、文件名、archive、视频开关；
- 日志脱敏（URL、Cookie、Token）；
- 429 / 登录 / 验证 / Cookie / 网络 / 404 / 无媒体中文分类；
- 结构化进度解析、图片/视频计数、目录安全；
- 历史持久化；
- gallery-dl 实际安装版本与命令行参数可用性；
- 串行队列、取消后继续、429 暂停与恢复、自动/手动重试；
- 统一目录：`-D` 命令构建、独立 archive、`重新下载` 跳过 archive、进度解析不生成子目录；
- 设置兼容：旧版配置/历史缺少新字段时默认关闭并可正常读写；
- 剪贴板链接识别：多链接、嵌入文本、无 www、Reel/Reels/TV、分享参数、非法域名、主页/登录/设置页过滤；
- 剪贴板监听：changeCount 变化才读取、启动不处理历史内容、关闭后立即停止；
- 剪贴板自动下载：入队、完成/排队/下载中去重、失败后重新复制可下载、Reel 继承视频设置、手动与自动任务共享串行队列；
- 自动下载通知：仅剪贴板来源、完成数量与失败原因文案；
- 使用真实 `Process` 的模拟下载进程：多图、重复跳过、429、取消、普通失败、统一目录根目录写入、跨用户/帖子同名不覆盖、删除后重新下载恢复且不覆盖已有文件。

### 真实下载验证

真实下载只使用你有权访问的帖子链接。开发过程中已验证：

- 单图帖子正确保存为 `用户名/帖子ID/01.jpg`；
- 多图 + 视频帖子在开启视频时下载 `01.jpg`–`04.jpg` + `05.mp4`，顺序和扩展名正确；
- 仅图片模式下视频被正确排除；
- 重复运行时 gallery-dl archive 跳过已下载媒体；
- 图片保持原始分辨率（例如 2719×3625、3071×4096），未二次压缩或转换；
- 统一目录模式下真实下载输出 `kikka_cos_4044638849799684339_01.jpg` 到根目录，无子目录；重复运行 archive 跳过；删除后重新下载可恢复。

不要用本工具批量抓取无关用户的主页；主页下载必须在界面中确认范围和数量。

---

## 8. 已知限制

- Instagram 经常调整接口/风控；必要时请更新 gallery-dl。
- 高清图片依赖有效的浏览器登录 Cookie；无 Cookie 时可能只能拿到较低分辨率。
- 视频的高画质 DASH 需要 gallery-dl 能导入 yt-dlp；Homebrew 的独立 yt-dlp 可执行文件可能导致 gallery-dl 回退到直链 MP4，此时视频画质由平台直链决定。
- 应用内快捷键（⌘⇧D）需要窗口/应用处于前台；未引入全局热键依赖。
- 应用使用 ad-hoc 签名，不适合直接分发给未做公证的最终用户；如需正式分发，请使用自己的 Apple Developer 证书签名并公证。
- 本项目不提供任何规避登录、验证码、限流或版权限制的功能。

---

## 9. 第三方

- [gallery-dl](https://github.com/mikf/gallery-dl) — GPL-2.0，下载引擎。
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) — 可选的视频下载辅助工具。
- 本项目与 Instagram、Meta 无任何隶属关系。
