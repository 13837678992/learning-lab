package api

import (
	"encoding/json"
	"net"
	"net/http"
	"strings"

	"devtool/internal/store"
)

// ListMessages 列出某条 record 的所有留言:GET /api/records/{id}/messages
func (h *Handler) ListMessages(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	// 校验 record 存在(顺便 404 区分)
	rec, err := h.store.GetRecord(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if rec == nil {
		writeError(w, http.StatusNotFound, "记录不存在")
		return
	}
	msgs, err := h.store.ListMessagesByRecord(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if msgs == nil {
		msgs = []store.Message{}
	}
	writeJSON(w, http.StatusOK, msgs)
}

// CreateMessage 给某条 record 发送留言:POST /api/records/{id}/messages
// body: {"content": "..."}
// 发送者:用 r.RemoteAddr 的 IP 在 people 表里匹配;匹配不到 → 400。
func (h *Handler) CreateMessage(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	// 校验 record 存在
	rec, err := h.store.GetRecord(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if rec == nil {
		writeError(w, http.StatusNotFound, "记录不存在")
		return
	}

	var in struct {
		Content string `json:"content"`
		ReplyTo *int64 `json:"reply_to"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	content := strings.TrimSpace(in.Content)
	if content == "" {
		writeError(w, http.StatusBadRequest, "留言内容不能为空")
		return
	}

	reqIP := clientIP(r)
	if reqIP == "" {
		writeError(w, http.StatusBadRequest, "无法识别请求来源 IP")
		return
	}
	person, err := h.store.FindPersonByIP(reqIP)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if person == nil {
		writeError(w, http.StatusBadRequest, "无法识别你的 IP ("+reqIP+"),请先在「人员管理」中添加对应 IP")
		return
	}

	msg, err := h.store.CreateMessage(id, person.ID, content, in.ReplyTo)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	// 实时推送给该 record 的所有 WS 连接(自己 + 其他人)
	if raw, jerr := json.Marshal(map[string]any{
		"type":    "message",
		"message": msg,
	}); jerr == nil {
		h.hub.Broadcast(id, raw)
	}
	// 再推一条到全局订阅者(列表页),让没开聊天窗的人也能实时更新未读角标。
	h.broadcastMessageChange(id)
	writeJSON(w, http.StatusCreated, msg)
}

// Whoami 返回当前请求者的 IP 与匹配的 person(没匹配到 person 则 person: null)。
// GET /api/whoami
func (h *Handler) Whoami(w http.ResponseWriter, r *http.Request) {
	ip := clientIP(r)
	out := struct {
		IP     string         `json:"ip"`
		Person *store.Person  `json:"person"`
	}{
		IP:     ip,
		Person: nil,
	}
	if ip != "" {
		p, err := h.store.FindPersonByIP(ip)
		if err == nil && p != nil {
			out.Person = p
		}
	}
	writeJSON(w, http.StatusOK, out)
}

// clientIP 提取 r.RemoteAddr 的 IP 部分(去掉端口)。
// 若 remoteAddr 是 IPv4-mapped IPv6(::ffff:1.2.3.4)再转成纯 IPv4。
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		// 没有端口(罕见),原样返回
		return strings.TrimSpace(r.RemoteAddr)
	}
	// IPv4-mapped IPv6 → 转 v4 字符串
	if strings.HasPrefix(host, "::ffff:") {
		return strings.TrimPrefix(host, "::ffff:")
	}
	return host
}

// 静默占位(便于以后扩展 readJSON 的 content-type 校验)
var _ = json.Unmarshal
