// Package store 封装 SQLite 数据访问层。
//
// 设计:
//   - 用标准库 database/sql + 纯 Go 驱动 modernc.org/sqlite(驱动名 "sqlite");
//   - Open() 负责打开连接、建表(幂等的 CREATE TABLE IF NOT EXISTS);
//   - 业务方法按领域拆到 people.go / records.go / settings.go,都挂在 *Store 上。
//
// 数据模型见本文件下方的结构体;KV 类参数(query/headers/body)统一用
// []KV 表示,落库时序列化成 JSON 字符串(见 records.go 的 marshalKV)。
package store

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite" // 注册 "sqlite" 驱动(纯 Go,无需 cgo)
)

// Store 持有数据库连接句柄。所有数据操作都通过它的方法进行。
type Store struct {
	db *sql.DB
}

// KV 表示一行键值参数(query / header / body 表单项)。
// Enabled=false 的行在「测试运行」时会被忽略,语义同 Postman 里取消勾选。
type KV struct {
	Key     string `json:"key"`
	Value   string `json:"value"`
	Enabled bool   `json:"enabled"`
}

// Person 联调人员。IP 用于「测试运行」时替换请求目标 host(可带端口)。
type Person struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	IP        string `json:"ip"`
	Code      string `json:"code"` // 工号(可选),用于地址栏 ?code= 快速定位
	CreatedAt string `json:"created_at"`
}

// ProxyPerson 前端代理页的人员配置。
// 注意:这是代理功能自己的人员表,与联调登记 people 表完全独立。
type ProxyPerson struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	TargetURL string `json:"target_url"` // 后端服务地址,如 http://192.168.1.5:8080
	Remark    string `json:"remark"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
}

// ProxyService 一条由 DevTool 生成的 Nginx server 配置。
type ProxyService struct {
	ID               int64  `json:"id"`
	Name             string `json:"name"`
	ListenPort       int    `json:"listen_port"`
	PathPrefix       string `json:"path_prefix"`
	ForwardPath      string `json:"forward_path"`
	TargetURL        string `json:"target_url"`
	SelectedPersonID *int64 `json:"selected_person_id"`
	StaticRoot       string `json:"static_root"`
	Enabled          bool   `json:"enabled"`
	CreatedAt        string `json:"created_at"`
	UpdatedAt        string `json:"updated_at"`
}

// RunResult 「测试运行」单次结果。OK=false 时请求失败,Error 字段有值。
// 落库到 record_runs 表(record_id 一对一),最新一次的结果覆盖之前的。
type RunResult struct {
	OK         bool   `json:"ok"`
	TargetURL  string `json:"target_url"`
	Method     string `json:"method"`
	Status     int    `json:"status"`
	StatusText string `json:"status_text"`
	Headers    []KV   `json:"headers"`
	Body       string `json:"body"`
	DurationMs int64  `json:"duration_ms"`
	Error      string `json:"error"`
	RunAt      string `json:"run_at"`
}

// Record 一条登记记录,同时承载两个类别:
//   - category="error"  接口报错:method/url/query/headers/body/response/preview 等字段有效;
//   - category="missing" 接口未做:仅 missingName 有效。
type Record struct {
	ID       int64  `json:"id"`
	Category string `json:"category"` // "error" | "missing"

	// ── 类别一(接口报错)字段 ──
	PersonID      *int64 `json:"person_id"`       // 关联人员,可空
	CarryPersonIP bool   `json:"carry_person_ip"` // 测试运行是否携带该人员 IP(否则用前端IP)
	Method        string `json:"method"`          // GET/POST/...
	URL           string `json:"url"`             // 接口地址(host+path,query 拆到 Query)
	Query         []KV   `json:"query"`           // query 参数
	Headers       []KV   `json:"headers"`         // header 参数
	BodyMode      string `json:"body_mode"`       // "raw" | "kv"
	BodyRaw       string `json:"body_raw"`        // 原始 body(JSON/文本)
	BodyParams    []KV   `json:"body_params"`     // 表单 body(KV 模式)
	Response      string `json:"response"`        // 接口返回值(登记时人工填的)
	Preview       string `json:"preview"`         // 接口整体预览(备注)

	// ── 类别二(接口未做)字段 ──
	MissingName string `json:"missing_name"`

	// ── 通用字段 ──
	Title     string `json:"title"`  // 可选标题(非必填),显示在卡片 URL 上方
	Status    string `json:"status"` // "open" | "fixed" | "verified"
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`

	// LastRun 「测试运行」最近一次结果(由 record_runs 联表取出),未跑过则为 nil。
	// 每个记录只保留最新一次结果。
	LastRun *RunResult `json:"last_run,omitempty"`

	// MessageCount 该记录的留言总数(子查询统计)。前端用「总数 − 本地已读条数」
	// 算未读角标。留言不支持删除,所以总数单调递增,差值即未读数。
	MessageCount int64 `json:"message_count"`
}

