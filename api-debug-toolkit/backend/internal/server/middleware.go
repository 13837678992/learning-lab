package server

import (
	"bufio"
	"log"
	"net"
	"net/http"
	"time"
)

// withCommonMiddleware 把通用中间件套在路由外层。
//
// 当前只做一件事:打印访问日志(方法、路径、状态码、耗时)。
// 需要扩展时,在这里按「洋葱模型」往外/往里包即可,例如:
//
//	return recoverPanic(accessLog(cors(next)))
//
// 注意:本项目前后端同源,默认不需要 CORS;如果将来前端独立部署到别的域名,
// 再加一个 cors 中间件即可。
func withCommonMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()

		// 用一个轻量包装记录响应状态码(http.ResponseWriter 默认不暴露状态码)。
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}

		next.ServeHTTP(sw, r)

		log.Printf("%s %s -> %d (%s)", r.Method, r.URL.Path, sw.status, time.Since(start))
	})
}

// statusWriter 包装 http.ResponseWriter,记录最终写出的状态码,供日志使用。
//
// 关键:必须转发 http.Hijacker / http.Flusher / http.Pusher 等扩展接口;
// 否则上游中间件(比如我们自己这个 statusWriter)会"吃掉"这些能力,
// 导致 WebSocket upgrade、SSE、HTTP/2 push 之类的请求全部 500。
// Go 1.20+ 的 http.NewResponseController 可以一次转发所有扩展接口,最稳。
type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

// Unwrap 把被包装的 ResponseWriter 露出来,
// 方便 http.NewResponseController 自动转发 Hijack/Flush/Push 等扩展接口
// (WebSocket upgrade 依赖 Hijack,没这个就 500)。
func (w *statusWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

// Hijack 让 *statusWriter 本身实现 http.Hijacker 接口;
// 直接转发给被包装的 ResponseWriter(必须是 http.Hijacker,
// net/http 的 *response 满足)。WebSocket upgrade 调 w.(http.Hijacker)
// 看到 statusWriter 自己有这个方法就不会断言失败。
func (w *statusWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	h, ok := w.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, errNotHijackable
	}
	return h.Hijack()
}

// Flush 同上,给 SSE 之类的场景用。
func (w *statusWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

var errNotHijackable = &hijackErr{}

type hijackErr struct{}

func (*hijackErr) Error() string { return "underlying ResponseWriter does not support hijacking" }
