# 打包 Windows 分发包

> 把 DevTool 打成一个 **Windows 单 exe 文件** 给最终用户使用,数据库用户数据
> **绝不会在更新版本时被覆盖**。本文件是完整设计 + 实施 + 验证手册。
>
> 摘要见 README 的「[打包 Windows 分发包](../README.md#打包-windows-分发包)」章节。

---

## 1. 目标 & 约束

| 目标 | 怎么达成 |
|---|---|
| 用户拿到**exe + nginx 目录**,解压不需要带 `web/dist/` 文件 | `go:embed` 把前端构建产物嵌进二进制,`nginx-1.31.2/` 与 exe 同级 |
| 跨平台编译(macOS/Linux 出 .exe) | `GOOS=windows GOARCH=amd64 CGO_ENABLED=0` |
| 跨平台不需要装 MinGW / C 工具链 | 项目用 `modernc.org/sqlite` 纯 Go SQLite 驱动,**无 cgo** |
| 用户数据**不被覆盖** | 分发 zip 里**只含** exe,不含 `data/`;`data/devtool.db` 是 exe 旁的相对路径,首次运行自动建 |

---

## 2. 架构:前端两种来源

```
┌────────────────────────────────────────────────────────────┐
│ 浏览器 ──HTTP──► Go 后端 (:8888)                            │
│                  ├─ /api/...   → 后端接口 (JSON)            │
│                  └─ /...       → 前端页面                   │
│                                                            │
│ 前端构建产物 backend/web/dist/                              │
│   ├─ 默认:go:embed 嵌进二进制 (Config.WebFS 优先)            │
│   └─ 显式 -web <dir>: 走磁盘  (Config.WebDir 兜底)           │
└────────────────────────────────────────────────────────────┘
```

| 模式 | 何时用 | 启动命令 |
|---|---|---|
| **embed**(默认) | 单文件分发 / Windows exe 用户 | `devtool.exe`(双击即可) |
| **磁盘** | 开发循环(改前端免重编 Go) | `devtool -web ./web/dist` |

判定逻辑在 `backend/main.go`:`flag.Visit` 检查 `-web` flag 是否被显式设置,
未设置就用 embed,设置了就走磁盘。

---

## 3. 文件清单(本方案涉及的所有文件)

### 新建文件

| 路径 | 作用 |
|---|---|
| `backend/web_dist_embed.go` | `//go:embed all:web/dist var webDistFS embed.FS` |
| `backend/data/.gitkeep` | 让仓库里能看见 `data/` 目录存在(IDE/工具友好) |
| `docs/build-windows.md` | **本文档** |

### 修改文件

| 路径 | 改了什么 |
|---|---|
| `backend/internal/server/server.go` | `Config` 加 `WebFS fs.FS` 字段 |
| `backend/internal/server/static.go` | 优先用 `WebFS`(embed),fallback 走磁盘;SPA fallback 适配 embed(`fs.ReadFile` 预读);顶部注释更新为「已 embed」 |
| `backend/main.go` | `flag.Visit` 检测 `-web` 是否被显式设置;未设置则 `fs.Sub(webDistFS, "web/dist")` 传给 `Config.WebFS` |
| `Makefile` | 新增 `build-windows` / `package-windows` target;`clean` 清理规则扩展 |
| `.gitignore` | 加 `!backend/data/.gitkeep` 例外;`data/` 收紧为 `/data/`(避免误吞 `backend/data/`) |
| `README.md` | 新增「打包 Windows 分发包」章节;架构总览更新;目录结构加上 `web_dist_embed.go` |

---

## 4. 实施步骤(从 0 到打 zip)

### 4.1 前端 embed(代码改动)

1. **新建 `backend/web_dist_embed.go`**:
   ```go
   package main
   import "embed"
   //go:embed all:web/dist
   var webDistFS embed.FS
   ```

2. **`backend/internal/server/server.go` — Config 加字段**:
   ```go
   import "io/fs"
   type Config struct {
       WebDir string         // 兜底,WebFS 为 nil 时用
       WebFS  fs.FS          // ★ 新增,非 nil 时优先于 WebDir
       Store  *store.Store
   }
   ```

3. **`backend/internal/server/static.go` — 优先用 embed FS**:
   - 顶部加 `import "io/fs"`
   - `staticHandler` 开头算 `rootFS`:
     ```go
     rootFS := s.rootFS()  // embed 优先,否则 os.DirFS(WebDir)
     ```
   - embed 模式下预读 `index.html`:
     ```go
     var embeddedIndex []byte
     if s.cfg.WebFS != nil {
         if data, err := fs.ReadFile(rootFS, "index.html"); err == nil {
             embeddedIndex = data
         }
     }
     ```
   - 真实文件判定用 `fs.Stat(rootFS, urlPath)`(不带前导 `/`)
   - SPA fallback:embed 模式直接 `w.Write(embeddedIndex)`,磁盘模式继续 `http.ServeFile`
   - 头注释里「将来可改 embed」那段改成「已 embed,见 backend/web_dist_embed.go」

4. **`backend/main.go` — 决定走 embed 还是磁盘**:
   ```go
   var webFS fs.FS
   webFlagOverridden := false
   flag.Visit(func(f *flag.Flag) {
       if f.Name == "web" { webFlagOverridden = true }
   })
   if webFlagOverridden {
       log.Printf("前端:从磁盘目录 %s 提供(开发模式,-web 已显式设置)", *webDir)
   } else if sub, err := fs.Sub(webDistFS, "web/dist"); err == nil {
       webFS = sub
       log.Printf("前端:使用 go:embed 嵌入的构建产物(单文件分发模式)")
   } else {
       log.Printf("前端:embed FS 不可用(%v),降级到磁盘目录 %s", err, *webDir)
   }
   srv := server.New(server.Config{ WebDir: *webDir, WebFS: webFS, Store: st })
   ```

### 4.2 Makefile(打包 target)

```makefile
build-windows: build
	cd $(BACKEND_DIR) && \
		GOOS=windows GOARCH=amd64 CGO_ENABLED=0 \
		go build -ldflags="-s -w" -o devtool.exe .

package-windows: build-windows
	mkdir -p $(DIST_DIR)
	zip -j $(DIST_DIR)/devtool-windows-amd64.zip $(BACKEND_DIR)/devtool.exe
	zip -r $(DIST_DIR)/devtool-windows-amd64.zip nginx-1.31.2 \
		-x "nginx-1.31.2/logs/*" \
		-x "nginx-1.31.2/temp/*" \
		-x "nginx-1.31.2/conf/devtool-nginx.conf"
```

**关键**:`build-windows` 依赖 `build` → `make build` 先跑 `npm run build`,
产物落到 `backend/web/dist`,`go:embed` 才能找到目录。**颠倒顺序会编译失败或
embed 出空 FS**。

### 4.3 数据目录

1. `backend/data/.gitkeep` — 空文件
2. `.gitignore` 关键三行:
   ```
   backend/data/*
   !backend/data/.gitkeep
   /data/           ← 注意:必须带前导 /,否则会吞掉 backend/data/
   ```

⚠️ **踩坑**:如果只写 `data/`(无前导 `/`),git 会匹配**任何**叫 `data` 的目录,
`backend/data/.gitkeep` 也会被忽略、无法入库。`git check-ignore -v <path>`
是排查这个的最佳工具。

---

## 5. 验证清单(实施完按顺序跑)

| 步骤 | 命令 | 期望结果 |
|---|---|---|
| 1. macOS 本地编译 | `cd backend && go build -o /tmp/dt .` | 编过,产物 ~21MB,启动日志显示「前端:使用 go:embed 嵌入的构建产物」 |
| 2. 健康检查 | `./dt -addr :18080 -db /tmp/dt.db &` + `curl /api/health` | 200, `{"status":"ok"}` |
| 3. 静态资源 | `curl /assets/$(ls dist/assets/*.js \| head -1 \| xargs basename)` | 200, content-type 正确, ~1MB |
| 4. SPA fallback | `curl /some/random/path` | 200, 内容和 `/` 一样(都是 index.html) |
| 5. **embed 真生效** | `rm -rf backend/web/dist/* && go build .` | **能编过**;运行时 `/` 返回 503 + 友好 build hint 提示页 |
| 6. 跨平台编译 | `make build-windows` | 产物 `backend/devtool.exe` ~17MB,`file` 报告 `PE32+ executable x86-64` |
| 7. 打 zip | `make package-windows` | 产物 `dist/devtool-windows-amd64.zip` ~6MB |
| 8. zip 内容 | `unzip -l dist/devtool-windows-amd64.zip` | 包含 `devtool.exe` 与 `nginx-1.31.2/`,**不含** `data/`、不含 `web/dist/` |
| 9. 模拟用户解压 | `unzip dist/devtool-windows-amd64.zip -d /tmp/test/` | `/tmp/test/` 有 `devtool.exe` 和 `nginx-1.31.2/`,**没有** `data/` 目录 |
| 10. **更新版本模拟** | 解压两遍到 v1/v2,复制 v2/devtool.exe 覆盖 v1/devtool.exe | v1 里用户数据(模拟文件)还在 |

### 关于步骤 5 的反直觉点

`go:embed` 在 `backend/web/dist/` **存在但为空**时**不会让编译失败**(Go 的设计),
而是把空 FS 嵌进二进制,运行时降级到「前端未构建」提示页。**这是好行为**:
开发期忘跑 `npm run build` 不会让后端拒绝启动,而是给清晰提示。

---

## 6. 给 Windows 用户的交付指南

### 解压后

```
任意目录/
├── devtool.exe
└── nginx-1.31.2/      ← 与 exe 同级
```

### 首次运行

双击 `devtool.exe`,浏览器自动开 `http://localhost:8888`。exe 所在目录**自动**出现:

```
任意目录/
├── devtool.exe
└── data/                       ← 首次运行后自动建
    ├── devtool.db
    ├── devtool.db-shm
    └── devtool.db-wal
```

### 更新版本(⚠️ 关键)

✅ **正确做法**:
```
新版本/
└── devtool.exe      ← 只覆盖这一行
```

❌ **错误做法**(**会丢数据**):
```
把整个目录(包含旧 data/)删了,再解压新版
把 data/ 一起打包分发了,让用户覆盖解压
```

**根因**:`main.go` 用相对路径 `data/devtool.db`,数据库在 exe 旁边。分发包**不
含** data/。新版本只覆盖 exe,data/ 一直保留在用户机器上,数据库纹丝不动。

---

## 7. 已知限制 & 未来扩展

| 限制 | 当前处理 | 未来方案 |
|---|---|---|
| 跨平台编译只打了 amd64 | 占绝大多数 Windows 机器 | 加 `build-windows-arm64` target(用 Surface Pro X 等) |
| 没打 macOS / Linux 分发包 | deploy.sh 仍走源 + build 流程 | 同理:加 `package-macos` / `package-linux`,用 `go:embed` 已经能直接打单文件 |
| 没有版本号 / 更新检查 | 每次手动发新版 | 在 `data/` 里存 schema_version,启动时检查并提示升级 |
| 没有 code signing(Windows SmartScreen 会警告) | 当前未签名,用户可能要点「仍要运行」 | 申请 EV 代码签名证书(`signtool sign /fd sha256 /tr ...`) |
| 没装 Windows Service / 开机自启 | 用户双击或拖进启动文件夹 | `nssm install devtool C:\path\devtool.exe` 或 `sc create` |

---

## 8. 实施 commit 建议

如果一次性提交,用:

```
feat(build): Windows 单文件分发(go:embed + cross compile)

- backend/web_dist_embed.go: 新建,//go:embed all:web/dist
- internal/server/{server,static}.go: 优先用 embed FS,fallback 走磁盘
- main.go: flag.Visit 检测 -web,默认走 embed
- Makefile: build-windows / package-windows
- .gitignore: 收窄 data/ 例外
- README + docs/build-windows.md: 文档
```

如果想分拆:
- commit 1: code 层(server/static/main/embed)
- commit 2: build 层(Makefile + .gitignore)
- commit 3: 文档层(README + docs/)
