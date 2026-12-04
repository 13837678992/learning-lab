package store

import (
	"database/sql"
	"fmt"
	"strings"
	"time"
)

// nowRFC3339 返回当前 UTC 时间的 RFC3339 字符串,统一用于 created_at/updated_at。
func nowRFC3339() string { return time.Now().UTC().Format(time.RFC3339) }

// ListPeople 返回全部人员,按创建时间倒序(新加的在前)。
func (s *Store) ListPeople() ([]Person, error) {
	rows, err := s.db.Query(`SELECT id, name, ip, code, created_at FROM people ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	people := make([]Person, 0)
	for rows.Next() {
		var p Person
		if err := rows.Scan(&p.ID, &p.Name, &p.IP, &p.Code, &p.CreatedAt); err != nil {
			return nil, err
		}
		people = append(people, p)
	}
	return people, rows.Err()
}

// GetPerson 按 id 查单个人员。未找到返回 (nil, nil)。
func (s *Store) GetPerson(id int64) (*Person, error) {
	var p Person
	err := s.db.QueryRow(
		`SELECT id, name, ip, code, created_at FROM people WHERE id = ?`, id,
	).Scan(&p.ID, &p.Name, &p.IP, &p.Code, &p.CreatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// GetPersonByCode 按工号查人员。未找到返回 (nil, nil)。
func (s *Store) GetPersonByCode(code string) (*Person, error) {
	var p Person
	err := s.db.QueryRow(
		`SELECT id, name, ip, code, created_at FROM people WHERE code = ?`, code,
	).Scan(&p.ID, &p.Name, &p.IP, &p.Code, &p.CreatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// CreatePerson 新增人员,返回带 id 的完整记录。
// name / ip / code 三项均必填(trim 后非空);code 必须全局唯一(用于 ?code=xxx 分享链接)。
func (s *Store) CreatePerson(name, ip, code string) (*Person, error) {
	name = strings.TrimSpace(name)
	ip = strings.TrimSpace(ip)
	code = strings.TrimSpace(code)
	if name == "" {
		return nil, fmt.Errorf("人员名称不能为空")
	}
	if ip == "" {
		return nil, fmt.Errorf("人员 IP 不能为空")
	}
	if code == "" {
		return nil, fmt.Errorf("人员工号不能为空")
	}
	// 工号唯一性预检(GetPersonByCode 已处理空字符串 → 视为不命中,
	// 但因为上面已拦截空 code,这里查到非空就一定有重复)。
	if existing, _ := s.GetPersonByCode(code); existing != nil {
		return nil, fmt.Errorf("工号 %q 已被占用", code)
	}
	now := nowRFC3339()
	res, err := s.db.Exec(
		`INSERT INTO people (name, ip, code, created_at) VALUES (?, ?, ?, ?)`,
		name, ip, code, now,
	)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &Person{ID: id, Name: name, IP: ip, Code: code, CreatedAt: now}, nil
}

// DeletePerson 删除人员。records.person_id 因外键 ON DELETE SET NULL 会被置空。
func (s *Store) DeletePerson(id int64) error {
	_, err := s.db.Exec(`DELETE FROM people WHERE id = ?`, id)
	return err
}

// UpdatePerson 局部更新人员。name/ip/code 任一为 nil 表示该字段不改;非 nil 但 trim 后
// 为空 → 报错(不更新该字段);非 nil 但 trim 后与原值相同 → 跳过(没必要写库)。
// 校验 name/ip/code 都非空(若有传);code 唯一(若有传,且非当前人员)。
func (s *Store) UpdatePerson(id int64, name, ip, code *string) (*Person, error) {
	// 先把当前人员取出来,得到现值(用于"非 nil 但 trim 后空"的报错,以及"非 nil 但未变"的跳过)
	cur, err := s.GetPerson(id)
	if err != nil {
		return nil, err
	}
	if cur == nil {
		return nil, fmt.Errorf("人员不存在")
	}
	newName := cur.Name
	newIP := cur.IP
	newCode := cur.Code
	if name != nil {
		v := strings.TrimSpace(*name)
		if v == "" {
			return nil, fmt.Errorf("人员名称不能为空")
		}
		if v != cur.Name {
			newName = v
		}
	}
	if ip != nil {
		v := strings.TrimSpace(*ip)
		if v == "" {
			return nil, fmt.Errorf("人员 IP 不能为空")
		}
		if v != cur.IP {
			newIP = v
		}
	}
	if code != nil {
		v := strings.TrimSpace(*code)
		if v == "" {
			return nil, fmt.Errorf("人员工号不能为空")
		}
		if v != cur.Code {
			// 工号唯一性预检(排除自己)
			if existing, _ := s.GetPersonByCode(v); existing != nil && existing.ID != id {
				return nil, fmt.Errorf("工号 %q 已被占用", v)
			}
			newCode = v
		}
	}
	// 三个字段都没变 → 跳过 UPDATE
	if newName == cur.Name && newIP == cur.IP && newCode == cur.Code {
		return cur, nil
	}
	_, err = s.db.Exec(
		`UPDATE people SET name = ?, ip = ?, code = ? WHERE id = ?`,
		newName, newIP, newCode, id,
	)
	if err != nil {
		return nil, err
	}
	return &Person{
		ID:        cur.ID,
		Name:      newName,
		IP:        newIP,
		Code:      newCode,
		CreatedAt: cur.CreatedAt,
	}, nil
}
