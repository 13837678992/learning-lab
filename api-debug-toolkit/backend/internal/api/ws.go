package api

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// WS 实时消息推送:
//
//	GET /api/ws/messages?record_id=N   (HTTP → WebSocket Upgrade)
//
// 客户端行为:打开某个 record 的留言浮窗 → 连接此 WS → 实时收到该 record 的新留言;
// 关闭浮窗 → 客户端断开 → server 清理。
//
// 认证:用 r.RemoteAddr IP 匹配 people.ip 找 person,跟 /api/whoami 一样的逻辑;
// 找不到 person 仍然允许 connect(只读身份),但 server 不会替它发送任何消息。
//
// 并发模型:每个连接一个 writePump goroutine(单写);广播在 Hub.Broadcast 里
// 遍历对应 record 的连接 set,非阻塞写入 send channel(写满就丢 + unregister,避免
// 慢消费者拖死整个广播)。
const (
	wsWriteWait      = 10 * time.Second
	wsPongWait       = 60 * time.Second
	wsPingPeriod     = 50 * time.Second
	wsMaxMessageSize = 512 // 客户端不主动发消息(只收),这只是个兜底
)

// Upgrader:不做 Origin 检查(同源服务,无跨域需求)
var wsUpgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin:     func(r *http.Request) bool { return true },
}

// Hub 全局单例(在 Handler 里持有),按 recordID 分组管理连接。
// 另外维护一个 globalClients 集合,服务于"全局订阅"(任意 record 变更都通知,
// 主要给列表页用 — 别人改了某条 record,我这边自动刷新列表)。
type Hub struct {
	mu            sync.RWMutex
	clients       map[int64]map[*wsClient]struct{} // recordID → 该 record 的连接 set
	globalClients map[*wsClient]struct{}            // 全局订阅者(列表实时同步)
}

func newHub() *Hub {
	return &Hub{
		clients:       make(map[int64]map[*wsClient]struct{}),
		globalClients: make(map[*wsClient]struct{}),
	}
}

// register 加连接到 hub
func (h *Hub) register(c *wsClient) {
	h.mu.Lock()
	defer h.mu.Unlock()
	set, ok := h.clients[c.recordID]
	if !ok {
		set = make(map[*wsClient]struct{})
		h.clients[c.recordID] = set
	}
	set[c] = struct{}{}
}

// unregister 摘除连接(由 writePump 在 send channel 关闭时调用)
func (h *Hub) unregister(c *wsClient) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if set, ok := h.clients[c.recordID]; ok {
		if _, ok := set[c]; ok {
			delete(set, c)
		}
		if len(set) == 0 {
			delete(h.clients, c.recordID)
		}
	}
	// 同步从全局集合里摘
	if c.global {
		if _, ok := h.globalClients[c]; ok {
			delete(h.globalClients, c)
		}
	}
	// send channel 关闭只在"非全局"或"两种身份都结束"时执行,避免 close 两次 panic
	// 简化:总是关闭,writePump 退出靠读端关闭触发(close 第二次也无害因为 send 没人写)
	// 但要避免重复 close
	// — 这里用 recover 防止 race
	defer func() { _ = recover() }()
	close(c.send)
}

// RegisterGlobal 标记当前 client 订阅全局通知(任意 record 变更都推给它)。
func (h *Hub) RegisterGlobal(c *wsClient) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c.global = true
	h.globalClients[c] = struct{}{}
}

// BroadcastAll 把 msg 推给所有全局订阅者(列表实时刷新用)。send channel 满就丢。
func (h *Hub) BroadcastAll(msg []byte) {
	h.mu.RLock()
	clients := make([]*wsClient, 0, len(h.globalClients))
	for c := range h.globalClients {
		clients = append(clients, c)
	}
	h.mu.RUnlock()

	for _, c := range clients {
		select {
		case c.send <- msg:
		default:
			log.Printf("ws: global slow client dropped (person=%d)", c.personID)
			h.unregister(c)
		}
	}
}

// Broadcast 把 msg 推给 recordID 的所有连接。send channel 满就丢该连接(慢消费者)。
// msg 通常是已 JSON 序列化的消息体。
func (h *Hub) Broadcast(recordID int64, msg []byte) {
	h.mu.RLock()
	set, ok := h.clients[recordID]
	if !ok {
		h.mu.RUnlock()
		return
	}
	// 先在 RLock 下拷一份 client 指针,避免对每个 client 都触发 Lock 竞争
	clients := make([]*wsClient, 0, len(set))
	for c := range set {
		clients = append(clients, c)
	}
	h.mu.RUnlock()

	for _, c := range clients {
		select {
		case c.send <- msg:
		default:
			// 慢消费者,扔了它
			log.Printf("ws: slow client dropped (record=%d person=%d)", c.recordID, c.personID)
			h.unregister(c)
		}
	}
}

