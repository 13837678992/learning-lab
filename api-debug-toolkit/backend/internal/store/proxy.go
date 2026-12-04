package store

import (
	"database/sql"
	"fmt"
	"net/url"
	"strings"
)

// seedDefaultProxyService 在空库里放一条 9100 默认代理,让页面首次打开有可编辑起点。
func (s *Store) seedDefaultProxyService() error {
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM proxy_services`).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	now := nowRFC3339()
	_, err := s.db.Exec(
		`INSERT INTO proxy_services
		 (name, listen_port, path_prefix, forward_path, target_url, selected_person_id, static_root, enabled, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, NULL, ?, 1, ?, ?)`,
		"默认代理 9100", 9100, "/api", "/api", "http://127.0.0.1:8888", "html", now, now,
	)
	return err
}

// ───────────────────────── 前端代理人员 ─────────────────────────

// ListProxyPeople 返回代理功能自己的人员列表。
func (s *Store) ListProxyPeople() ([]ProxyPerson, error) {
	rows, err := s.db.Query(
		`SELECT id, name, target_url, remark, created_at, updated_at
		   FROM proxy_people
		  ORDER BY id DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	people := make([]ProxyPerson, 0)
	for rows.Next() {
		var p ProxyPerson
		if err := rows.Scan(&p.ID, &p.Name, &p.TargetURL, &p.Remark, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		if p.UpdatedAt == "" {
			p.UpdatedAt = p.CreatedAt
		}
		people = append(people, p)
	}
	return people, rows.Err()
}

// GetProxyPerson 按 id 查代理人员。未找到返回 (nil, nil)。
func (s *Store) GetProxyPerson(id int64) (*ProxyPerson, error) {
	var p ProxyPerson
	err := s.db.QueryRow(
		`SELECT id, name, target_url, remark, created_at, updated_at
		   FROM proxy_people
		  WHERE id = ?`,
		id,
	).Scan(&p.ID, &p.Name, &p.TargetURL, &p.Remark, &p.CreatedAt, &p.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if p.UpdatedAt == "" {
		p.UpdatedAt = p.CreatedAt
	}
	return &p, nil
}

// CreateProxyPerson 新增代理人员。
func (s *Store) CreateProxyPerson(name, targetURL, remark string) (*ProxyPerson, error) {
	name = strings.TrimSpace(name)
	targetURL, err := normalizeProxyTargetURL(targetURL)
	if err != nil {
		return nil, err
	}
	remark = strings.TrimSpace(remark)
	if name == "" {
		return nil, fmt.Errorf("人员名称不能为空")
	}
	now := nowRFC3339()
	res, err := s.db.Exec(
		`INSERT INTO proxy_people (name, target_url, remark, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?)`,
		name, targetURL, remark, now, now,
	)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &ProxyPerson{ID: id, Name: name, TargetURL: targetURL, Remark: remark, CreatedAt: now, UpdatedAt: now}, nil
}

// UpdateProxyPerson 局部更新代理人员。
func (s *Store) UpdateProxyPerson(id int64, name, targetURL, remark *string) (*ProxyPerson, error) {
	cur, err := s.GetProxyPerson(id)
	if err != nil {
		return nil, err
	}
	if cur == nil {
		return nil, fmt.Errorf("代理人员不存在")
	}

	newName := cur.Name
	newTargetURL := cur.TargetURL
	newRemark := cur.Remark
	if name != nil {
		v := strings.TrimSpace(*name)
		if v == "" {
			return nil, fmt.Errorf("人员名称不能为空")
		}
		newName = v
	}
	if targetURL != nil {
		v, err := normalizeProxyTargetURL(*targetURL)
		if err != nil {
			return nil, err
		}
		newTargetURL = v
	}
	if remark != nil {
		newRemark = strings.TrimSpace(*remark)
	}
	now := nowRFC3339()
	_, err = s.db.Exec(
		`UPDATE proxy_people
		    SET name = ?, target_url = ?, remark = ?, updated_at = ?
		  WHERE id = ?`,
		newName, newTargetURL, newRemark, now, id,
	)
	if err != nil {
		return nil, err
	}
	return &ProxyPerson{
		ID:        cur.ID,
		Name:      newName,
		TargetURL: newTargetURL,
		Remark:    newRemark,
		CreatedAt: cur.CreatedAt,
		UpdatedAt: now,
	}, nil
}

// DeleteProxyPerson 删除代理人员。相关 service 会因外键置空 selected_person_id。
func (s *Store) DeleteProxyPerson(id int64) error {
	_, err := s.db.Exec(`DELETE FROM proxy_people WHERE id = ?`, id)
	return err
}

// ───────────────────────── 前端代理 Service ─────────────────────────

// ProxyServiceInput 是创建/覆盖更新 service 的输入。
type ProxyServiceInput struct {
	Name             string
	ListenPort       int
	PathPrefix       string
	ForwardPath      string
	TargetURL        string
	SelectedPersonID *int64
	StaticRoot       string
	Enabled          bool
}

// ProxyServicePatch 是局部更新 service 的输入。nil 表示不改。
type ProxyServicePatch struct {
	Name                *string
	ListenPort          *int
	PathPrefix          *string
	ForwardPath         *string
	TargetURL           *string
	SelectedPersonIDSet bool
	SelectedPersonID    *int64
	StaticRoot          *string
	Enabled             *bool
}

// ListProxyServices 返回全部代理 service。
func (s *Store) ListProxyServices() ([]ProxyService, error) {
	rows, err := s.db.Query(
		`SELECT id, name, listen_port, path_prefix, target_url, selected_person_id,
		        forward_path, static_root, enabled, created_at, updated_at
		   FROM proxy_services
		  ORDER BY listen_port ASC, id ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	services := make([]ProxyService, 0)
	for rows.Next() {
		svc, err := scanProxyService(rows)
		if err != nil {
			return nil, err
		}
		services = append(services, svc)
	}
	return services, rows.Err()
}

// GetProxyService 按 id 查 service。未找到返回 (nil, nil)。
func (s *Store) GetProxyService(id int64) (*ProxyService, error) {
	row := s.db.QueryRow(
		`SELECT id, name, listen_port, path_prefix, target_url, selected_person_id,
		        forward_path, static_root, enabled, created_at, updated_at
		   FROM proxy_services
		  WHERE id = ?`,
		id,
	)
	svc, err := scanProxyService(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &svc, nil
}

// CreateProxyService 新增 service。
func (s *Store) CreateProxyService(in ProxyServiceInput) (*ProxyService, error) {
	clean, err := s.cleanProxyServiceInput(0, in)
	if err != nil {
		return nil, err
	}
	now := nowRFC3339()
	res, err := s.db.Exec(
		`INSERT INTO proxy_services
		 (name, listen_port, path_prefix, forward_path, target_url, selected_person_id, static_root, enabled, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		clean.Name,
		clean.ListenPort,
		clean.PathPrefix,
		clean.ForwardPath,
		clean.TargetURL,
		nullableInt64(clean.SelectedPersonID),
		clean.StaticRoot,
		boolInt(clean.Enabled),
		now,
		now,
	)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return s.GetProxyService(id)
}

// UpdateProxyService 局部更新 service。
func (s *Store) UpdateProxyService(id int64, patch ProxyServicePatch) (*ProxyService, error) {
	cur, err := s.GetProxyService(id)
	if err != nil {
		return nil, err
	}
	if cur == nil {
		return nil, fmt.Errorf("代理 Service 不存在")
	}
	in := ProxyServiceInput{
		Name:             cur.Name,
		ListenPort:       cur.ListenPort,
		PathPrefix:       cur.PathPrefix,
		ForwardPath:      cur.ForwardPath,
		TargetURL:        cur.TargetURL,
		SelectedPersonID: cur.SelectedPersonID,
		StaticRoot:       cur.StaticRoot,
		Enabled:          cur.Enabled,
	}
	if patch.Name != nil {
		in.Name = *patch.Name
	}
	if patch.ListenPort != nil {
		in.ListenPort = *patch.ListenPort
	}
	if patch.PathPrefix != nil {
		in.PathPrefix = *patch.PathPrefix
	}
	if patch.ForwardPath != nil {
		in.ForwardPath = *patch.ForwardPath
	}
	if patch.TargetURL != nil {
		in.TargetURL = *patch.TargetURL
	}
	if patch.SelectedPersonIDSet {
		in.SelectedPersonID = patch.SelectedPersonID
	}
	if patch.StaticRoot != nil {
		in.StaticRoot = *patch.StaticRoot
	}
	if patch.Enabled != nil {
		in.Enabled = *patch.Enabled
	}

	clean, err := s.cleanProxyServiceInput(id, in)
	if err != nil {
		return nil, err
	}
	now := nowRFC3339()
	_, err = s.db.Exec(
		`UPDATE proxy_services
		    SET name = ?, listen_port = ?, path_prefix = ?, forward_path = ?, target_url = ?,
		        selected_person_id = ?, static_root = ?, enabled = ?, updated_at = ?
		  WHERE id = ?`,
		clean.Name,
		clean.ListenPort,
		clean.PathPrefix,
		clean.ForwardPath,
		clean.TargetURL,
		nullableInt64(clean.SelectedPersonID),
		clean.StaticRoot,
		boolInt(clean.Enabled),
		now,
		id,
	)
	if err != nil {
		return nil, err
	}
	return s.GetProxyService(id)
}

// DeleteProxyService 删除 service。
func (s *Store) DeleteProxyService(id int64) error {
	_, err := s.db.Exec(`DELETE FROM proxy_services WHERE id = ?`, id)
	return err
}

func (s *Store) cleanProxyServiceInput(currentID int64, in ProxyServiceInput) (ProxyServiceInput, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = fmt.Sprintf("代理 %d", in.ListenPort)
	}
	if in.ListenPort <= 0 || in.ListenPort > 65535 {
		return in, fmt.Errorf("监听端口必须在 1-65535 之间")
	}
	if err := s.ensureProxyPortAvailable(in.ListenPort, currentID); err != nil {
		return in, err
	}
	pathPrefix, err := normalizePathPrefix(in.PathPrefix)
	if err != nil {
		return in, err
	}
	forwardPath := strings.TrimSpace(in.ForwardPath)
	if forwardPath == "" {
		forwardPath = pathPrefix
	}
	forwardPath, err = normalizePathPrefix(forwardPath)
	if err != nil {
		return in, fmt.Errorf("转发路径%s", strings.TrimPrefix(err.Error(), "代理路径前缀"))
	}
	targetURL, err := normalizeProxyTargetURL(in.TargetURL)
	if err != nil {
		return in, err
	}
	if in.SelectedPersonID != nil {
		p, err := s.GetProxyPerson(*in.SelectedPersonID)
		if err != nil {
			return in, err
		}
		if p == nil {
			return in, fmt.Errorf("选择的代理人员不存在")
		}
	}
	staticRoot := strings.TrimSpace(in.StaticRoot)
	if staticRoot == "" {
		staticRoot = "html"
	}
	if hasNginxUnsafeChars(staticRoot) {
		return in, fmt.Errorf("静态目录包含 Nginx 配置不支持的字符")
	}
	return ProxyServiceInput{
		Name:             name,
		ListenPort:       in.ListenPort,
		PathPrefix:       pathPrefix,
		ForwardPath:      forwardPath,
		TargetURL:        targetURL,
		SelectedPersonID: in.SelectedPersonID,
		StaticRoot:       staticRoot,
		Enabled:          in.Enabled,
	}, nil
}

func (s *Store) ensureProxyPortAvailable(port int, currentID int64) error {
	var id int64
	err := s.db.QueryRow(`SELECT id FROM proxy_services WHERE listen_port = ? AND id <> ?`, port, currentID).Scan(&id)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	return fmt.Errorf("监听端口 %d 已被其他 Service 使用", port)
}

type proxyServiceScanner interface {
	Scan(dest ...any) error
}

func scanProxyService(scanner proxyServiceScanner) (ProxyService, error) {
	var (
		svc              ProxyService
		selectedPersonID sql.NullInt64
		enabled          int
	)
	err := scanner.Scan(
		&svc.ID,
		&svc.Name,
		&svc.ListenPort,
		&svc.PathPrefix,
		&svc.TargetURL,
		&selectedPersonID,
		&svc.ForwardPath,
		&svc.StaticRoot,
		&enabled,
		&svc.CreatedAt,
		&svc.UpdatedAt,
	)
	if err != nil {
		return ProxyService{}, err
	}
	if selectedPersonID.Valid {
		id := selectedPersonID.Int64
		svc.SelectedPersonID = &id
	}
	if svc.ForwardPath == "" {
		svc.ForwardPath = svc.PathPrefix
	}
	svc.Enabled = enabled != 0
	if svc.UpdatedAt == "" {
		svc.UpdatedAt = svc.CreatedAt
	}
	return svc, nil
}

func normalizeProxyTargetURL(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if v == "" {
		return "", fmt.Errorf("后端服务地址不能为空")
	}
	if hasNginxUnsafeChars(v) || strings.ContainsAny(v, " \t\r\n") {
		return "", fmt.Errorf("后端服务地址不能包含空格或特殊控制字符")
	}
	if !strings.Contains(v, "://") {
		v = "http://" + v
	}
	u, err := url.Parse(v)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return "", fmt.Errorf("后端服务地址格式不正确")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", fmt.Errorf("后端服务地址仅支持 http/https")
	}
	return strings.TrimRight(v, "/"), nil
}

func normalizePathPrefix(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if v == "" {
		v = "/api"
	}
	if !strings.HasPrefix(v, "/") {
		v = "/" + v
	}
	if hasNginxUnsafeChars(v) || strings.ContainsAny(v, " \t\r\n") {
		return "", fmt.Errorf("代理路径前缀不能包含空格或特殊控制字符")
	}
	if len(v) > 1 {
		v = strings.TrimRight(v, "/")
	}
	return v, nil
}

func hasNginxUnsafeChars(v string) bool {
	return strings.ContainsAny(v, "{};\r\n")
}

func boolInt(v bool) int {
	if v {
		return 1
	}
	return 0
}

func nullableInt64(v *int64) any {
	if v == nil {
		return nil
	}
	return *v
}
