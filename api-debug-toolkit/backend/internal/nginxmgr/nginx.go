package nginxmgr

import (
	"bytes"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"

	"devtool/internal/store"
)

const (
	configRelPath = "conf/devtool-nginx.conf"
	pidRelPath    = "logs/devtool-nginx.pid"

	logRetentionDays = 7
	maxLogScanBytes  = 50 * 1024 * 1024
)

// Status 描述 DevTool 管理的 Nginx 运行状态。
type Status struct {
	Running             bool   `json:"running"`
	PID                 int    `json:"pid"`
	StartedAt           string `json:"started_at"`
	UptimeSeconds       int64  `json:"uptime_seconds"`
	ProcessCount        int    `json:"process_count"`
	ServiceCount        int    `json:"service_count"`
	EnabledServiceCount int    `json:"enabled_service_count"`
	NginxRoot           string `json:"nginx_root"`
	Executable          string `json:"executable"`
	ConfigPath          string `json:"config_path"`
	Message             string `json:"message"`
}

// DefaultService 是默认 nginx.conf 里解析到的 server 块摘要。
type DefaultService struct {
	Listen     []string `json:"listen"`
	ServerName string   `json:"server_name"`
	Line       int      `json:"line"`
	Snippet    string   `json:"snippet"`
}

// ServiceMetric 是单个代理 Service 的日志聚合摘要。
type ServiceMetric struct {
	ServiceID      int64   `json:"service_id"`
	RequestCount   int64   `json:"request_count"`
	LastAccessAt   string  `json:"last_access_at"`
	AvgRequestTime float64 `json:"avg_request_time"`
	Status2xx      int64   `json:"status_2xx"`
	Status3xx      int64   `json:"status_3xx"`
	Status4xx      int64   `json:"status_4xx"`
	Status5xx      int64   `json:"status_5xx"`
	StatusOther    int64   `json:"status_other"`
}

// LogEntry 是一条 Nginx access log 的结构化表示。
type LogEntry struct {
	Time          string  `json:"time"`
	ServiceID     int64   `json:"service_id"`
	ServerPort    string  `json:"server_port"`
	RemoteAddr    string  `json:"remote_addr"`
	Method        string  `json:"method"`
	URI           string  `json:"uri"`
	Status        int     `json:"status"`
	Bytes         int64   `json:"bytes"`
	RequestTime   float64 `json:"request_time"`
	UpstreamTime  string  `json:"upstream_time"`
	UpstreamAddr  string  `json:"upstream_addr"`
	ProxyPersonID string  `json:"proxy_person_id"`
	TargetURL     string  `json:"target_url"`
	Raw           string  `json:"raw"`
}

// LogPage 是按页读取日志的响应。
type LogPage struct {
	Entries    []LogEntry `json:"entries"`
	NextOffset int        `json:"next_offset"`
	Truncated  bool       `json:"truncated"`
}

// LogOptions 是 access log 查询条件。日志查询最多保留最近 7 天的窗口。
type LogOptions struct {
	ServiceID *int64
	Since     time.Time
	Method    string
	Status    string
	Query     string
	PersonID  *int64
	TargetURL string
}

// ConfigPreview 是生成出的 DevTool Nginx 配置预览。
type ConfigPreview struct {
	ConfigPath string `json:"config_path"`
	Config     string `json:"config"`
}

// ConfigCheck 是一次 nginx -t 校验结果。
type ConfigCheck struct {
	OK         bool   `json:"ok"`
	ConfigPath string `json:"config_path"`
	Output     string `json:"output"`
}

// PortCheck 描述一个监听端口能否安全使用。
type PortCheck struct {
	Port      int    `json:"port"`
	Available bool   `json:"available"`
	Message   string `json:"message"`
}

// StatsBucket 是代理请求量图表的一段时间桶。
type StatsBucket struct {
	Time  string `json:"time"`
	Count int64  `json:"count"`
}

// ServiceStat 是 Service 维度的请求量排行。
type ServiceStat struct {
	ServiceID int64  `json:"service_id"`
	Name      string `json:"name"`
	Count     int64  `json:"count"`
}

// PersonStat 是代理人员维度的请求量聚合。
type PersonStat struct {
	PersonID  *int64 `json:"person_id"`
	Name      string `json:"name"`
	TargetURL string `json:"target_url"`
	Count     int64  `json:"count"`
}

// MethodStat 是 HTTP Method 维度的请求量聚合。
type MethodStat struct {
	Method string `json:"method"`
	Count  int64  `json:"count"`
}

// StatusStat 是 HTTP 状态码分组维度的请求量聚合。
type StatusStat struct {
	Status string `json:"status"`
	Count  int64  `json:"count"`
}

// Stats 是代理日志聚合出的图表数据。
type Stats struct {
	Total    int64         `json:"total"`
	Range    string        `json:"range"`
	Buckets  []StatsBucket `json:"buckets"`
	Services []ServiceStat `json:"services"`
	People   []PersonStat  `json:"people"`
	Methods  []MethodStat  `json:"methods"`
	Statuses []StatusStat  `json:"statuses"`
}

