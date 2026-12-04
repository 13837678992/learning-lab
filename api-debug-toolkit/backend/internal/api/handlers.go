// Package api 实现后端业务接口的 handler。
//
// 约定:
//   - 所有接口返回 JSON(用 writeJSON 统一封装);
//   - 路径统一以 /api/ 开头,在 internal/server/server.go 注册;
//   - 依赖通过 Handler 字段注入(当前是 *store.Store)。
//
// 文件划分:
//   handlers.go  —— Handler 定义、健康检查、公共工具函数;
//   people.go    —— 人员管理;
//   settings.go  —— 全局设置(前端IP);
//   records.go   —— 登记记录的增删改查;
//   parse.go     —— 粘贴字符串解析(fetch/curl/url);
//   run.go       —— 后端代发请求做「测试运行」。
package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"devtool/internal/store"
)

// Handler 聚合所有接口方法,持有运行期依赖。
type Handler struct {
	store *store.Store
	hub   *Hub
}

// New 用数据存储创建 Handler。
func New(st *store.Store) *Handler {
	return &Handler{store: st, hub: newHub()}
}

// Health 健康检查:GET /api/health
func (h *Handler) Health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "ok",
		"time":   time.Now().Format(time.RFC3339),
	})
}

// ───────────────────────── 公共工具 ─────────────────────────

// writeJSON 统一 JSON 响应。
func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

// writeError 统一错误响应:{ "error": "..." }。
func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// readJSON 解析请求体 JSON 到 dst。失败时已写出 400,调用方据返回值决定是否继续。
func readJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		writeError(w, http.StatusBadRequest, "请求体不是合法 JSON: "+err.Error())
		return false
	}
	return true
}

// pathID 读取路径参数 {id} 并转成 int64。失败时已写出 400。
func pathID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "非法的 id")
		return 0, false
	}
	return id, true
}
