# API Debug Toolkit — API 接口联调工具集

> 前后端联调场景的本地工单台账：登记接口报错、登记缺失接口、由后端代发请求做「测试运行」，
> 并提供前端代理管理、代码块管理、人员与 IP 管理、站内留言等辅助能力。
>
> 本项目原名为 **DevTool**，源码来自上游开源仓库
> [su-zihan12138/devtool](https://gitee.com/su-zihan12138/devtool)，现作为
> [learning-lab](../README.md) 的普通子项目（目录 `api-debug-toolkit/`）进行管理。
> 来源与版权信息见 [UPSTREAM.md](UPSTREAM.md)；原项目 README 已原样保留在
> [docs/upstream-README.md](docs/upstream-README.md)。

---

## 快速下载

| 项目 | 内容 |
|---|---|
| 当前版本 | **v1.0.0**（learning-lab 内首次发行版本，不代表上游原始版本号） |
| Release 页面 | https://github.com/13837678992/learning-lab/releases/tag/api-debug-toolkit-v1.0.0 |
| 对应平台 | Windows x86-64（amd64） |
| 文件名 | `devtool-windows-amd64.zip` |
| 文件大小 | 约 10.7 MB（11,173,804 字节） |
| SHA256 | `77f660cff92b516a6b79bbf5908f421b8f99bd2dc2d2fe93c9d05e0bf6fe6723`（同时提供 `SHA256SUMS.txt`） |

下载后解压，双击 `devtool.exe` 即可使用，详见下方「[快速使用](#快速使用)」。

> 目前仅有 Windows amd64 一份打包产物，其他平台（macOS / Linux / Windows arm64）
> 暂无官方构建，需要时可按「[本地开发说明](#本地开发说明)」自行构建。

---

## 项目介绍

**项目定位**：内网 / 小团队场景下的前后端联调辅助工具。单机运行、单人即可启动，数据落在本地
SQLite 文件里，不依赖外部服务，也不需要登录账号。

**解决的问题**：

- 联调期间后端接口报错，靠聊天工具口头同步容易漏、容易被刷屏 —— 需要一个统一的台账。
- 「这个接口后端还没做」这类信息同样需要一个可检索的登记处。
- 前端排障时要反复切到 Postman 复现请求，还会撞上跨域 —— 需要能由后端代发请求。
- 需要临时起一个反向代理把前端请求转发到不同后端环境 —— 需要一个可视化的代理管理界面。

**主要使用场景**：

| 角色 | 典型用法 |
|---|---|
| 前端开发 | 发现接口报错 → 粘贴 F12 的 `Copy as fetch / cURL` → 一键解析自动回填 → 提交登记；修好后点「测试运行」由后端直接复验 |
| 后端开发 | 按人员 / 状态筛选待处理记录，标记「已修复 → 已验证」；在记录下用留言沟通 |
| 测试 / 协调人 | 查看代理统计与访问日志，确认哪些接口被真实调用过 |

---

## 快速使用

> 以下操作说明依据源码与原始文档整理，本次迁入时**未实际运行程序**。

### 1. 下载与解压

1. 从 [Release 页面](https://github.com/13837678992/learning-lab/releases/tag/api-debug-toolkit-v1.0.0) 下载 `devtool-windows-amd64.zip`。
2. 解压到任意目录（路径建议不含中文与空格）。

### 2. 启动

双击 `devtool.exe`。首次运行会在 exe 同级目录自动创建 `data/` 目录并生成 SQLite 数据库。

### 3. 默认访问地址

```
http://localhost:8888
```

后端默认监听 `:8888`。启动日志中会同时打印本机访问地址与内网访问地址
（例如 `http://<本机内网IP>:8888`），同网段同事可直接用后者访问。

### 4. 程序退出

- 通过**系统托盘图标**右键菜单退出（Windows 下程序常驻托盘，双击托盘图标可打开页面）；
- 或在控制台窗口按 `Ctrl+C`（后端实现了优雅退出）。

### 5. 配置文件说明

程序**没有独立的配置文件**，全部通过启动参数 / 环境变量控制（优先级：命令行 flag > 环境变量 > 默认值）：

| 参数 | 环境变量 | 默认值 | 说明 |
|---|---|---|---|
| `-addr` | `PORT` | `:8888` | HTTP 监听地址；设 `PORT=9000` 则监听 `:9000` |
| `-web` | `WEB_DIR` | `web/dist` | 前端静态文件目录；显式指定时走磁盘模式 |
| `-db` | `DB_PATH` | `data/devtool.db` | SQLite 数据库文件路径 |

### 6. 数据目录

```
<解压目录>/
├── devtool.exe
├── data/                     ← 首次运行自动创建
│   └── devtool.db            ← SQLite：登记记录、人员、设置、留言、代理配置
├── web/dist/                 ← 前端静态文件（分发包内自带）
├── devtool.log               ← 运行日志（写在 exe 同级）
└── nginx-1.31.2/             ← 内置 nginx，供「前端代理」功能使用
```

> **升级版本时只覆盖 `devtool.exe`，切勿删除或覆盖 `data/` 目录**，否则会丢失全部登记数据。

### 7. 日志目录

运行日志写在 exe 同级的 `devtool.log`（后端启动日志、访问日志、托盘事件）。
「前端代理」功能另有一组 nginx access log，位于 `nginx-1.31.2/logs/`，可在页面内按服务查看。

---

## 功能介绍

> 以下功能依据前后端源码静态阅读整理，本次迁入未做功能验证。

### 前端导航（三个主页面）

| 页面 | 说明 |
|---|---|
| **联调登记** | 主页面。分「接口报错」「接口未做」两个 Tab，支持搜索、状态过滤、按人员过滤 |
| **前端代理** | 管理基于内置 nginx 的反向代理：服务增删改、启动 / 重载 / 配置校验、端口占用检查、流量统计、按服务查看访问日志 |
| **代码块** | 常用代码 / JSON 片段收藏，支持新增、编辑、删除、搜索、一键复制；数据存于浏览器 localStorage |

### 联调登记

- **接口报错登记**：字段包含人员（可选）、请求方法、地址、Query / Header / Body 参数
  （Postman 式键值编辑，Body 支持 raw 与表单两种模式）、返回值、备注。
- **一键解析粘贴内容**：把浏览器 F12「网络」面板的 *Copy as fetch* / *Copy as cURL*，
  或一段裸 URL 粘贴进表单，后端 `parser` 会解析出方法、URL、参数并自动回填。
- **请求快照查看**：记录详情页用 CodeMirror 展示请求 JSON，支持折叠、复制。
- **状态流转**：待处理 → 已修复 → 已验证，卡片上可直接切换；支持删除。
- **测试运行**：由**后端**代发请求（浏览器不参与，因此不存在跨域），返回状态码、耗时、
  响应体与响应头，结果可在弹窗中对比查看。IP 规则：取登记 URL 的 path + query，host 以
  人员 IP（勾选「携带人员IP」时）或「前端IP」（设置项）替换，即 `http://{IP}{path}?{query}`。
- **接口未做登记**：只登记缺失的接口名与人员，用于追踪「后端还没提供」的接口。
- **留言**：每条记录下可发文字留言与图片（图片留言 15 天后自动清理），通过 WebSocket
  实时推送给同页面的其他使用者，并带未读角标与标题闪烁提醒。
- **Token 刷新**：对携带 `Authorization` 的登记项可刷新 / 替换 token 后重跑。
- **导出**：记录支持按格式导出（见 `frontend/src/lib/exporters.ts`）。

### 人员与设置

- **人员管理**：名称 + IP（可带端口），用于筛选、登记归属与测试运行的目标 IP。
- **前端 IP 设置**：测试运行时未勾选「携带人员IP」时的默认目标 IP。
- **身份提示**：后端 `GET /api/whoami` 依据请求来源 IP 判断当前使用者对应哪位登记人员。

### 其他

- **本地数据存储**：SQLite 单文件（`modernc.org/sqlite`，纯 Go 实现，无需 cgo）。
- **Windows 托盘常驻**：Windows 构建常驻系统托盘，双击图标打开页面、右键菜单退出。

---

## 技术栈

| 层次 | 选型 | 版本（以配置文件为准） |
|---|---|---|
| 前端框架 | React + TypeScript | React `^19.0.0` / TypeScript `^5.7.2` |
| 前端构建 | Vite | `^6.0.5` |
| UI 组件库 | Ant Design（含 `@ant-design/icons`） | antd `^6.4.3` |
| 代码编辑器 | CodeMirror（`@uiw/react-codemirror`） | `^4.25.10` |
| 图表 | ECharts | `^6.1.0` |
| 动效 | framer-motion | `^12.40.0` |
| 前端测试 | Vitest + Testing Library | vitest `^4.1.8` |
| 后端 | Go 标准库 `net/http`（无 Web 框架） | `go 1.25.0`（需 1.22+ 的 ServeMux 路由语法） |
| 数据库 | SQLite（`modernc.org/sqlite`，纯 Go） | `v1.52.0` |
| 反向代理 | 内置 nginx for Windows | `nginx-1.31.2` |
| 静态资源服务 | 前端构建产物由 Go 后端统一提供（`go:embed` 或磁盘目录），前后端同源无 CORS | — |
| 部署方式 | Windows 分发包（exe + 自带 nginx）；另提供 `deploy.sh` 用于 Linux 侧源码部署 | — |

---

## 项目目录结构

```
api-debug-toolkit/
├── README.md                     # 本文件
├── CHANGELOG.md                  # 版本记录
├── UPSTREAM.md                   # 上游来源、版权与迁入说明
├── Makefile                      # 一键命令：install / build / run / dev / test / package-windows
├── deploy.sh                     # Linux 源码部署脚本
├── setup-auto-deploy.sh          # 自动部署环境准备脚本
├── docs/
│   ├── build-windows.md          # Windows 分发包的完整设计与验证手册
│   └── upstream-README.md        # 上游原始 README（原样保留）
├── dist/                         # 本地分发产物目录（.gitignore 忽略，产物走 Release 附件）
│   └── devtool-windows-amd64.zip
├── backend/                      # Go 后端
│   ├── main.go                   # 入口：flag/env 解析、启动 HTTP、托盘、优雅退出
│   ├── web_dist_embed.go         # go:embed 前端构建产物
│   ├── go.mod / go.sum
│   ├── data/                     # SQLite 数据目录（运行时生成，.gitkeep 占位）
│   ├── web/dist/                 # 前端构建产物输出目录（构建时生成）
│   └── internal/
│       ├── api/                  # HTTP handler：records / people / settings / parse / run /
│       │                         #   messages / images / proxy / token / ws / handlers
│       ├── server/               # 路由组装、静态资源与 SPA fallback、访问日志中间件
│       ├── store/                # SQLite 数据层与建表迁移
│       ├── parser/               # fetch / cURL / URL 三种来源的解析
│       └── nginxmgr/             # 内置 nginx 的进程管理与配置生成
├── frontend/                     # React + Vite + TS 前端
│   ├── package.json / package-lock.json
│   ├── vite.config.ts            # build.outDir 指向 ../backend/web/dist
│   ├── vitest.config.ts
│   └── src/
│       ├── main.tsx / App.tsx / theme.ts / types.ts
│       ├── api/client.ts         # 接口封装（相对路径 /api，同源）
│       ├── components/           # 记录卡片、表单、参数编辑器、弹窗等
│       ├── pages/                # RecordsPage / ProxyPage / SnippetsPage / PeopleModal / SettingsModal
│       ├── hooks/                # useDebouncedValue、useReconnectingWebSocket、useClipboardSniffer 等
│       ├── lib/                  # 导出、格式化、URL 工具、用户偏好
│       ├── styles/               # 设计系统 token 与动效
│       └── __tests__/            # 前端单元 / 组件测试
└── nginx-1.31.2/                 # 内置 nginx（Windows），「前端代理」功能依赖
                                  # 注：nginx.exe 属二进制，未纳入 Git，仅出现在分发包中
```

---

## 本地开发说明

> 以下命令摘自原项目 `Makefile` 与 `README`，本次迁入时**未执行**。

### 环境要求

| 工具 | 版本 | 说明 |
|---|---|---|
| Go | 1.22+（`go.mod` 写的是 1.25.0） | 后端；使用 1.22 引入的 `METHOD /path/{param}` 路由语法 |
| Node.js | 18+ | 前端构建 |
| npm | 随 Node | 前端依赖管理 |
| make / zip | — | 一键命令与打包 |

### 依赖安装

```bash
make install                        # 等价于 cd frontend && npm install
cd backend && go mod tidy && cd ..  # 拉取 SQLite 驱动
```

### 前端开发 / 后端启动

项目约定**不单独起前端开发服务器对外使用**：改完前端后构建，由 Go 后端统一提供页面。

```bash
make dev        # = make build + make run：构建前端并启动后端
make build      # 只构建前端 → backend/web/dist
make run        # 只启动后端 → http://localhost:8888
```

如需 Vite 热更新调试（可选）：

```bash
cd frontend && npm run dev      # :5173，/api 已代理到 :8888
```

### 构建与打包

```bash
make build              # 前端构建（tsc -b && vite build）
make build-windows      # 交叉编译 Windows exe（GOOS=windows GOARCH=amd64 CGO_ENABLED=0）
make package-windows    # 产出 dist/devtool-windows-amd64.zip
make test               # 前端测试（vitest run）
make clean              # 清理前端构建产物与本地二进制
```

### 配置说明

见上文「[配置文件说明](#5-配置文件说明)」，通过 `-addr` / `-web` / `-db` 或
`PORT` / `WEB_DIR` / `DB_PATH` 调整。

---

## 构建产物说明

`dist/` 是**本地分发产物目录**，被 `.gitignore` 忽略；产物通过 GitHub Release 附件分发，
不进入 Git 历史。

| 文件 | 大小 | 平台 | 用途 |
|---|---|---|---|
| `devtool-windows-amd64.zip` | 11,173,804 字节（约 10.7 MB） | Windows x86-64 | Windows 一键分发包（Release 附件，去敏版） |

产物内部结构（解压后）：

```
devtool-windows-amd64/
├── devtool.exe                # 主程序（PE32+ GUI x86-64），前端已 go:embed 进二进制
├── web/dist/                  # 前端静态文件
└── nginx-1.31.2/              # 内置 nginx
```

对应打包命令（原项目提供）：

```bash
make package-windows    # build → build-windows → zip 到 dist/
```

> **发布安全说明**：用户此前提供的原始 zip 中还包含 `data/devtool.db`（真实联调登记数据，
> 含内网 IP 与 Authorization Token）、`devtool.log`、nginx 访问日志，以及带真实内网代理地址的
> `nginx-1.31.2/conf/devtool-nginx.conf`。这些属于真实业务数据与环境信息，**不适合公开分发**。
>
> 因此 Release 附件为**去敏版本**，只做了两类改动：
> 1. 从 zip 中删除 `data/` 与全部日志（`devtool.log`、`nginx-1.31.2/logs/*`）；
> 2. 把 `devtool-nginx.conf` 替换为**全部指向 `127.0.0.1` 的安全默认配置**（该文件本来也是程序
>    自动生成的运行时文件，在页面里保存一次代理配置即会重新生成为你的实际设置）。
>
> `devtool.exe`、`web/dist/` 与 nginx 其余文件均原样保留。原始 zip 保留在本地 `dist/` 中
> **未被修改**，详见 [CHANGELOG.md](CHANGELOG.md)。

---

## 上游来源及版权说明

- 原项目名称：**DevTool**（开发环境工具）
- 原作者：`jxgm` <w17681264762@163.com>（Gitee 账号 `su-zihan12138`）
- 原始仓库：https://gitee.com/su-zihan12138/devtool
- 许可证状态：**上游仓库未提供 LICENSE 文件**，README 中也未声明开源许可证。
  因此本项目**不擅自添加 MIT / Apache-2.0 等许可证**，版权仍归原作者所有。
  详见 [UPSTREAM.md](UPSTREAM.md)。
- 当前关系：api-debug-toolkit 是 learning-lab 的子项目目录，源码来自上述上游仓库，
  仅做了分发形态与文档层面的整理，业务代码未做修改。
- 本次修改范围：项目迁入 learning-lab、新增 `README.md` / `CHANGELOG.md` / `UPSTREAM.md`、
  根目录 README 增加项目索引、按本次发布准备去敏分发包。
- 内置的 `nginx-1.31.2/` 属于第三方组件，遵循其自带许可（见 `nginx-1.31.2/docs/LICENSE`）。

> 本项目**不是** learning-lab 原创作品，请勿将其整体标注为 learning-lab 自研。

---

## 版本记录

- 变更历史：[CHANGELOG.md](CHANGELOG.md)
- 当前版本下载：[API Debug Toolkit v1.0.0](https://github.com/13837678992/learning-lab/releases/tag/api-debug-toolkit-v1.0.0)