// DirectoryEntry 是页面目录选择器的一项。
type DirectoryEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// DirectoryList 是页面目录选择器响应。
type DirectoryList struct {
	Path    string           `json:"path"`
	Parent  string           `json:"parent"`
	Entries []DirectoryEntry `json:"entries"`
	Roots   []DirectoryEntry `json:"roots"`
}

// LocateRoot 查找 nginx 根目录。打包后优先找 exe 同级 nginx-*;开发期也会找仓库根目录。
func LocateRoot() (string, error) {
	if env := strings.TrimSpace(os.Getenv("NGINX_HOME")); env != "" {
		return verifyRoot(env)
	}

	candidates := make([]string, 0, 8)
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		candidates = append(candidates, exeDir, filepath.Join(exeDir, "nginx-1.31.2"), filepath.Dir(exeDir))
		if matches, _ := filepath.Glob(filepath.Join(exeDir, "nginx-*")); len(matches) > 0 {
			candidates = append(candidates, matches...)
		}
	}
	if cwd, err := os.Getwd(); err == nil {
		candidates = append(candidates,
			cwd,
			filepath.Join(cwd, "nginx-1.31.2"),
			filepath.Join(filepath.Dir(cwd), "nginx-1.31.2"),
		)
		if matches, _ := filepath.Glob(filepath.Join(cwd, "nginx-*")); len(matches) > 0 {
			candidates = append(candidates, matches...)
		}
	}

	seen := map[string]bool{}
	for _, c := range candidates {
		abs, err := filepath.Abs(c)
		if err != nil {
			continue
		}
		abs = filepath.Clean(abs)
		if seen[abs] {
			continue
		}
		seen[abs] = true
		if root, err := verifyRoot(abs); err == nil {
			return root, nil
		}
	}
	return "", fmt.Errorf("未找到 nginx 目录:请确认 nginx-1.31.2 与 devtool.exe 同级,或设置 NGINX_HOME")
}

// StatusOf 返回当前 Nginx 状态。
func StatusOf(services []store.ProxyService) (*Status, error) {
	root, err := LocateRoot()
	if err != nil {
		return &Status{
			ServiceCount:        len(services),
			EnabledServiceCount: enabledCount(services),
			Message:             err.Error(),
		}, nil
	}
	return statusWithRoot(root, services)
}

// Start 写入配置、校验配置并启动 Nginx。
func Start(services []store.ProxyService) (*Status, error) {
	root, err := LocateRoot()
	if err != nil {
		return nil, err
	}
	st, err := statusWithRoot(root, services)
	if err == nil && st.Running {
		st.Message = "Nginx 已在运行"
		return st, nil
	}
	if _, err := WriteConfig(root, services); err != nil {
		return nil, err
	}
	if out, err := testConfig(root); err != nil {
		return nil, fmt.Errorf("Nginx 配置校验失败:%s", compactOutput(out))
	}
	cmd := nginxCommand(root)
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("Nginx 启动失败:%s", err.Error())
	}
	if cmd.Process != nil {
		_ = cmd.Process.Release()
	}
	time.Sleep(500 * time.Millisecond)
	st, err = statusWithRoot(root, services)
	if err != nil {
		return nil, err
	}
	if st.Running {
		st.Message = "Nginx 已启动"
	} else {
		st.Message = "启动命令已执行,但还未检测到 DevTool 管理的 Nginx 进程"
	}
	return st, nil
}

// Reload 写入配置、校验配置并重载 Nginx。
func Reload(services []store.ProxyService) (*Status, error) {
	root, err := LocateRoot()
	if err != nil {
		return nil, err
	}
	st, err := statusWithRoot(root, services)
	if err != nil {
		return nil, err
	}
	if !st.Running {
		return st, fmt.Errorf("Nginx 未运行,请先启动")
	}
	if _, err := WriteConfig(root, services); err != nil {
		return nil, err
	}
	if out, err := testConfig(root); err != nil {
		return nil, fmt.Errorf("Nginx 配置校验失败:%s", compactOutput(out))
	}
	out, err := nginxCommand(root, "-s", "reload").CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("Nginx 重载失败:%s", compactOutput(out))
	}
	time.Sleep(300 * time.Millisecond)
	st, err = statusWithRoot(root, services)
	if err != nil {
		return nil, err
	}
	st.Message = "Nginx 已重载"
	return st, nil
}

// WriteConfig 根据启用的 services 生成 DevTool 专用 Nginx 配置。
func WriteConfig(root string, services []store.ProxyService) (string, error) {
	confPath := filepath.Join(root, filepath.FromSlash(configRelPath))
	if err := os.MkdirAll(filepath.Dir(confPath), 0o755); err != nil {
		return "", err
	}
	if err := ensureRuntimeDirs(root); err != nil {
		return "", err
	}

	config := BuildConfig(services)
	if err := os.WriteFile(confPath, []byte(config), 0o644); err != nil {
		return "", err
	}
	return confPath, nil
}

