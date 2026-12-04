package store

import (
	"database/sql"
	"fmt"
	"net"
	"net/url"
	"strings"
)

// Message 一条留言。PersonID 是发送者(persons.id);前端用 GET /api/whoami 拿到
// 当前用户 id 后,在 UI 上用 person_id == currentUserId 区分「我」与「他人」。
//
// Kind 区分文本/图片:
//   - "text"  普通文字留言,内容在 Content;
//   - "image" 图片留言,字节存 image_blob(BLOB),Content 一般为空;
//     前端用 GET /api/messages/{id}/image 拉图(列表/广播都不带字节)。
// ReplyTo 引用的消息 id(可空)。
type Message struct {
	ID        int64  `json:"id"`
	RecordID  int64  `json:"record_id"`
	PersonID  int64  `json:"person_id"`
	Content   string `json:"content"`
	Kind      string `json:"kind"`
	ReplyTo   *int64 `json:"reply_to,omitempty"`
	CreatedAt string `json:"created_at"`
}

// ListMessagesByRecord 列出某条 record 的所有留言,按时间正序(老在上,新在下,前端自己滚到底)。
// 注意:不 SELECT image_blob —— 图片字节按需走 GetMessageImage,避免把列表响应撑大。
func (s *Store) ListMessagesByRecord(recordID int64) ([]Message, error) {
	rows, err := s.db.Query(
		`SELECT id, record_id, person_id, content, kind, reply_to, created_at
		 FROM messages WHERE record_id = ? ORDER BY id ASC`,
		recordID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Message, 0)
	for rows.Next() {
		var (
			m       Message
			replyTo sql.NullInt64
		)
		if err := rows.Scan(&m.ID, &m.RecordID, &m.PersonID, &m.Content, &m.Kind, &replyTo, &m.CreatedAt); err != nil {
			return nil, err
		}
		if m.Kind == "" {
			m.Kind = "text"
		}
		if replyTo.Valid {
			m.ReplyTo = &replyTo.Int64
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// CreateMessage 插入一条文本留言,返回带 id 与 created_at 的完整记录。replyTo 可空(引用)。
func (s *Store) CreateMessage(recordID, personID int64, content string, replyTo *int64) (*Message, error) {
	if content == "" {
		return nil, fmt.Errorf("留言内容不能为空")
	}
	now := nowRFC3339()
	res, err := s.db.Exec(
		`INSERT INTO messages (record_id, person_id, content, kind, reply_to, created_at)
		 VALUES (?, ?, ?, 'text', ?, ?)`,
		recordID, personID, content, nullableID(replyTo), now,
	)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &Message{
		ID:        id,
		RecordID:  recordID,
		PersonID:  personID,
		Content:   content,
		Kind:      "text",
		ReplyTo:   replyTo,
		CreatedAt: now,
	}, nil
}

// CreateImageMessage 插入一条图片留言(字节存 BLOB),返回不含字节的 Message。
func (s *Store) CreateImageMessage(recordID, personID int64, mime string, blob []byte, replyTo *int64) (*Message, error) {
	if len(blob) == 0 {
		return nil, fmt.Errorf("图片内容为空")
	}
	now := nowRFC3339()
	res, err := s.db.Exec(
		`INSERT INTO messages (record_id, person_id, content, kind, image_mime, image_blob, reply_to, created_at)
		 VALUES (?, ?, '', 'image', ?, ?, ?, ?)`,
		recordID, personID, mime, blob, nullableID(replyTo), now,
	)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &Message{
		ID:        id,
		RecordID:  recordID,
		PersonID:  personID,
		Content:   "",
		Kind:      "image",
		ReplyTo:   replyTo,
		CreatedAt: now,
	}, nil
}

// GetMessageImage 取某条图片留言的 MIME 与字节。非图片 / 不存在 → (("",nil,nil));调用方按空 404。
func (s *Store) GetMessageImage(id int64) (string, []byte, error) {
	var (
		mime sql.NullString
		blob []byte
	)
	err := s.db.QueryRow(
		`SELECT image_mime, image_blob FROM messages WHERE id = ? AND kind = 'image'`, id,
	).Scan(&mime, &blob)
	if err == sql.ErrNoRows {
		return "", nil, nil
	}
	if err != nil {
		return "", nil, err
	}
	return mime.String, blob, nil
}

// DeleteExpiredImages 删除 created_at 早于 cutoff(RFC3339 UTC 串)的图片留言(连同 BLOB)。
// 返回删除条数。文本留言不受影响。
func (s *Store) DeleteExpiredImages(cutoff string) (int64, error) {
	res, err := s.db.Exec(`DELETE FROM messages WHERE kind = 'image' AND created_at < ?`, cutoff)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

// FindPersonByIP 在 people 表里找 ip 匹配请求 IP 的人。
// people.ip 字段形态不固定,可能是 "http://192.168.1.19:8043/" 或 "192.168.1.19:8043"
// 或纯 IP,所以做宽松匹配:用 normalizePersonIP 把 ip 转成 host(纯 IP,无端口无 scheme),
// 跟 reqIP 字符串比。
func (s *Store) FindPersonByIP(reqIP string) (*Person, error) {
	people, err := s.ListPeople()
	if err != nil {
		return nil, err
	}
	for i := range people {
		if normalizePersonIP(people[i].IP) == reqIP {
			return &people[i], nil
		}
	}
	return nil, nil
}

// normalizePersonIP 把人员 IP 字段规范化成纯 IP 字符串(无 scheme/port/path)。
// 支持: "http://192.168.1.19:8043/" → "192.168.1.19"
//       "192.168.1.19:8043"          → "192.168.1.19"
//       "192.168.1.19"               → "192.168.1.19"
//       "[::1]:8080"                 → "::1"
// 失败时返回 trim 后的小写字符串(尽力匹配,失败也不报错)。
func normalizePersonIP(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	// 有 scheme → 用 url.Parse
	if strings.Contains(s, "://") {
		if u, err := url.Parse(s); err == nil {
			host := u.Hostname()
			if host != "" {
				return strings.ToLower(host)
			}
		}
	}
	// 没 scheme → 手动剥端口(host:port 形态,或纯 IP)
	if h, _, err := net.SplitHostPort(s); err == nil {
		return strings.ToLower(h)
	}
	// 当作纯 IP
	return strings.ToLower(s)
}
