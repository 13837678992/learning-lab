# DevTool

开发环境使用的工具。**后端 Go + 前端 React/Vite**,前端构建产物交由后端统一提供,
浏览器只访问后端一个端口 —— 前后端同源,**没有跨域问题**。

---

## 架构总览

```
浏览器 ──HTTP──► Go 后端 (:8888)
                  ├─ /api/...   → 后端接口 (JSON)
                  └─ /...       → 前端页面

前端源码 (frontend/) ──npm run build──► backend/web/dist/  ──┐
                                                              ├─ 后端
默认 go:embed 嵌进二进制(单文件分发) ◄────────────────────┘  │
或 -web 走磁盘(开发模式)                                       │
```

- **同源**:页面和 `/api` 同协议同域同端口,浏览器不触发跨域,无需配置 CORS。
- **前端两种来源**:`go:embed`(默认,单文件分发)/ 磁盘 `-web`(开发模式,改前端免重编 Go)。详见「[打包 Windows 分发包](#打包-windows-分发包)」。
- **无第三方依赖**:后端仅用 Go 标准库;前端为标准 Vite + React + TypeScript。

---

## 目录结构

```
devtool/
├── Makefile                  # 一键命令(install / build / run / dev)
├── README.md                 # 本文件
├── backend/                  # ── Go 后端 ──
│   ├── go.mod
│   ├── main.go               # 入口:启动 HTTP、优雅退出、读取配置
│   ├── web_dist_embed.go     # go:embed all:web/dist(单文件分发)
│   ├── internal/
│   │   ├── server/
│   │   │   ├── server.go     # 路由组装:/api 接口 + 前端静态资源
│   │   │   ├── middleware.go # 通用中间件(访问日志,可扩展鉴权/CORS)
│   │   │   └── static.go     # 前端静态资源服务 + SPA fallback
│   │   ├── api/              # 接口 handler(按领域分文件)
│   │   │   ├── handlers.go   # Handler 定义 + 健康检查 + 公共工具
│   │   │   ├── people.go     # 人员管理
│   │   │   ├── settings.go   # 全局设置(前端IP)
│   │   │   ├── records.go    # 登记记录增删改查
│   │   │   ├── parse.go      # 粘贴字符串解析
│   │   │   └── run.go        # 后端代发请求做「测试运行」
│   │   ├── store/            # SQLite 数据层
│   │   │   ├── store.go      # 打开连接 + 建表 + 数据模型
│   │   │   ├── people.go / records.go / settings.go  # 各表 CRUD
│   │   └── parser/
│   │       └── parser.go     # 解析 fetch / curl / url 三种来源
│   ├── data/                 # SQLite 数据库目录(运行时自动建,被 .gitignore)
│   └── web/dist/             # ★ 前端构建产物输出目录(被 .gitignore 忽略)
└── frontend/                 # ── React + Vite + TS 前端 ──
    ├── package.json
    ├── vite.config.ts        # 关键:build.outDir 指向 ../backend/web/dist
    ├── index.html
    └── src/
        ├── main.tsx          # 入口
        ├── App.tsx / App.css # 主页面(联调登记)+ 全部样式
        ├── types.ts          # 共享类型(与后端 JSON 字段一致)
        ├── api/client.ts     # 统一接口请求封装(走相对路径 /api)
        ├── components/       # Modal / Tabs / KeyValueEditor / RecordCard /
        │                     #   ErrorRecordForm / MissingRecordForm /
        │                     #   PeopleManager / SettingsPanel
        └── styles/index.css  # 设计系统 token(颜色/字体/间距/圆角)
```

---

## 功能:前后端联调登记

联调时后端接口常报错或漏接口,这里集中登记、跟踪修复进度,并能让**后端代发请求做测试运行**。

- **接口报错**(Tab 一):登记出问题的接口。字段:人员(可选)、地址、Query / Body / Header
  参数(Postman 式键值,Body 支持原始/表单双模式)、返回值、备注。支持把 F12「Copy as
  fetch / cURL」或 URL **粘贴后一键解析自动回填**。卡片上可标记「已修复 → 已验证」、删除、
  以及「测试运行」(由后端代发,无跨域)。
- **接口未做**(Tab 二):只登记缺失的接口名。
- **人员管理**:名称 + IP(可带端口)。
- **前端IP设置**:测试运行不携带人员 IP 时的默认目标 IP。

**测试运行的 IP 规则**:取登记 URL 的 path+query,host 用 IP 替换 → `http://{IP}{path}?{query}`。
勾选「携带人员IP」用该人员 IP,否则用「前端IP」。

---

## 环境要求

| 工具 | 版本 | 说明 |
|------|------|------|
| Go   | **1.22+** | 用到 1.22 的 ServeMux 路由语法。当前机器**尚未安装**,需先 `brew install go`。 |
| Node | 18+(已装 v25) | 前端构建 |
| npm  | 已装 | 前端依赖管理 |

> ⚠️ 当前环境检测到 **Go 未安装**。运行后端前请先 `brew install go`,
> 然后在 `backend/` 跑一次 `go mod tidy` 拉取 SQLite 驱动(`modernc.org/sqlite`,纯 Go 免 cgo)。

---

## 快速开始

```bash
cd devtool

# 1) 首次:安装前端依赖 + 拉取后端依赖
make install                  # cd frontend && npm install
cd backend && go mod tidy && cd ..   # 拉取 SQLite 驱动并生成 go.sum

# 2) 构建前端 + 启动后端(日常改完代码就跑这一条)
make dev                  # = make build + make run

# 3) 打开浏览器
open http://localhost:8888
```

单独使用:

```bash
make build             # 只构建前端 → 产物进 backend/web/dist
make run               # 只启动后端
make test              # 跑前端测试(vitest,8 个用例)
make clean             # 清空前端构建产物
make build-windows     # 跨平台编译 Windows exe(前端已嵌入)
make package-windows   # 打 devtool-windows-amd64.zip(含 exe + nginx)
```

后端可配置项:

```bash
cd backend
PORT=9000 go run .                 # 换端口
go run . -web /path/to/dist        # 强制走磁盘(覆盖 embed,开发时改前端免重编)
go run . -db /path/to/devtool.db   # 换数据库文件位置
```

---

## 打包 Windows 分发包

> 完整设计 + 验证手册见 **[docs/build-windows.md](docs/build-windows.md)**
> (文件清单、关键决策、踩坑、给用户的指南都在那)。
> 本节是用户向的快速摘要。

一条命令出 Windows 分发包:

```bash
make package-windows
# 产出:dist/devtool-windows-amd64.zip (含 devtool.exe + nginx-1.31.2/)
```

底层三步:
1. `make build` → `npm run build` 把前端落到 `backend/web/dist`
2. `GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build` 交叉编译 → `devtool.exe`
   (**前端已 `go:embed` 进二进制**,无需 cgo 工具链)
3. `zip` 压成 `dist/devtool-windows-amd64.zip`(包含 `devtool.exe` 和同级 `nginx-1.31.2/`)

**给用户的步骤**:解压 → 双击 `devtool.exe` → 浏览器自动开 `http://localhost:8888`。
首次运行会在 exe 旁边自动建 `data/devtool.db`;`nginx-1.31.2/` 保持与 exe 同级。

**更新版本 ⚠️ 关键**:只覆盖 `devtool.exe`,**`data/` 绝对不要动**。
新版本覆盖 exe 后,旧数据库完整保留(详见 docs/build-windows.md §6)。

---

## 日常开发流程

按需求约定:**不单独起前端开发服务器**,改完代码直接构建并由后端提供。

1. 改 `frontend/src/...`
2. `make build`(产物输出到 `backend/web/dist`)
3. 刷新浏览器(后端从磁盘读,无需重启)
4. 若同时改了后端代码,重跑 `make run`

> 临时想用 Vite 热更新调试也可以:`cd frontend && npm run dev`(:5173),
> 已在 `vite.config.ts` 配好 `/api` 代理到后端 :8888,同样不跨域。

---

## 如何扩展

### 新增一个后端接口
1. 在 `backend/internal/api/` 对应领域文件里添加方法(仿照 `people.go` 的 handler)。
2. 在 `backend/internal/server/server.go` 的 `registerAPI` 注册一行路由。
3. 若涉及新数据,在 `backend/internal/store/` 加表/CRUD,并在 `store.go` 的 `migrate()` 加建表语句。

### 新增前端接口调用
在 `frontend/src/api/client.ts` 用 `apiGet` / `apiPost` 等封装(仿照 `listRecords`),
类型加到 `src/types.ts`。

### 新增页面 / 组件
放在 `frontend/src/components/`,沿用 `src/styles/index.css` 的设计 token 保持风格统一。

---

## 设计系统

前端基础风格由 UI/UX Pro Max 技能生成(开发者工具风格):

- **配色**:深色 slate 基调(`#0F172A` / `#1E293B`)+ 运行绿强调(`#22C55E`),支持浅色模式。
- **字体**:标题 JetBrains Mono(等宽)+ 正文 IBM Plex Sans。
- **令牌**:全部集中在 `frontend/src/styles/index.css` 的 CSS 变量里,换肤只改这一处。

---

## 前端结构(2026-06 重构后)

```
frontend/src/
├── App.tsx              # 唯一数据源 + 顶栏按钮触发 Modal
├── main.tsx             # 入口(StrictMode + ConfigProvider + AntApp)
├── theme.ts             # 渐变现代风 token;改这里换肤
├── App.css              # Sider 渐变 / Header 彩带 / Toolbar / 卡片 / 按钮渐变
├── styles/
│   ├── index.css        # 全局 + 字体 + motion.css 入口
│   └── motion.css       # 动效集中管理(keyframes)
├── api/client.ts        # 后端接口封装(无 baseURL,同源)
├── types.ts             # 全局类型
├── components/
│   ├── RecordCard.tsx
│   ├── ErrorRecordForm.tsx
│   ├── MissingRecordForm.tsx
│   └── KeyValueEditor.tsx
├── pages/
│   ├── RecordsPage.tsx  # 唯一主页面(Tab + 过滤 + 卡片)
│   ├── PeopleModal.tsx
│   └── SettingsModal.tsx
├── hooks/
│   └── useDebouncedValue.ts
└── __tests__/
    ├── setup.ts
    ├── _fixtures.ts
    ├── useDebouncedValue.test.ts
    ├── RecordsPage.test.tsx
    └── App.test.tsx
```

## 主题换肤

只改 `frontend/src/theme.ts`:

| 想改什么 | 改哪个字段 |
|---|---|
| 主色 | `token.colorPrimary` |
| 渐变按钮颜色 | `GRADIENT_PRIMARY` 顶部的两个色值 |
| 卡片圆角 | `components.Card.borderRadiusLG` |
| Sider 背景 | `GRADIENT_SIDER`(CSS 渐变) |
| 卡片阴影 | `SHADOW_CARD` / `SHADOW_CARD_HOVER` |

> **注意**:渐变色值实际分布在 `App.css` / `motion.css` / `theme.ts` 三处(因为 antd token 不支持渐变值)。`theme.ts` 改色只影响 antd 组件,改 App.css 的 `.sider-gradient` / `.btn-primary-gradient` 等才改实际渐变按钮/Sider 颜色。

## 动效开关

`frontend/styles/motion.css` 集中管理所有 `@keyframes` 与动效类。
全局有 `prefers-reduced-motion: reduce` 兜底(在 `styles/index.css`),尊重系统「减少动效」设置。

## 测试

```bash
make test
```

等价于 `cd frontend && npx vitest run`。8 个用例覆盖:
- `useDebouncedValue` hook
- RecordsPage:Tabs 切换、状态过滤、搜索过滤
- App:顶栏「人员管理」「前端IP设置」按钮打开 Modal

## 验收清单

### 功能

- [ ] 访问只看到一个主页面(无侧栏菜单切换)
- [ ] Tab 切换能正确显示「接口报错」/「接口未做」对应记录
- [ ] 搜索框 + 状态下拉能正确过滤
- [ ] 顶栏「人员管理」按钮弹出 PeopleModal,增/删后正确刷新
- [ ] 顶栏「前端IP设置」按钮弹出 SettingsModal,保存后正确刷新

### 视觉

- [ ] Sider 是深色渐变背景
- [ ] Header 顶部 2px 渐变细条
- [ ] 主按钮是青→紫渐变背景,hover 时方向反转
- [ ] 状态 Tag「已修复」琥珀渐变,「已验证」绿渐变,「待处理」灰
- [ ] 卡片 hover 时向上抬 2px + 青色调阴影

### 动效

- [ ] 卡片首次渲染 stagger 淡入
- [ ] 状态切换后 Tag 脉冲一次
- [ ] `prefers-reduced-motion: reduce` 下所有动效被压到 0.01ms

### 测试

- [ ] `make test` 通过
- [ ] 上面验收清单全部勾选