// BuildConfig 根据启用的 services 生成 DevTool 专用 Nginx 配置文本。
func BuildConfig(services []store.ProxyService) string {
	enabled := make([]store.ProxyService, 0, len(services))
	for _, svc := range services {
		if svc.Enabled {
			enabled = append(enabled, svc)
		}
	}
	sort.Slice(enabled, func(i, j int) bool {
		if enabled[i].ListenPort == enabled[j].ListenPort {
			return enabled[i].ID < enabled[j].ID
		}
		return enabled[i].ListenPort < enabled[j].ListenPort
	})

	var b strings.Builder
	b.WriteString("# Generated by DevTool. Do not edit this file by hand.\n")
	b.WriteString("worker_processes  1;\n")
	b.WriteString("error_log  logs/devtool-error.log;\n")
	b.WriteString("pid        logs/devtool-nginx.pid;\n\n")
	b.WriteString("events {\n")
	b.WriteString("    worker_connections  1024;\n")
	b.WriteString("}\n\n")
	b.WriteString("http {\n")
	b.WriteString("    include       mime.types;\n")
	b.WriteString("    default_type  application/octet-stream;\n")
	b.WriteString("    sendfile        on;\n")
	b.WriteString("    keepalive_timeout  65;\n")
	b.WriteString("    client_max_body_size 100m;\n\n")
	b.WriteString("    log_format devtool '$time_iso8601\\t$server_port\\t$remote_addr\\t$request_method\\t$request_uri\\t$status\\t$body_bytes_sent\\t$request_time\\t$upstream_response_time\\t$upstream_addr\\t$devtool_person_id\\t$devtool_target_url';\n\n")

	if len(enabled) == 0 {
		b.WriteString("    # No enabled proxy services.\n")
	}
	for _, svc := range enabled {
		writeService(&b, svc)
	}
	b.WriteString("}\n")
	return b.String()
}

// PreviewConfig 返回将要写入的 Nginx 配置文本,不落盘。
func PreviewConfig(services []store.ProxyService) (*ConfigPreview, error) {
	root, err := LocateRoot()
	if err != nil {
		return nil, err
	}
	return &ConfigPreview{
		ConfigPath: filepath.Join(root, filepath.FromSlash(configRelPath)),
		Config:     BuildConfig(services),
	}, nil
}

// CheckConfig 写入当前配置并执行 nginx -t,但不重载 Nginx。
func CheckConfig(services []store.ProxyService) (*ConfigCheck, error) {
	root, err := LocateRoot()
	if err != nil {
		return nil, err
	}
	confPath, err := WriteConfig(root, services)
	if err != nil {
		return nil, err
	}
	out, err := testConfig(root)
	return &ConfigCheck{
		OK:         err == nil,
		ConfigPath: confPath,
		Output:     strings.TrimSpace(string(out)),
	}, nil
}

// CheckPort 检查端口是否被其他 Service 或系统进程占用。
func CheckPort(services []store.ProxyService, port int, currentID int64) PortCheck {
	if port <= 0 || port > 65535 {
		return PortCheck{Port: port, Available: false, Message: "端口必须在 1-65535 之间"}
	}
	for _, svc := range services {
		if svc.ListenPort != port {
			continue
		}
		if currentID > 0 && svc.ID == currentID {
			return PortCheck{Port: port, Available: true, Message: "当前 Service 正在使用该端口"}
		}
		return PortCheck{
			Port:      port,
			Available: false,
			Message:   fmt.Sprintf("端口已被 Service「%s」使用", svc.Name),
		}
	}
	listener, err := net.Listen("tcp", fmt.Sprintf(":%d", port))
	if err != nil {
		return PortCheck{Port: port, Available: false, Message: "端口已被其他进程占用"}
	}
	_ = listener.Close()
	return PortCheck{Port: port, Available: true, Message: "端口可用"}
}

// DefaultConfigServices 解析默认 nginx.conf 中仍启用的 server 块。
func DefaultConfigServices() ([]DefaultService, error) {
	root, err := LocateRoot()
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(filepath.Join(root, "conf", "nginx.conf"))
	if err != nil {
		return nil, err
	}
	lines := strings.Split(string(data), "\n")
	services := make([]DefaultService, 0)
	for i := 0; i < len(lines); i++ {
		clean := stripNginxComment(lines[i])
		if !strings.Contains(clean, "server") || !strings.Contains(clean, "{") {
			continue
		}
		if !strings.Contains(clean, "server") || strings.Contains(clean, "server_name") {
			continue
		}
		depth := braceDelta(clean)
		start := i
		block := []string{lines[i]}
		for j := i + 1; j < len(lines) && depth > 0; j++ {
			block = append(block, lines[j])
			depth += braceDelta(stripNginxComment(lines[j]))
			i = j
		}
		svc := summarizeDefaultService(block, start+1)
		services = append(services, svc)
	}
	return services, nil
}

