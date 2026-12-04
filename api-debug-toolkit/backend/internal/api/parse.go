package api

import (
	"net/http"

	"devtool/internal/parser"
)

// Parse 解析粘贴的请求字符串:POST /api/parse  body: {text}
// 返回结构化字段(方法/URL/query/headers/body),供前端「粘贴解析」自动回填。
// 支持 fetch / curl / 纯 URL 三种来源,自动识别。
func (h *Handler) Parse(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text string `json:"text"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	result, err := parser.Parse(in.Text)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}
