package store

import (
	"database/sql"
	"encoding/json"
	"fmt"
)

// marshalKV 把 []KV 序列化为 JSON 字符串入库;nil 安全地落成 "[]"。
func marshalKV(kvs []KV) string {
	if kvs == nil {
		return "[]"
	}
	b, err := json.Marshal(kvs)
	if err != nil {
		return "[]"
	}
	return string(b)
}

// unmarshalKV 把库里的 JSON 字符串还原为 []KV;出错时返回空切片。
func unmarshalKV(raw string) []KV {
	out := make([]KV, 0)
	if raw == "" {
		return out
	}
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

// scanRecord 把一行 records + 联表 record_runs 扫描进 Record(集中处理 JSON 反序列化与可空 person_id)。
func scanRecord(row interface{ Scan(...any) error }) (*Record, error) {
	var (
		r                            Record
		personID                     sql.NullInt64
		carry                        int
		queryJSON, headerJSON, bodyJSON string

		// record_runs 可空列
		runRecID        sql.NullInt64
		runOK           sql.NullInt64
		runTarget       sql.NullString
		runMethod       sql.NullString
		runStatus       sql.NullInt64
		runStatusText   sql.NullString
		runHeadersJSON  sql.NullString
		runBody         sql.NullString
		runDuration     sql.NullInt64
		runError        sql.NullString
		runAt           sql.NullString
	)
	err := row.Scan(
		&r.ID, &r.Category, &personID, &carry, &r.Method, &r.URL,
		&queryJSON, &headerJSON, &r.BodyMode, &r.BodyRaw, &bodyJSON,
		&r.Response, &r.Preview, &r.MissingName, &r.Status, &r.Title,
		&r.CreatedAt, &r.UpdatedAt,
		&runRecID, &runOK, &runTarget, &runMethod, &runStatus, &runStatusText,
		&runHeadersJSON, &runBody, &runDuration, &runError, &runAt,
		&r.MessageCount,
	)
	if err != nil {
		return nil, err
	}
	if personID.Valid {
		r.PersonID = &personID.Int64
	}
	r.CarryPersonIP = carry != 0
	r.Query = unmarshalKV(queryJSON)
	r.Headers = unmarshalKV(headerJSON)
	r.BodyParams = unmarshalKV(bodyJSON)
	if runRecID.Valid {
		rr := &RunResult{
			OK:         runOK.Valid && runOK.Int64 != 0,
			TargetURL:  runTarget.String,
			Method:     runMethod.String,
			Status:     int(runStatus.Int64),
			StatusText: runStatusText.String,
			Headers:    unmarshalKV(runHeadersJSON.String),
			Body:       runBody.String,
			DurationMs: runDuration.Int64,
			Error:      runError.String,
			RunAt:      runAt.String,
		}
		r.LastRun = rr
	}
	return &r, nil
}

// 所有查询共用的列顺序,必须与 scanRecord 的 Scan 顺序一致。
// 末尾 10 列来自 record_runs 的 LEFT JOIN,无值时为 NULL。
const recordCols = `records.id, records.category, records.person_id, records.carry_person_ip, records.method, records.url,
	records.query_params, records.headers, records.body_mode, records.body_raw, records.body_params,
	records.response, records.preview, records.missing_name, records.status, records.title,
	records.created_at, records.updated_at,
	rr.record_id, rr.ok, rr.target_url, rr.method, rr.status, rr.status_text,
	rr.headers, rr.body, rr.duration_ms, rr.error, rr.run_at,
	(SELECT COUNT(*) FROM messages m WHERE m.record_id = records.id)`

// recordColsFrom 与 recordCols 类似,带表前缀(用于带 WHERE 的子查询)。
const recordColsFrom = `r.id, r.category, r.person_id, r.carry_person_ip, r.method, r.url,
	r.query_params, r.headers, r.body_mode, r.body_raw, r.body_params,
	r.response, r.preview, r.missing_name, r.status, r.title,
	r.created_at, r.updated_at,
	rr.record_id, rr.ok, rr.target_url, rr.method, rr.status, rr.status_text,
	rr.headers, rr.body, rr.duration_ms, rr.error, rr.run_at,
	(SELECT COUNT(*) FROM messages m WHERE m.record_id = r.id)`

// ListRecords 按类别("error"/"missing")返回记录,新建的在前。
// category 传空字符串则返回全部。
func (s *Store) ListRecords(category string) ([]Record, error) {
	q := `SELECT ` + recordCols + ` FROM records LEFT JOIN record_runs rr ON rr.record_id = records.id`
	var args []any
	if category != "" {
		q += ` WHERE records.category = ?`
		args = append(args, category)
	}
	q += ` ORDER BY records.id DESC`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Record, 0)
	for rows.Next() {
		r, err := scanRecord(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *r)
	}
	return out, rows.Err()
}