// Metrics 按 Service 聚合最近日志。
func Metrics(services []store.ProxyService) ([]ServiceMetric, error) {
	root, err := LocateRoot()
	if err != nil {
		return nil, err
	}
	since := time.Now().Add(-logRetentionDays * 24 * time.Hour)
	result := make([]ServiceMetric, 0, len(services))
	for _, svc := range services {
		lines, _, err := readRecentLogLines(serviceLogPath(root, svc.ID), maxLogScanBytes)
		if err != nil {
			result = append(result, ServiceMetric{ServiceID: svc.ID})
			continue
		}
		metric := ServiceMetric{ServiceID: svc.ID}
		var last time.Time
		var totalRequestTime float64
		for _, line := range lines {
			entry := parseLogEntry(svc.ID, line)
			if entry.Raw == "" {
				continue
			}
			ts, ok := entryTime(entry)
			if !ok || ts.Before(since) {
				continue
			}
			metric.RequestCount++
			totalRequestTime += entry.RequestTime
			if entry.Status >= 200 && entry.Status < 300 {
				metric.Status2xx++
			} else if entry.Status >= 300 && entry.Status < 400 {
				metric.Status3xx++
			} else if entry.Status >= 400 && entry.Status < 500 {
				metric.Status4xx++
			} else if entry.Status >= 500 {
				metric.Status5xx++
			} else {
				metric.StatusOther++
			}
			if ts.After(last) {
				last = ts
			}
		}
		if !last.IsZero() {
			metric.LastAccessAt = last.Format(time.RFC3339)
		}
		if metric.RequestCount > 0 {
			metric.AvgRequestTime = totalRequestTime / float64(metric.RequestCount)
		}
		result = append(result, metric)
	}
	return result, nil
}

// Logs 分页返回 access log,新日志在前。
func Logs(services []store.ProxyService, opts LogOptions, offset, limit int) (*LogPage, error) {
	if offset < 0 {
		offset = 0
	}
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	opts = normalizeLogOptions(opts)
	root, err := LocateRoot()
	if err != nil {
		return nil, err
	}
	var truncated bool
	all := make([]LogEntry, 0)
	for _, svc := range services {
		if opts.ServiceID != nil && svc.ID != *opts.ServiceID {
			continue
		}
		lines, wasTruncated, err := readRecentLogLines(serviceLogPath(root, svc.ID), maxLogScanBytes)
		if err != nil {
			continue
		}
		truncated = truncated || wasTruncated
		for _, line := range lines {
			entry := parseLogEntry(svc.ID, line)
			if entry.Raw == "" || !matchesLogOptions(svc, entry, opts) {
				continue
			}
			all = append(all, entry)
		}
	}
	sort.Slice(all, func(i, j int) bool {
		ti, okI := entryTime(all[i])
		tj, okJ := entryTime(all[j])
		if okI && okJ {
			return ti.After(tj)
		}
		return all[i].Raw > all[j].Raw
	})
	if offset >= len(all) {
		return &LogPage{Entries: []LogEntry{}, NextOffset: -1, Truncated: truncated}, nil
	}
	end := offset + limit
	if end > len(all) {
		end = len(all)
	}
	next := -1
	if end < len(all) {
		next = end
	}
	return &LogPage{Entries: all[offset:end], NextOffset: next, Truncated: truncated}, nil
}

// BuildStats 聚合指定时间范围内的代理请求量,供图表页使用。
func BuildStats(services []store.ProxyService, people []store.ProxyPerson, rangeKey string) (*Stats, error) {
	root, err := LocateRoot()
	if err != nil {
		return nil, err
	}
	rangeKey, start, step, bucketCount := statsWindow(rangeKey, time.Now())
	now := time.Now()
	buckets := make([]StatsBucket, bucketCount)
	bucketIndex := map[int64]int{}
	for i := 0; i < bucketCount; i++ {
		t := start.Add(time.Duration(i) * step)
		key := t.Format(time.RFC3339)
		buckets[i] = StatsBucket{Time: key}
		bucketIndex[t.Unix()] = i
	}
	peopleByID := make(map[int64]store.ProxyPerson, len(people))
	for _, person := range people {
		peopleByID[person.ID] = person
	}
	personStatsByKey := make(map[string]*PersonStat)
	methodCounts := map[string]int64{}
	statusCounts := map[string]int64{}
	serviceStats := make([]ServiceStat, 0, len(services))
	var total int64
	for _, svc := range services {
		lines, _, err := readRecentLogLines(serviceLogPath(root, svc.ID), maxLogScanBytes)
		if err != nil {
			serviceStats = append(serviceStats, ServiceStat{ServiceID: svc.ID, Name: svc.Name})
			continue
		}
		var count int64
		for _, line := range lines {
			entry := parseLogEntry(svc.ID, line)
			if entry.Raw == "" {
				continue
			}
			ts, ok := entryTime(entry)
			if !ok || ts.Before(start) || ts.After(now.Add(time.Minute)) {
				continue
			}
			key := ts.Truncate(step).Unix()
			if idx, ok := bucketIndex[key]; ok {
				buckets[idx].Count++
				count++
				total++
			}
			personKey, personStat := personStatForLogEntry(svc, entry, peopleByID)
			if cur, ok := personStatsByKey[personKey]; ok {
				cur.Count++
			} else {
				personStat.Count = 1
				personStatsByKey[personKey] = &personStat
			}
			method := strings.ToUpper(strings.TrimSpace(entry.Method))
			if method == "" {
				method = "UNKNOWN"
			}
			methodCounts[method]++
			statusCounts[statusClass(entry.Status)]++
		}
		serviceStats = append(serviceStats, ServiceStat{ServiceID: svc.ID, Name: svc.Name, Count: count})
	}
	sort.Slice(serviceStats, func(i, j int) bool { return serviceStats[i].Count > serviceStats[j].Count })
	peopleStats := make([]PersonStat, 0, len(personStatsByKey))
	for _, stat := range personStatsByKey {
		peopleStats = append(peopleStats, *stat)
	}
	sort.Slice(peopleStats, func(i, j int) bool {
		if peopleStats[i].Count == peopleStats[j].Count {
			return peopleStats[i].Name < peopleStats[j].Name
		}
		return peopleStats[i].Count > peopleStats[j].Count
	})
	methodStats := make([]MethodStat, 0, len(methodCounts))
	for method, count := range methodCounts {
		methodStats = append(methodStats, MethodStat{Method: method, Count: count})
	}
	sort.Slice(methodStats, func(i, j int) bool {
		if methodStats[i].Count == methodStats[j].Count {
			return methodStats[i].Method < methodStats[j].Method
		}
		return methodStats[i].Count > methodStats[j].Count
	})
	statusStats := make([]StatusStat, 0, len(statusCounts))
	for _, status := range []string{"2xx", "3xx", "4xx", "5xx", "其他"} {
		if count := statusCounts[status]; count > 0 {
			statusStats = append(statusStats, StatusStat{Status: status, Count: count})
		}
	}
	return &Stats{
		Total:    total,
		Range:    rangeKey,
		Buckets:  buckets,
		Services: serviceStats,
		People:   peopleStats,
		Methods:  methodStats,
		Statuses: statusStats,
	}, nil
}

