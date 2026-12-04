package server

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// staticHandler 返回服务前端构建产物(Vite 的 dist 目录)的处理器。
//
// 行为:
//   - 请求命中真实文件(如 /assets/index-abc.js)→ 直接返回该文件;
//   - 请求未命中文件且不是 /api/ → 返回 index.html(SPA fallback);
//   - 找不到 index.html → 返回友好的提示页。
func (s *Server) staticHandler() http.Handler {
	rootFS := os.DirFS(s.cfg.WebDir)
	fileServer := http.FileServer(http.FS(rootFS))
	indexPath := filepath.Join(s.cfg.WebDir, "index.html")

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			http.NotFound(w, r)
			return
		}

		if _, err := os.Stat(indexPath); os.IsNotExist(err) {
			writeBuildHint(w)
			return
		}

		urlPath := strings.TrimPrefix(r.URL.Path, "/")
		if urlPath != "" {
			info, err := os.Stat(filepath.Join(s.cfg.WebDir, urlPath))
			if err == nil && !info.IsDir() {
				fileServer.ServeHTTP(w, r)
				return
			}
		}

		http.ServeFile(w, r, indexPath)
	})
}

// writeBuildHint 在前端尚未构建时返回一个简单的提示页。
func writeBuildHint(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusServiceUnavailable)
	_, _ = w.Write([]byte(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>前端未构建</title>
<style>body{font-family:ui-monospace,Menlo,monospace;background:#0F172A;color:#F8FAFC;
display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
.box{max-width:560px;padding:32px;line-height:1.7}code{background:#1E293B;color:#22C55E;
padding:2px 6px;border-radius:6px}</style></head>
<body><div class="box">
<h1>前端还没有构建产物</h1>
<p>后端没有在 <code>web/dist</code> 找到 <code>index.html</code>。</p>
<p>请先构建前端:</p>
<pre><code>cd frontend
npm install   # 首次
npm run build</code></pre>
<p>构建产物会输出到 <code>backend/web/dist</code>,然后刷新本页即可。</p>
</div></body></html>`))
}