// GetRecord 按 id 查单条。未找到返回 (nil, nil)。
func (s *Store) GetRecord(id int64) (*Record, error) {
	q := `SELECT ` + recordCols + ` FROM records LEFT JOIN record_runs rr ON rr.record_id = records.id WHERE records.id = ?`
	row := s.db.QueryRow(q, id)
	r, err := scanRecord(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return r, nil
}

// ListRecordsByPerson 按 person_id 过滤并返回记录(同样带 last_run)。
func (s *Store) ListRecordsByPerson(personID int64, category string) ([]Record, error) {
	q := `SELECT ` + recordColsFrom +
		` FROM records r LEFT JOIN record_runs rr ON rr.record_id = r.id WHERE r.person_id = ?`
	args := []any{personID}
	if category != "" {
		q += ` AND r.category = ?`
		args = append(args, category)
	}
	q += ` ORDER BY r.id DESC`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Record, 0)
	for rows.Next() {
		r, err := scanRecord(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *r)
	}
	return out, rows.Err()
}

// CreateRecord 新增一条记录,返回带 id 与时间戳的完整记录。
func (s *Store) CreateRecord(r *Record) (*Record, error) {
	if r.Category != "error" && r.Category != "missing" {
		return nil, fmt.Errorf("非法的 category: %q", r.Category)
	}
	if r.Status == "" {
		r.Status = "open"
	}
	if r.Method == "" {
		r.Method = "GET"
	}
	if r.BodyMode == "" {
		r.BodyMode = "raw"
	}
	now := nowRFC3339()
	r.CreatedAt, r.UpdatedAt = now, now

	res, err := s.db.Exec(
		`INSERT INTO records
		 (category, person_id, carry_person_ip, method, url, query_params, headers,
		  body_mode, body_raw, body_params, response, preview, missing_name, status, title,
		  created_at, updated_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		r.Category, nullableID(r.PersonID), boolToInt(r.CarryPersonIP), r.Method, r.URL,
		marshalKV(r.Query), marshalKV(r.Headers), r.BodyMode, r.BodyRaw, marshalKV(r.BodyParams),
		r.Response, r.Preview, r.MissingName, r.Status, r.Title, r.CreatedAt, r.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	r.ID, _ = res.LastInsertId()
	return r, nil
}

// UpdateRecord 覆盖式更新一条记录的所有可变字段(按 r.ID),并刷新 updated_at。
// PATCH 接口先 GetRecord 取出现有记录、合并传入字段,再调用本方法保存。
func (s *Store) UpdateRecord(r *Record) error {
	r.UpdatedAt = nowRFC3339()
	_, err := s.db.Exec(
		`UPDATE records SET
		   category=?, person_id=?, carry_person_ip=?, method=?, url=?,
		   query_params=?, headers=?, body_mode=?, body_raw=?, body_params=?,
		   response=?, preview=?, missing_name=?, status=?, title=?, updated_at=?
		 WHERE id=?`,
		r.Category, nullableID(r.PersonID), boolToInt(r.CarryPersonIP), r.Method, r.URL,
		marshalKV(r.Query), marshalKV(r.Headers), r.BodyMode, r.BodyRaw, marshalKV(r.BodyParams),
		r.Response, r.Preview, r.MissingName, r.Status, r.Title, r.UpdatedAt, r.ID,
	)
	return err
}

// DeleteRecord 删除一条记录及其全部留言(含图片 BLOB)。
// record_runs 走外键 ON DELETE CASCADE;messages 没建外键,这里在事务里手动清掉
// (顺带修了「删记录留下孤儿留言」的历史问题,图片 BLOB 也随之释放)。
func (s *Store) DeleteRecord(id int64) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // Commit 成功后 Rollback 是 no-op
	if _, err := tx.Exec(`DELETE FROM messages WHERE record_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM records WHERE id = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

// SaveRunResult 把「测试运行」结果 UPSERT 到 record_runs(每个记录只保留最新一次)。
func (s *Store) SaveRunResult(recordID int64, rr *RunResult) error {
	if rr.RunAt == "" {
		rr.RunAt = nowRFC3339()
	}
	_, err := s.db.Exec(
		`INSERT INTO record_runs
		 (record_id, ok, target_url, method, status, status_text, headers, body, duration_ms, error, run_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?)
		 ON CONFLICT(record_id) DO UPDATE SET
		   ok=excluded.ok, target_url=excluded.target_url, method=excluded.method,
		   status=excluded.status, status_text=excluded.status_text, headers=excluded.headers,
		   body=excluded.body, duration_ms=excluded.duration_ms, error=excluded.error,
		   run_at=excluded.run_at`,
		recordID, boolToInt(rr.OK), rr.TargetURL, rr.Method, rr.Status, rr.StatusText,
		marshalKV(rr.Headers), rr.Body, rr.DurationMs, rr.Error, rr.RunAt,
	)
	return err
}

// ── 小工具 ──

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func nullableID(id *int64) any {
	if id == nil {
		return nil
	}
	return *id
}