func personStatForLogEntry(svc store.ProxyService, entry LogEntry, peopleByID map[int64]store.ProxyPerson) (string, PersonStat) {
	if entry.ProxyPersonID != "" && entry.ProxyPersonID != "-" {
		if id, err := strconv.ParseInt(entry.ProxyPersonID, 10, 64); err == nil {
			targetURL := strings.TrimSpace(entry.TargetURL)
			if person, ok := peopleByID[id]; ok {
				if targetURL == "" || targetURL == "-" {
					targetURL = person.TargetURL
				}
				personID := person.ID
				return fmt.Sprintf("id:%d", personID), PersonStat{
					PersonID:  &personID,
					Name:      person.Name,
					TargetURL: targetURL,
				}
			}
			personID := id
			if targetURL == "" || targetURL == "-" {
				targetURL = svc.TargetURL
			}
			return fmt.Sprintf("id:%d", personID), PersonStat{
				PersonID:  &personID,
				Name:      fmt.Sprintf("人员 %d", personID),
				TargetURL: targetURL,
			}
		}
	}
	if entry.TargetURL != "" && entry.TargetURL != "-" {
		targetURL := strings.TrimSpace(entry.TargetURL)
		return "url:" + targetURL, PersonStat{Name: targetURL, TargetURL: targetURL}
	}
	if svc.SelectedPersonID != nil {
		personID := *svc.SelectedPersonID
		if person, ok := peopleByID[personID]; ok {
			id := person.ID
			return fmt.Sprintf("id:%d", id), PersonStat{
				PersonID:  &id,
				Name:      person.Name,
				TargetURL: person.TargetURL,
			}
		}
		id := personID
		return fmt.Sprintf("id:%d", id), PersonStat{
			PersonID:  &id,
			Name:      fmt.Sprintf("人员 %d", id),
			TargetURL: svc.TargetURL,
		}
	}
	name := strings.TrimSpace(svc.TargetURL)
	if name == "" {
		name = "未绑定人员"
	}
	return "url:" + name, PersonStat{Name: name, TargetURL: svc.TargetURL}
}

func statusClass(status int) string {
	switch {
	case status >= 200 && status < 300:
		return "2xx"
	case status >= 300 && status < 400:
		return "3xx"
	case status >= 400 && status < 500:
		return "4xx"
	case status >= 500:
		return "5xx"
	default:
		return "其他"
	}
}

func statsWindow(raw string, now time.Time) (string, time.Time, time.Duration, int) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "1h":
		step := 5 * time.Minute
		count := 12
		return "1h", now.Add(-time.Duration(count-1) * step).Truncate(step), step, count
	case "6h":
		step := 30 * time.Minute
		count := 12
		return "6h", now.Add(-time.Duration(count-1) * step).Truncate(step), step, count
	case "7d":
		step := 6 * time.Hour
		count := 28
		return "7d", now.Add(-time.Duration(count-1) * step).Truncate(step), step, count
	default:
		step := time.Hour
		count := 24
		return "24h", now.Add(-time.Duration(count-1) * step).Truncate(step), step, count
	}
}

func normalizeLogOptions(opts LogOptions) LogOptions {
	if opts.Since.IsZero() {
		opts.Since = time.Now().Add(-logRetentionDays * 24 * time.Hour)
	}
	minSince := time.Now().Add(-logRetentionDays * 24 * time.Hour)
	if opts.Since.Before(minSince) {
		opts.Since = minSince
	}
	opts.Method = strings.ToUpper(strings.TrimSpace(opts.Method))
	opts.Status = strings.TrimSpace(opts.Status)
	opts.Query = strings.ToLower(strings.TrimSpace(opts.Query))
	opts.TargetURL = strings.TrimRight(strings.TrimSpace(opts.TargetURL), "/")
	return opts
}

