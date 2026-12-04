package api

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
)

// maxImageBytes 单张图片留言的大小上限(10MB)。粘贴的截图一般远小于此。
const maxImageBytes = 10 << 20

// CreateImageMessage 给某条 record 发一条图片留言:POST /api/records/{id}/messages/image
//
// 请求体直接是图片原始字节(非 multipart),MIME 由 Content-Type 头给出;
// 可选 query ?reply_to=<msgId> 表示引用某条消息。
// 发送者:同文本留言,用 r.RemoteAddr 的 IP 匹配 people.ip;匹配不到 → 400。
func (h *Handler) CreateImageMessage(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r) // record id
	if !ok {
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

	mime := r.Header.Get("Content-Type")
	if !strings.HasPrefix(mime, "image/") {
		writeError(w, http.StatusBadRequest, "Content-Type 必须是 image/*")
		return
	}
	// 限制上传大小,超过即报错(避免把库撑爆)。
	r.Body = http.MaxBytesReader(w, r.Body, maxImageBytes)
	data, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "图片读取失败(可能超过 10MB 上限):"+err.Error())
		return
	}
	if len(data) == 0 {
		writeError(w, http.StatusBadRequest, "图片内容为空")
		return
	}

	var replyTo *int64
	if s := r.URL.Query().Get("reply_to"); s != "" {
		if v, perr := strconv.ParseInt(s, 10, 64); perr == nil {
			replyTo = &v
		}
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

	msg, err := h.store.CreateImageMessage(id, person.ID, mime, data, replyTo)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	// 与文本留言一致:推给该 record 的 WS 连接 + 全局订阅者(更新未读角标)。
	if raw, jerr := json.Marshal(map[string]any{
		"type":    "message",
		"message": msg,
	}); jerr == nil {
		h.hub.Broadcast(id, raw)
	}
	h.broadcastMessageChange(id)
	writeJSON(w, http.StatusCreated, msg)
}

// GetMessageImage 返回某条图片留言的字节:GET /api/messages/{id}/image
// 图片内容对一个 message id 永不变 → 长缓存 immutable。不存在 / 已过期 → 404。
func (h *Handler) GetMessageImage(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r) // message id
	if !ok {
		return
	}
	mime, blob, err := h.store.GetMessageImage(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if blob == nil {
		http.NotFound(w, r)
		return
	}
	if mime == "" {
		mime = "application/octet-stream"
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("Content-Length", strconv.Itoa(len(blob)))
	_, _ = w.Write(blob)
}
