// Command devtool 是「开发环境工具」的后端入口。
//
// 职责:
//  1. 启动一个 HTTP 服务,统一对外提供服务(浏览器只访问这一个端口);
//  2. 在 /api/ 下提供后端接口;
//  3. 把前端 Vite 构建产物作为静态资源对外提供,并对前端路由做 SPA fallback。
//
// 前端来源:从 exe 同级的 web/dist/ 目录读取静态文件。
//
// 运行:
//   cd backend && go run .            // 默认监听 :8888
//   PORT=9000 go run .                // 自定义端口
package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"devtool/internal/server"
	"devtool/internal/store"
)

func main() {
	// ---- 配置:命令行 flag 优先,其次环境变量,最后默认值 ----
	defaultAddr := ":8888"
	if p := os.Getenv("PORT"); p != "" {
		defaultAddr = ":" + p
	}
	addr := flag.String("addr", defaultAddr, "HTTP 监听地址,例如 :8080")

	defaultWebDir := os.Getenv("WEB_DIR")
	if defaultWebDir == "" {
		defaultWebDir = "web/dist"
	}
	webDir := flag.String("web", defaultWebDir, "前端构建产物目录(包含 index.html)")

	defaultDB := os.Getenv("DB_PATH")
	if defaultDB == "" {
		defaultDB = "data/devtool.db"
	}
	dbPath := flag.String("db", defaultDB, "SQLite 数据库文件路径")
	flag.Parse()

	// ---- 打开数据库 ----
	st, err := store.Open(*dbPath)
	if err != nil {
		log.Fatalf("初始化数据库失败: %v", err)
	}
	defer st.Close()

	// 图片留言 15 天到期自动清理:启动跑一次,之后每 6h 一次(daemon,随进程退出)。
	startImageGC(st)

	// ---- 构建路由 ----
	srv := server.New(server.Config{
		WebDir: *webDir,
		Store:  st,
	})

	httpServer := &http.Server{
		Addr:              *addr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	// ---- 启动 + 优雅退出 ----
	go func() {
		log.Printf("devtool 后端已启动:http://localhost%s  (前端目录: %s)", *addr, *webDir)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("HTTP 服务异常退出: %v", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Println("收到退出信号,正在优雅关闭…")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		log.Printf("优雅关闭超时,强制退出: %v", err)
	}
	log.Println("已关闭。")
}

// imageRetention 图片留言最长留存时长(15 天)。到期由 startImageGC 清理。
const imageRetention = 15 * 24 * time.Hour

// startImageGC 启动后台 goroutine:立即清一次过期图片留言,之后每 6h 清一次。
func startImageGC(st *store.Store) {
	sweep := func() {
		cutoff := time.Now().UTC().Add(-imageRetention).Format(time.RFC3339)
		n, err := st.DeleteExpiredImages(cutoff)
		if err != nil {
			log.Printf("图片到期清理失败: %v", err)
			return
		}
		if n > 0 {
			log.Printf("图片到期清理:删除 %d 条过期图片留言(早于 %s)", n, cutoff)
		}
	}
	go func() {
		sweep()
		t := time.NewTicker(6 * time.Hour)
		defer t.Stop()
		for range t.C {
			sweep()
		}
	}()
}