func matchesLogOptions(svc store.ProxyService, entry LogEntry, opts LogOptions) bool {
	ts, ok := entryTime(entry)
	if !ok || ts.Before(opts.Since) {
		return false
	}
	if opts.Method != "" && strings.ToUpper(strings.TrimSpace(entry.Method)) != opts.Method {
		return false
	}
	if opts.Status != "" && !matchesStatusFilter(entry.Status, opts.Status) {
		return false
	}
	if opts.PersonID != nil {
		if entry.ProxyPersonID != "" && entry.ProxyPersonID != "-" {
			id, err := strconv.ParseInt(entry.ProxyPersonID, 10, 64)
			if err != nil || id != *opts.PersonID {
				return false
			}
		} else if svc.SelectedPersonID == nil || *svc.SelectedPersonID != *opts.PersonID {
			return false
		}
	}
	if opts.TargetURL != "" {
		targetURL := strings.TrimRight(strings.TrimSpace(entry.TargetURL), "/")
		if targetURL == "" || targetURL == "-" {
			targetURL = strings.TrimRight(strings.TrimSpace(svc.TargetURL), "/")
		}
		if targetURL != opts.TargetURL {
			return false
		}
	}
	if opts.Query != "" {
		haystack := strings.ToLower(strings.Join([]string{
			entry.URI,
			entry.RemoteAddr,
			entry.UpstreamAddr,
			entry.TargetURL,
			entry.Raw,
		}, " "))
		if !strings.Contains(haystack, opts.Query) {
			return false
		}
	}
	return true
}

func matchesStatusFilter(status int, filter string) bool {
	filter = strings.ToLower(strings.TrimSpace(filter))
	if strings.HasSuffix(filter, "xx") {
		return statusClass(status) == filter
	}
	code, err := strconv.Atoi(filter)
	return err == nil && status == code
}

func entryTime(entry LogEntry) (time.Time, bool) {
	ts, err := time.Parse(time.RFC3339, entry.Time)
	return ts, err == nil
}

// ListDirectories 给前端目录选择器列出本机目录。
func ListDirectories(path string) (*DirectoryList, error) {
	roots := listRoots()
	path = strings.TrimSpace(path)
	if path == "" {
		if runtime.GOOS == "windows" && len(roots) > 0 {
			return &DirectoryList{Path: "", Entries: roots, Roots: roots}, nil
		}
		cwd, err := os.Getwd()
		if err != nil {
			return nil, err
		}
		path = cwd
	}

	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(abs)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		abs = filepath.Dir(abs)
	}
	entries, err := os.ReadDir(abs)
	if err != nil {
		return nil, err
	}
	dirs := make([]DirectoryEntry, 0)
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		name := e.Name()
		if name == "." || name == ".." {
			continue
		}
		dirs = append(dirs, DirectoryEntry{Name: name, Path: filepath.Join(abs, name)})
	}
	sort.Slice(dirs, func(i, j int) bool { return strings.ToLower(dirs[i].Name) < strings.ToLower(dirs[j].Name) })

	parent := filepath.Dir(abs)
	if parent == abs {
		parent = ""
	}
	return &DirectoryList{Path: abs, Parent: parent, Entries: dirs, Roots: roots}, nil
}

func statusWithRoot(root string, services []store.ProxyService) (*Status, error) {
	pidPath := filepath.Join(root, filepath.FromSlash(pidRelPath))
	pid := readPID(pidPath)
	processCount := countNginxProcesses()
	running := false
	msg := ""
	startedAt := ""
	var uptimeSeconds int64
	if pid > 0 {
		running = pidAlive(pid)
		if !running {
			msg = fmt.Sprintf("发现旧 pid 文件(%d),但进程未运行", pid)
		} else if st, err := os.Stat(pidPath); err == nil {
			started := st.ModTime()
			startedAt = started.Format(time.RFC3339)
			uptimeSeconds = int64(time.Since(started).Seconds())
			if uptimeSeconds < 0 {
				uptimeSeconds = 0
			}
		}
	} else if processCount > 0 {
		msg = "发现 nginx 进程,但没有 DevTool 管理的 pid 文件"
	}
	return &Status{
		Running:             running,
		PID:                 pid,
		StartedAt:           startedAt,
		UptimeSeconds:       uptimeSeconds,
		ProcessCount:        processCount,
		ServiceCount:        len(services),
		EnabledServiceCount: enabledCount(services),
		NginxRoot:           root,
		Executable:          nginxExecutable(root),
		ConfigPath:          filepath.Join(root, filepath.FromSlash(configRelPath)),
		Message:             msg,
	}, nil
}

