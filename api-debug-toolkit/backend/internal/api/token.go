package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"devtool/internal/parser"
	"devtool/internal/store"
)

// tokenFallbackPaths 当用户没配置 token_path 时,按序尝试这些常见路径。
var tokenFallbackPaths = []string{
	"token", "data.token", "access_token", "data.access_token", "data.accessToken", "result.token",
}

// RefreshToken 调用配置的登录接口拿新 token 并返回:POST /api/records/{id}/refresh-token
//
// 登录接口在「配置设置」里以 fetch 字符串配置(含方法/地址/账号密码)。其自带的 host 会被
// 丢弃,改用卡片对应的目标 IP:卡片指定了人员且人员有 IP → 人员 IP;否则 → 前端 IP。
// token 字段路径由 token_path(dot-path)配置,留空则尝试一组常见路径。
// 前端拿到 token 后填进卡片的 Token 行并保存(复用 onQuickSaveHeader)。
func (h *Handler) RefreshToken(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	loginAPI, err := h.store.GetLoginAPI()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if strings.TrimSpace(loginAPI) == "" {
		writeError(w, http.StatusBadRequest, "未配置登录接口:请在右上角「配置设置」里粘贴登录请求(F12 复制的 fetch)")
		return
	}
	parsed, err := parser.Parse(loginAPI)
	if err != nil {
		writeError(w, http.StatusBadRequest, "登录接口解析失败(请确认粘贴的是 fetch / curl / URL):"+err.Error())
		return
	}
	rec, err := h.store.GetRecord(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if rec == nil {
		writeError(w, http.StatusNotFound, "记录不存在")
		return
	}

	hostIP, err := h.resolveLoginHost(rec)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	// 丢弃登录 fetch 自带的 host,只取 path;再用卡片目标 IP 拼出最终地址。
	loginPath := parsed.URL
	if u, perr := url.Parse(strings.TrimSpace(parsed.URL)); perr == nil && u.Path != "" {
		loginPath = u.Path
	}
	target, err := buildTargetURL(loginPath, hostIP, parsed.Query)
	if err != nil {
		writeError(w, http.StatusBadRequest, "构造登录地址失败:"+err.Error())
		return
	}

	// 用 parsed 构造临时 record(各 KV 强制 Enabled,否则 doRun 会跳过),复用 doRun 发请求。
	tmp := &store.Record{
		Method:     parsed.Method,
		URL:        loginPath,
		Query:      enableAll(parsed.Query),
		Headers:    enableAll(parsed.Headers),
		BodyMode:   parsed.BodyMode,
		BodyRaw:    parsed.BodyRaw,
		BodyParams: enableAll(parsed.BodyParams),
	}
	result := doRun(tmp, target)
	if !result.OK {
		writeError(w, http.StatusBadGateway, "调用登录接口失败:"+result.Error)
		return
	}

	tokenPath, _ := h.store.GetTokenPath()
	token, found := extractToken(result.Body, tokenPath)
	if !found {
		snippet := result.Body
		if len(snippet) > 300 {
			snippet = snippet[:300] + "…"
		}
		writeError(w, http.StatusBadRequest, "没从登录返回里取到 token(检查「配置设置」里的「Token 字段路径」)。返回片段:"+snippet)
		return
	}
	tokenPrefix, _ := h.store.GetTokenPrefix()
	if tokenPrefix != "" {
		token = tokenPrefix + token
	}
	writeJSON(w, http.StatusOK, map[string]string{"token": token})
}

// resolveLoginHost 解析登录调用的目标 IP。规则不看 carry_person_ip(与测试运行的 resolveTargetIP 区别):
// 卡片指定了人员且人员有 IP → 人员 IP;否则 → 前端 IP。
func (h *Handler) resolveLoginHost(rec *store.Record) (string, error) {
	if rec.PersonID != nil {
		p, err := h.store.GetPerson(*rec.PersonID)
		if err != nil {
			return "", err
		}
		if p != nil && strings.TrimSpace(p.IP) != "" {
			return normalizeHost(p.IP), nil
		}
	}
	ip, err := h.store.GetFrontendIP()
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(ip) == "" {
		return "", fmt.Errorf("没有可用的目标 IP:该卡片未指定人员(或人员没填 IP),且未配置前端 IP(在「配置设置」里填)")
	}
	return normalizeHost(ip), nil
}

// enableAll 把 KV 列表里每项标记为 Enabled —— doRun 只发送 Enabled 的项。
func enableAll(kvs []store.KV) []store.KV {
	out := make([]store.KV, 0, len(kvs))
	for _, kv := range kvs {
		kv.Enabled = true
		out = append(out, kv)
	}
	return out
}

// extractToken 按 path 取 token;path 为空则按序尝试常见路径。
func extractToken(body, path string) (string, bool) {
	if strings.TrimSpace(path) != "" {
		return extractByPath(body, path)
	}
	for _, p := range tokenFallbackPaths {
		if v, ok := extractByPath(body, p); ok && v != "" {
			return v, true
		}
	}
	return "", false
}

// extractByPath 解析 JSON body,按 dot-path 取值。段为数字且当前是数组则按下标取;
// 末值是 string/number/bool 时转成字符串返回。
func extractByPath(body, path string) (string, bool) {
	var v any
	if err := json.Unmarshal([]byte(body), &v); err != nil {
		return "", false
	}
	for _, seg := range strings.Split(path, ".") {
		seg = strings.TrimSpace(seg)
		if seg == "" {
			continue
		}
		switch cur := v.(type) {
		case map[string]any:
			nv, ok := cur[seg]
			if !ok {
				return "", false
			}
			v = nv
		case []any:
			idx, err := strconv.Atoi(seg)
			if err != nil || idx < 0 || idx >= len(cur) {
				return "", false
			}
			v = cur[idx]
		default:
			return "", false
		}
	}
	switch t := v.(type) {
	case string:
		return t, t != ""
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64), true
	case bool:
		return strconv.FormatBool(t), true
	default:
		return "", false
	}
}
