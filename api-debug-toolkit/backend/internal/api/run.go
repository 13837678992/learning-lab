package api

import (
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"devtool/internal/store"
)

// 测试运行读取响应体的上限,避免把超大响应灌进内存/前端。
const maxRunBodyBytes = 1 << 20 // 1 MiB

// RunRecord 后端代发请求做测试运行:POST /api/records/{id}/run
//
// 为什么放后端:由后端发出请求,浏览器不参与,自然不存在跨域问题;
// 同时可以把目标 host 替换成联调对象的 IP。
//
// 结果落库到 record_runs(每个记录只保留最新一次),前端 GET 列表时一并返回。
// 响应失败/未找到/类别错等情况用 HTTP 4xx 返回;请求成功与否通过 ok 字段传达。
func (h *Handler) RunRecord(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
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
	if rec.Category != "error" {
		writeError(w, http.StatusBadRequest, "只有「接口报错」记录支持测试运行")
		return
	}

	// 1) 决定目标 IP:勾选携带人员IP 且该人员有 IP → 用人员 IP;否则用前端IP。
	hostIP, err := h.resolveTargetIP(rec)
	if err != nil {
		// 目标 IP 拿不到也算「运行失败」,落库后返回
		rr := &store.RunResult{OK: false, Method: rec.Method, Error: err.Error(), RunAt: time.Now().UTC().Format(time.RFC3339)}
		_ = h.store.SaveRunResult(id, rr)
		writeJSON(w, http.StatusOK, rr)
		return
	}

	// 2) 用目标 IP 替换登记 URL 的 host,拼上启用的 query。
	target, err := buildTargetURL(rec.URL, hostIP, rec.Query)
	if err != nil {
		rr := &store.RunResult{OK: false, Method: rec.Method, TargetURL: rec.URL, Error: "构造目标地址失败: " + err.Error(), RunAt: time.Now().UTC().Format(time.RFC3339)}
		_ = h.store.SaveRunResult(id, rr)
		writeJSON(w, http.StatusOK, rr)
		return
	}

	// 3) 构造并发出请求。
	result := doRun(rec, target)
	result.RunAt = time.Now().UTC().Format(time.RFC3339)

	// 4) 落库(失败不影响返回结果)。
	_ = h.store.SaveRunResult(id, &result)
	h.broadcastRecordChange(id, "run")
	writeJSON(w, http.StatusOK, result)
}

// resolveTargetIP 按「是否携带人员IP」规则解析测试运行的目标 IP。
func (h *Handler) resolveTargetIP(rec *store.Record) (string, error) {
	if rec.CarryPersonIP && rec.PersonID != nil {
		p, err := h.store.GetPerson(*rec.PersonID)
		if err != nil {
			return "", err
		}
		if p != nil && strings.TrimSpace(p.IP) != "" {
			return normalizeHost(p.IP), nil
		}
		// 勾了携带但人员没填 IP → 回退到前端IP,而不是直接失败。
	}
	ip, err := h.store.GetFrontendIP()
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(ip) == "" {
		return "", &runIPError{}
	}
	return normalizeHost(ip), nil
}

// runIPError 是「没有可用目标 IP」的专用错误,给出可操作的提示。
type runIPError struct{}

func (*runIPError) Error() string {
	return "没有可用的目标 IP:请勾选「携带人员IP」且所选人员已填 IP,或在「前端IP设置」里填写默认 IP"
}

// normalizeHost 把用户填的 IP 规整成 host[:port]:
// 去掉可能带的 scheme(http://)、首尾空白、末尾斜杠。
func normalizeHost(ip string) string {
	ip = strings.TrimSpace(ip)
	if i := strings.Index(ip, "://"); i >= 0 {
		ip = ip[i+3:]
	}
	ip = strings.TrimSuffix(ip, "/")
	return ip
}

// buildTargetURL 用 hostIP 替换 recordURL 的 host,并合并启用的 query 参数。
//   - recordURL 含 host(http://x/p)→ 替换成 http://{hostIP}/p;
//   - recordURL 仅 path(/p)→ 拼成 http://{hostIP}/p。
func buildTargetURL(recordURL, hostIP string, query []store.KV) (string, error) {
	u, err := url.Parse(strings.TrimSpace(recordURL))
	if err != nil {
		return "", err
	}
	if u.Scheme == "" {
		u.Scheme = "http" // 联调环境默认 http
	}
	u.Host = hostIP // 用目标 IP(可带端口)替换原 host
	if u.Path != "" && !strings.HasPrefix(u.Path, "/") {
		u.Path = "/" + u.Path
	}

	// 合并 query:保留 URL 里原有的(理论上已被拆走),叠加启用的 KV。
	q := u.Query()
	for _, kv := range query {
		if kv.Enabled && kv.Key != "" {
			q.Add(kv.Key, kv.Value)
		}
	}
	u.RawQuery = q.Encode()
	return u.String(), nil
}

// doRun 真正构造 http.Request、发送并收集结果。
func doRun(rec *store.Record, target string) store.RunResult {
	res := store.RunResult{TargetURL: target, Method: rec.Method, Headers: []store.KV{}}

	// 准备 body。
	var bodyReader io.Reader
	contentType := ""
	switch rec.BodyMode {
	case "kv":
		form := url.Values{}
		for _, kv := range rec.BodyParams {
			if kv.Enabled && kv.Key != "" {
				form.Add(kv.Key, kv.Value)
			}
		}
		if len(form) > 0 {
			bodyReader = strings.NewReader(form.Encode())
			contentType = "application/x-www-form-urlencoded"
		}
	default: // "raw"
		if rec.BodyRaw != "" {
			bodyReader = strings.NewReader(rec.BodyRaw)
		}
	}

	method := rec.Method
	if method == "" {
		method = http.MethodGet
	}
	req, err := http.NewRequest(method, target, bodyReader)
	if err != nil {
		res.Error = "构造请求失败: " + err.Error()
		return res
	}

	// 套用启用的请求头(跳过由 http 库自动管理的 Host / Content-Length)。
	for _, kv := range rec.Headers {
		if !kv.Enabled || kv.Key == "" {
			continue
		}
		switch strings.ToLower(kv.Key) {
		case "host", "content-length":
			continue
		}
		req.Header.Set(kv.Key, kv.Value)
	}
	// KV 表单 body 且用户没手动指定 Content-Type 时补上。
	if contentType != "" && req.Header.Get("Content-Type") == "" {
		req.Header.Set("Content-Type", contentType)
	}

	client := &http.Client{Timeout: 15 * time.Second}
	start := time.Now()
	resp, err := client.Do(req)
	res.DurationMs = time.Since(start).Milliseconds()
	if err != nil {
		res.Error = "请求失败: " + err.Error()
		return res
	}
	defer resp.Body.Close()

	res.OK = true
	res.Status = resp.StatusCode
	res.StatusText = resp.Status
	for k, vs := range resp.Header {
		res.Headers = append(res.Headers, store.KV{Key: k, Value: strings.Join(vs, ", "), Enabled: true})
	}
	bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, maxRunBodyBytes))
	res.Body = string(bodyBytes)
	return res
}