func writeService(b *strings.Builder, svc store.ProxyService) {
	name := strings.ReplaceAll(svc.Name, "\n", " ")
	b.WriteString(fmt.Sprintf("    # service %d: %s\n", svc.ID, name))
	b.WriteString("    server {\n")
	b.WriteString(fmt.Sprintf("        listen       %d;\n", svc.ListenPort))
	b.WriteString("        server_name  localhost 127.0.0.1;\n")
	b.WriteString(fmt.Sprintf("        root         %s;\n", nginxQuotePath(svc.StaticRoot)))
	personID := "-"
	if svc.SelectedPersonID != nil {
		personID = strconv.FormatInt(*svc.SelectedPersonID, 10)
	}
	b.WriteString(fmt.Sprintf("        set          $devtool_person_id %s;\n", nginxQuoteValue(personID)))
	b.WriteString(fmt.Sprintf("        set          $devtool_target_url %s;\n", nginxQuoteValue(svc.TargetURL)))
	b.WriteString(fmt.Sprintf("        access_log   logs/devtool-service-%d.access.log devtool;\n", svc.ID))
	b.WriteString("        index        index.html index.htm;\n\n")

	prefix := svc.PathPrefix
	proxyPass := proxyPassURL(svc.TargetURL, svc.ForwardPath)
	if prefix == "/" {
		b.WriteString("        location / {\n")
		writeProxyPass(b, proxyPass)
		b.WriteString("        }\n")
	} else {
		b.WriteString(fmt.Sprintf("        location = %s {\n", prefix))
		writeProxyPass(b, proxyPass)
		b.WriteString("        }\n\n")
		b.WriteString(fmt.Sprintf("        location ^~ %s/ {\n", prefix))
		writeProxyPass(b, proxyPass)
		b.WriteString("        }\n\n")
		b.WriteString("        location / {\n")
		b.WriteString("            try_files $uri $uri/ /index.html;\n")
		b.WriteString("        }\n")
	}
	b.WriteString("    }\n\n")
}

func writeProxyPass(b *strings.Builder, targetURL string) {
	b.WriteString(fmt.Sprintf("            proxy_pass %s;\n", targetURL))
	b.WriteString("            proxy_http_version 1.1;\n")
	b.WriteString("            proxy_set_header Host $host;\n")
	b.WriteString("            proxy_set_header X-Real-IP $remote_addr;\n")
	b.WriteString("            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n")
	b.WriteString("            proxy_set_header X-Forwarded-Proto $scheme;\n")
	b.WriteString("            proxy_set_header Upgrade $http_upgrade;\n")
	b.WriteString("            proxy_set_header Connection \"upgrade\";\n")
}

func proxyPassURL(targetURL, forwardPath string) string {
	targetURL = strings.TrimRight(strings.TrimSpace(targetURL), "/")
	forwardPath = strings.TrimSpace(forwardPath)
	if forwardPath == "" {
		return targetURL
	}
	if !strings.HasPrefix(forwardPath, "/") {
		forwardPath = "/" + forwardPath
	}
	if !strings.HasSuffix(forwardPath, "/") {
		forwardPath += "/"
	}
	return targetURL + forwardPath
}

func verifyRoot(path string) (string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	if st, err := os.Stat(abs); err != nil || !st.IsDir() {
		return "", fmt.Errorf("nginx 目录不存在")
	}
	if exe := nginxExecutable(abs); fileExists(exe) {
		return abs, nil
	}
	return "", fmt.Errorf("nginx 可执行文件不存在")
}

func nginxCommand(root string, extra ...string) *exec.Cmd {
	args := []string{"-p", ensureTrailingSeparator(root), "-c", filepath.ToSlash(configRelPath)}
	args = append(args, extra...)
	cmd := exec.Command(nginxExecutable(root), args...)
	cmd.Dir = root
	return cmd
}

func ensureRuntimeDirs(root string) error {
	for _, rel := range []string{
		"logs",
		filepath.Join("temp", "client_body_temp"),
		filepath.Join("temp", "proxy_temp"),
		filepath.Join("temp", "fastcgi_temp"),
		filepath.Join("temp", "uwsgi_temp"),
		filepath.Join("temp", "scgi_temp"),
	} {
		if err := os.MkdirAll(filepath.Join(root, rel), 0o755); err != nil {
			return fmt.Errorf("创建 Nginx 运行目录 %s 失败: %w", rel, err)
		}
	}
	return nil
}

func testConfig(root string) ([]byte, error) {
	return nginxCommand(root, "-t").CombinedOutput()
}

func nginxExecutable(root string) string {
	if runtime.GOOS == "windows" {
		return filepath.Join(root, "nginx.exe")
	}
	if p := filepath.Join(root, "sbin", "nginx"); fileExists(p) {
		return p
	}
	return filepath.Join(root, "nginx")
}