// wsClient 单条连接
type wsClient struct {
	hub      *Hub
	conn     *websocket.Conn
	send     chan []byte
	personID int64 // 0 = 未识别
	recordID int64
	global   bool // true = 订阅全局通知(列表实时同步);false = 只订阅 recordID 那条
}

// ServeWS 升级 HTTP 到 WebSocket 并跑 read/write pump
func (h *Handler) ServeWS(w http.ResponseWriter, r *http.Request) {
	recordID, ok := pathID(w, r)
	if !ok {
		return
	}
	// 校验 record 存在(避免连不存在的 record 浪费资源)
	rec, err := h.store.GetRecord(recordID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if rec == nil {
		writeError(w, http.StatusNotFound, "记录不存在")
		return
	}

	conn, err := wsUpgrader.Upgrade(w, r, nil)
	if err != nil {
		// Upgrade 自己会写错误响应
		return
	}

	// 识别当前用户(用 IP 匹配 people.ip)
	var personID int64
	if ip := clientIP(r); ip != "" {
		if p, _ := h.store.FindPersonByIP(ip); p != nil {
			personID = p.ID
		}
	}

	client := &wsClient{
		hub:      h.hub,
		conn:     conn,
		send:     make(chan []byte, 32),
		personID: personID,
		recordID: recordID,
	}
	h.hub.register(client)

	// 连接建立时,推一条 "hello" 消息给客户端(方便前端知道连接成功 + 当前 person 信息)
	hello, _ := json.Marshal(map[string]any{
		"type":     "hello",
		"personId": personID,
		"recordId": recordID,
	})
	client.send <- hello

	go client.writePump()
	go client.readPump()
}

// ServeGlobalWS 升级 HTTP 到 WebSocket,客户端订阅"任意 record 变更"事件:
// GET /api/records/ws
//
// 用途:列表页(以及未来其他列表/搜索页)打开就连接,任意 record
// 被 create/update/delete 都收到 { type: "record_changed", ... },前端收到后
// 调 listRecords 重新拉数据。
//
// 当前 hub 已经持有 store 引用,这里不用校验 record 是否存在(全局订阅不绑 record)。
func (h *Handler) ServeGlobalWS(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if rec := recover(); rec != nil {
			log.Printf("ws: ServeGlobalWS panic: %v", rec)
		}
	}()
	conn, err := wsUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	var personID int64
	if ip := clientIP(r); ip != "" {
		if p, _ := h.store.FindPersonByIP(ip); p != nil {
			personID = p.ID
		}
	}
	client := &wsClient{
		hub:      h.hub,
		conn:     conn,
		send:     make(chan []byte, 32),
		personID: personID,
		recordID: 0, // 0 = 不绑具体 record
	}
	h.hub.register(client)
	h.hub.RegisterGlobal(client)

	hello, _ := json.Marshal(map[string]any{
		"type":     "hello",
		"personId": personID,
		"scope":    "global",
	})
	client.send <- hello

	go client.writePump()
	go client.readPump()
}

// readPump 主要是为了响应 ping / 检测客户端断开(客户端不应主动发业务消息)。
func (c *wsClient) readPump() {
	defer func() {
		c.hub.unregister(c)
		_ = c.conn.Close()
	}()
	c.conn.SetReadLimit(wsMaxMessageSize)
	_ = c.conn.SetReadDeadline(time.Now().Add(wsPongWait))
	c.conn.SetPongHandler(func(string) error {
		_ = c.conn.SetReadDeadline(time.Now().Add(wsPongWait))
		return nil
	})
	for {
		// 客户端不应主动发业务消息;读只是为了驱动 pong 续命
		if _, _, err := c.conn.ReadMessage(); err != nil {
			return
		}
	}
}

// writePump 从 send 拿消息往外写,定时发 ping
func (c *wsClient) writePump() {
	ticker := time.NewTicker(wsPingPeriod)
	defer func() {
		ticker.Stop()
		_ = c.conn.Close()
	}()
	for {
		select {
		case msg, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if !ok {
				// channel 关闭 → 写 close frame 退出
				_ = c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
