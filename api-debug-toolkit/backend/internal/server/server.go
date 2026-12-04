// Package server 负责组装 HTTP 路由:把 /api/ 接口和前端静态资源
// 挂到同一个 http.Handler 上,实现「前后端同源」。
//
// 路由分层:
//
//	/api/...  -> 后端接口(见 internal/api)
//	/...      -> 前端静态资源 + SPA fallback(见 static.go)
//
// 扩展指引:
//   - 新增后端接口:在 internal/api 里写 handler,然后在 registerAPI 里注册一行;
//   - 新增中间件(日志/鉴权/CORS 等):包在 Handler() 返回的 handler 外层即可。
package server

import (
	"net/http"

	"devtool/internal/api"
	"devtool/internal/store"
)

// Config 是后端服务的可配置项。
type Config struct {
	// WebDir 前端构建产物目录(包含 index.html)。
	WebDir string
	// Store 数据存储(SQLite)。由 main.go 打开后注入。
	Store *store.Store
}

// Server 持有运行期依赖。
type Server struct {
	cfg Config
}

// New 创建 Server 实例。
func New(cfg Config) *Server {
	return &Server{cfg: cfg}
}

// Handler 组装并返回最终的 http.Handler。
//
// 这里用 Go 1.22+ 的 http.ServeMux:它支持方法和路径参数,
// 对中小型项目足够,无需引入第三方路由库。
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// 1) 注册后端 API(全部挂在 /api/ 前缀下)。
	s.registerAPI(mux)

	// 2) 兜底:其余请求交给前端静态资源处理器(含 SPA fallback)。
	//    "/" 是最低优先级的前缀匹配,会接住所有未被 /api/ 命中的请求。
	mux.Handle("/", s.staticHandler())

	// 在最外层套通用中间件。withCommonMiddleware 目前只做访问日志,
	// 需要鉴权/限流时往里加即可。
	return withCommonMiddleware(mux)
}

// registerAPI 集中注册所有后端接口。新增接口在这里加一行,保持一目了然。
func (s *Server) registerAPI(mux *http.ServeMux) {
	h := api.New(s.cfg.Store)

	// 健康检查 / 探活。约定:所有接口都以 /api/ 开头。
	mux.HandleFunc("GET /api/health", h.Health)

	// 人员管理
	mux.HandleFunc("GET /api/people", h.ListPeople)
	mux.HandleFunc("POST /api/people", h.CreatePerson)
	mux.HandleFunc("DELETE /api/people/{id}", h.DeletePerson)
	mux.HandleFunc("PATCH /api/people/{id}", h.UpdatePerson)

	// 当前用户识别(用 RemoteAddr IP 匹配 people.ip)
	mux.HandleFunc("GET /api/whoami", h.Whoami)

	// 留言(按 record 分组)
	mux.HandleFunc("GET /api/records/{id}/messages", h.ListMessages)
	mux.HandleFunc("POST /api/records/{id}/messages", h.CreateMessage)
	// 图片留言:上传(原始字节)+ 按 message id 取图
	mux.HandleFunc("POST /api/records/{id}/messages/image", h.CreateImageMessage)
	mux.HandleFunc("GET /api/messages/{id}/image", h.GetMessageImage)

	// WebSocket:打开浮窗时连,关闭时断
	mux.HandleFunc("GET /api/records/{id}/ws", h.ServeWS)

	// 全局设置(前端IP)
	mux.HandleFunc("GET /api/settings", h.GetSettings)
	mux.HandleFunc("PUT /api/settings", h.UpdateSettings)

	// 前端代理管理(Nginx + 独立代理人员 + 动态 Service)
	mux.HandleFunc("GET /api/proxy/overview", h.ProxyOverview)
	mux.HandleFunc("GET /api/proxy/people", h.ListProxyPeople)
	mux.HandleFunc("POST /api/proxy/people", h.CreateProxyPerson)
	mux.HandleFunc("PATCH /api/proxy/people/{id}", h.UpdateProxyPerson)
	mux.HandleFunc("DELETE /api/proxy/people/{id}", h.DeleteProxyPerson)
	mux.HandleFunc("GET /api/proxy/services", h.ListProxyServices)
	mux.HandleFunc("POST /api/proxy/services", h.CreateProxyService)
	mux.HandleFunc("PATCH /api/proxy/services/{id}", h.UpdateProxyService)
	mux.HandleFunc("DELETE /api/proxy/services/{id}", h.DeleteProxyService)
	mux.HandleFunc("GET /api/proxy/nginx/status", h.ProxyNginxStatus)
	mux.HandleFunc("POST /api/proxy/nginx/start", h.ProxyNginxStart)
	mux.HandleFunc("POST /api/proxy/nginx/reload", h.ProxyNginxReload)
	mux.HandleFunc("GET /api/proxy/nginx/config", h.ProxyNginxConfig)
	mux.HandleFunc("POST /api/proxy/nginx/test", h.ProxyNginxTest)
	mux.HandleFunc("GET /api/proxy/nginx/default-services", h.ProxyDefaultServices)
	mux.HandleFunc("GET /api/proxy/ports/check", h.ProxyCheckPort)
	mux.HandleFunc("GET /api/proxy/metrics", h.ProxyMetrics)
	mux.HandleFunc("GET /api/proxy/stats", h.ProxyStats)
	mux.HandleFunc("GET /api/proxy/logs", h.ProxyLogs)
	mux.HandleFunc("GET /api/proxy/services/{id}/logs", h.ProxyServiceLogs)
	mux.HandleFunc("GET /api/proxy/fs", h.ProxyListDirectories)

	// 登记记录(接口报错 / 接口未做)
	mux.HandleFunc("GET /api/records", h.ListRecords)
	mux.HandleFunc("POST /api/records", h.CreateRecord)
	mux.HandleFunc("GET /api/records/{id}", h.GetRecordByID)
	mux.HandleFunc("PATCH /api/records/{id}", h.UpdateRecord)
	mux.HandleFunc("DELETE /api/records/{id}", h.DeleteRecord)
	mux.HandleFunc("GET /api/records/{id}/last-run", h.GetLastRun)
	mux.HandleFunc("POST /api/records/{id}/run", h.RunRecord)
	// 自动刷新 Token:调配置的登录接口,host 换成卡片对应 IP,提取 token 返回
	mux.HandleFunc("POST /api/records/{id}/refresh-token", h.RefreshToken)

	// 全局 WebSocket:列表实时同步(任意 record 变更都推)
	mux.HandleFunc("GET /api/records/ws", h.ServeGlobalWS)

	// 粘贴字符串解析(fetch / curl / url)
	mux.HandleFunc("POST /api/parse", h.Parse)
}