func nginxQuotePath(path string) string {
	v := strings.TrimSpace(path)
	if v == "" {
		v = "html"
	}
	v = filepath.ToSlash(v)
	v = strings.ReplaceAll(v, `\`, `/`)
	v = strings.ReplaceAll(v, `"`, `\"`)
	return `"` + v + `"`
}

func nginxQuoteValue(value string) string {
	v := strings.TrimSpace(value)
	if v == "" {
		v = "-"
	}
	v = strings.ReplaceAll(v, `\`, `/`)
	v = strings.ReplaceAll(v, `"`, `\"`)
	return `"` + v + `"`
}

func ensureTrailingSeparator(path string) string {
	if strings.HasSuffix(path, string(os.PathSeparator)) || strings.HasSuffix(path, "/") {
		return path
	}
	return path + string(os.PathSeparator)
}

func readPID(path string) int {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	pid, _ := strconv.Atoi(strings.TrimSpace(string(data)))
	return pid
}

func enabledCount(services []store.ProxyService) int {
	n := 0
	for _, svc := range services {
		if svc.Enabled {
			n++
		}
	}
	return n
}

func fileExists(path string) bool {
	st, err := os.Stat(path)
	return err == nil && !st.IsDir()
}

func compactOutput(out []byte) string {
	s := strings.TrimSpace(string(out))
	if s == "" {
		return "无输出"
	}
	return strings.Join(strings.Fields(s), " ")
}

func pidAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	if runtime.GOOS == "windows" {
		out, err := exec.Command("tasklist", "/FI", fmt.Sprintf("PID eq %d", pid), "/FO", "CSV", "/NH").CombinedOutput()
		if err != nil {
			return false
		}
		lower := bytes.ToLower(out)
		return bytes.Contains(out, []byte(strconv.Itoa(pid))) &&
			bytes.Contains(lower, []byte("nginx.exe")) &&
			!bytes.Contains(lower, []byte("info:"))
	}
	return exec.Command("sh", "-c", fmt.Sprintf("kill -0 %d", pid)).Run() == nil
}

func countNginxProcesses() int {
	if runtime.GOOS == "windows" {
		out, err := exec.Command("tasklist", "/FI", "IMAGENAME eq nginx.exe", "/FO", "CSV", "/NH").CombinedOutput()
		if err != nil {
			return 0
		}
		n := 0
		for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.Contains(strings.ToLower(line), "info:") {
				continue
			}
			if strings.Contains(strings.ToLower(line), "nginx.exe") {
				n++
			}
		}
		return n
	}
	out, err := exec.Command("sh", "-c", "pgrep -x nginx 2>/dev/null | wc -l").Output()
	if err != nil {
		return 0
	}
	n, _ := strconv.Atoi(strings.TrimSpace(string(out)))
	return n
}

func serviceLogPath(root string, serviceID int64) string {
	return filepath.Join(root, "logs", fmt.Sprintf("devtool-service-%d.access.log", serviceID))
}

func readRecentLogLines(path string, maxBytes int64) ([]string, bool, error) {
	st, err := os.Stat(path)
	if err != nil {
		return nil, false, err
	}
	size := st.Size()
	start := int64(0)
	truncated := false
	if size > maxBytes {
		start = size - maxBytes
		truncated = true
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, false, err
	}
	defer f.Close()
	if start > 0 {
		if _, err := f.Seek(start, 0); err != nil {
			return nil, false, err
		}
	}
	buf, err := io.ReadAll(f)
	if err != nil {
		return nil, false, err
	}
	text := string(buf)
	lines := strings.Split(strings.TrimRight(text, "\r\n"), "\n")
	if truncated && len(lines) > 0 {
		lines = lines[1:]
	}
	return lines, truncated, nil
}

func parseLogEntry(serviceID int64, line string) LogEntry {
	line = strings.TrimSpace(line)
	if line == "" {
		return LogEntry{}
	}
	entry := LogEntry{ServiceID: serviceID, Raw: line}
	parts := strings.Split(line, "\t")
	if len(parts) < 10 {
		return entry
	}
	entry.Time = parts[0]
	entry.ServerPort = parts[1]
	entry.RemoteAddr = parts[2]
	entry.Method = parts[3]
	entry.URI = parts[4]
	entry.Status, _ = strconv.Atoi(parts[5])
	entry.Bytes, _ = strconv.ParseInt(parts[6], 10, 64)
	entry.RequestTime, _ = strconv.ParseFloat(parts[7], 64)
	entry.UpstreamTime = parts[8]
	entry.UpstreamAddr = parts[9]
	if len(parts) > 10 {
		entry.ProxyPersonID = parts[10]
	}
	if len(parts) > 11 {
		entry.TargetURL = parts[11]
	}
	return entry
}

func stripNginxComment(line string) string {
	if idx := strings.Index(line, "#"); idx >= 0 {
		line = line[:idx]
	}
	return strings.TrimSpace(line)
}

func braceDelta(line string) int {
	return strings.Count(line, "{") - strings.Count(line, "}")
}

func summarizeDefaultService(block []string, line int) DefaultService {
	svc := DefaultService{Line: line, Listen: []string{}}
	trimmed := make([]string, 0, len(block))
	for _, raw := range block {
		clean := stripNginxComment(raw)
		if clean == "" {
			continue
		}
		trimmed = append(trimmed, strings.TrimSpace(raw))
		if strings.HasPrefix(clean, "listen") {
			v := strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(clean, "listen"), ";"))
			if v != "" {
				svc.Listen = append(svc.Listen, v)
			}
		}
		if strings.HasPrefix(clean, "server_name") {
			svc.ServerName = strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(clean, "server_name"), ";"))
		}
	}
	snippet := strings.Join(trimmed, "\n")
	if len(snippet) > 1200 {
		snippet = snippet[:1200] + "\n..."
	}
	svc.Snippet = snippet
	return svc
}

func listRoots() []DirectoryEntry {
	roots := make([]DirectoryEntry, 0)
	if runtime.GOOS == "windows" {
		for ch := 'A'; ch <= 'Z'; ch++ {
			p := string(ch) + `:\`
			if st, err := os.Stat(p); err == nil && st.IsDir() {
				roots = append(roots, DirectoryEntry{Name: p, Path: p})
			}
		}
		return roots
	}
	return []DirectoryEntry{{Name: "/", Path: "/"}}
}
