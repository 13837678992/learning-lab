module devtool

// 需要 Go 1.22+:本项目使用了 net/http.ServeMux 在 1.22 引入的
// "METHOD /path/{param}" 路由语法(见 internal/server/server.go)。
go 1.25.0

// 数据库:SQLite。代码导入了纯 Go 实现的 modernc.org/sqlite
// (无需 cgo / C 编译器,database/sql 驱动名为 "sqlite")。
//
// ⚠️ 装好 Go 后首次需运行:cd backend && go mod tidy
//    它会自动按代码里的 import 拉取 modernc.org/sqlite 及其依赖、
//    选定合适版本并生成 go.sum。本文件刻意不写死版本号,交给 tidy 解析。

require modernc.org/sqlite v1.52.0

require (
	github.com/dustin/go-humanize v1.0.1 // indirect
	github.com/google/uuid v1.6.0 // indirect
	github.com/gorilla/websocket v1.5.3 // indirect
	github.com/mattn/go-isatty v0.0.20 // indirect
	github.com/ncruces/go-strftime v1.0.0 // indirect
	github.com/remyoudompheng/bigfft v0.0.0-20230129092748-24d4a6f8daec // indirect
	golang.org/x/sys v0.42.0 // indirect
	modernc.org/libc v1.72.3 // indirect
	modernc.org/mathutil v1.7.1 // indirect
	modernc.org/memory v1.11.0 // indirect
)