// Open 打开(或新建)指定路径的 SQLite 数据库,并完成建表。
// path 形如 "data/devtool.db";其所在目录会被自动创建。
func Open(path string) (*Store, error) {
	if dir := filepath.Dir(path); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("创建数据目录失败: %w", err)
		}
	}

	// _pragma 参数:开启外键约束,WAL 提升并发读写体验。
	dsn := path + "?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("打开数据库失败: %w", err)
	}
	if err := db.Ping(); err != nil {
		return nil, fmt.Errorf("连接数据库失败: %w", err)
	}

	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		return nil, err
	}
	return s, nil
}

// Close 关闭数据库连接。
func (s *Store) Close() error { return s.db.Close() }

// migrate 幂等建表。后续如需加表/加列,在这里追加 IF NOT EXISTS 语句即可。
func (s *Store) migrate() error {
	const schema = `
CREATE TABLE IF NOT EXISTS people (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    ip         TEXT NOT NULL DEFAULT '',
    code       TEXT NOT NULL DEFAULT '',                -- 工号
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS records (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    category        TEXT NOT NULL,                       -- 'error' | 'missing'
    person_id       INTEGER,                             -- 关联 people.id,可空
    carry_person_ip INTEGER NOT NULL DEFAULT 1,          -- 0/1
    method          TEXT NOT NULL DEFAULT 'GET',
    url             TEXT NOT NULL DEFAULT '',
    query_params    TEXT NOT NULL DEFAULT '[]',          -- JSON: []KV
    headers         TEXT NOT NULL DEFAULT '[]',          -- JSON: []KV
    body_mode       TEXT NOT NULL DEFAULT 'raw',         -- 'raw' | 'kv'
    body_raw        TEXT NOT NULL DEFAULT '',
    body_params     TEXT NOT NULL DEFAULT '[]',          -- JSON: []KV
    response        TEXT NOT NULL DEFAULT '',
    preview         TEXT NOT NULL DEFAULT '',
    missing_name    TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'open',        -- 'open' | 'fixed' | 'verified'
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS record_runs (
    record_id    INTEGER PRIMARY KEY,                    -- 一对一,只保留最新一次
    ok           INTEGER NOT NULL DEFAULT 0,
    target_url   TEXT NOT NULL DEFAULT '',
    method       TEXT NOT NULL DEFAULT '',
    status       INTEGER NOT NULL DEFAULT 0,
    status_text  TEXT NOT NULL DEFAULT '',
    headers      TEXT NOT NULL DEFAULT '[]',             -- JSON: []KV
    body         TEXT NOT NULL DEFAULT '',
    duration_ms  INTEGER NOT NULL DEFAULT 0,
    error        TEXT NOT NULL DEFAULT '',
    run_at       TEXT NOT NULL,
    FOREIGN KEY (record_id) REFERENCES records(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS messages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id   INTEGER NOT NULL,
    person_id   INTEGER NOT NULL,
    content     TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'text',         -- 'text' | 'image'
    image_mime  TEXT NOT NULL DEFAULT '',             -- kind='image' 时的 MIME
    image_blob  BLOB,                                 -- kind='image' 时的图片字节
    reply_to    INTEGER,                              -- 引用的消息 id(可空)
    created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_record ON messages(record_id, id DESC);

CREATE TABLE IF NOT EXISTS proxy_people (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    target_url TEXT NOT NULL DEFAULT '',
    remark     TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS proxy_services (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    name               TEXT NOT NULL,
    listen_port        INTEGER NOT NULL,
    path_prefix        TEXT NOT NULL DEFAULT '/api',
    forward_path       TEXT NOT NULL DEFAULT '',
    target_url         TEXT NOT NULL DEFAULT '',
    selected_person_id INTEGER,
    static_root        TEXT NOT NULL DEFAULT 'html',
    enabled            INTEGER NOT NULL DEFAULT 1,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL,
    FOREIGN KEY (selected_person_id) REFERENCES proxy_people(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_proxy_services_listen_port ON proxy_services(listen_port);`
	if _, err := s.db.Exec(schema); err != nil {
		return fmt.Errorf("建表失败: %w", err)
	}
	// 幂等迁移:历史库补上缺失列(modernc sqlite 不支持 ADD COLUMN IF NOT EXISTS)。
	if err := s.addColumnIfMissing("records", "title", "TEXT NOT NULL DEFAULT ''"); err != nil {
		return fmt.Errorf("迁移 title 列失败: %w", err)
	}
	if err := s.addColumnIfMissing("people", "code", "TEXT NOT NULL DEFAULT ''"); err != nil {
		return fmt.Errorf("迁移 code 列失败: %w", err)
	}
	// 留言支持图片 + 引用:历史库补列(新库已在上面的 CREATE TABLE 里带了)。
	for _, c := range []struct{ col, def string }{
		{"kind", "TEXT NOT NULL DEFAULT 'text'"},
		{"image_mime", "TEXT NOT NULL DEFAULT ''"},
		{"image_blob", "BLOB"},
		{"reply_to", "INTEGER"},
	} {
		if err := s.addColumnIfMissing("messages", c.col, c.def); err != nil {
			return fmt.Errorf("迁移 messages.%s 列失败: %w", c.col, err)
		}
	}
	for _, c := range []struct{ col, def string }{
		{"remark", "TEXT NOT NULL DEFAULT ''"},
		{"updated_at", "TEXT NOT NULL DEFAULT ''"},
	} {
		if err := s.addColumnIfMissing("proxy_people", c.col, c.def); err != nil {
			return fmt.Errorf("迁移 proxy_people.%s 列失败: %w", c.col, err)
		}
	}
	for _, c := range []struct{ col, def string }{
		{"forward_path", "TEXT NOT NULL DEFAULT ''"},
		{"selected_person_id", "INTEGER"},
		{"static_root", "TEXT NOT NULL DEFAULT 'html'"},
		{"enabled", "INTEGER NOT NULL DEFAULT 1"},
		{"updated_at", "TEXT NOT NULL DEFAULT ''"},
	} {
		if err := s.addColumnIfMissing("proxy_services", c.col, c.def); err != nil {
			return fmt.Errorf("迁移 proxy_services.%s 列失败: %w", c.col, err)
		}
	}
	if err := s.seedDefaultProxyService(); err != nil {
		return fmt.Errorf("初始化默认代理 Service 失败: %w", err)
	}
	return nil
}

// addColumnIfMissing 检查表里是否已有指定列;没有就 ALTER TABLE ADD COLUMN。
func (s *Store) addColumnIfMissing(table, column, definition string) error {
	rows, err := s.db.Query(`PRAGMA table_info(` + table + `)`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var (
			cid     int
			name    string
			ctype   string
			notnull int
			dfltVal sql.NullString
			pk      int
		)
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dfltVal, &pk); err != nil {
			return err
		}
		if name == column {
			return nil
		}
	}
	_, err = s.db.Exec(`ALTER TABLE ` + table + ` ADD COLUMN ` + column + ` ` + definition)
	return err
}
