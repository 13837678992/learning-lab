package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"devtool/internal/nginxmgr"
	"devtool/internal/store"
)

// ProxyOverview 返回代理页首屏需要的所有数据。
func (h *Handler) ProxyOverview(w http.ResponseWriter, _ *http.Request) {
	people, err := h.store.ListProxyPeople()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	status, err := nginxmgr.StatusOf(services)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	metrics, _ := nginxmgr.Metrics(services)
	writeJSON(w, http.StatusOK, map[string]any{
		"people":   people,
		"services": services,
		"nginx":    status,
		"metrics":  metrics,
	})
}

// ListProxyPeople 返回代理人员:GET /api/proxy/people
func (h *Handler) ListProxyPeople(w http.ResponseWriter, _ *http.Request) {
	people, err := h.store.ListProxyPeople()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, people)
}

// CreateProxyPerson 新增代理人员:POST /api/proxy/people
func (h *Handler) CreateProxyPerson(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name      string `json:"name"`
		TargetURL string `json:"target_url"`
		Remark    string `json:"remark"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	p, err := h.store.CreateProxyPerson(in.Name, in.TargetURL, in.Remark)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

// UpdateProxyPerson 局部更新代理人员:PATCH /api/proxy/people/{id}
func (h *Handler) UpdateProxyPerson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var in struct {
		Name      *string `json:"name"`
		TargetURL *string `json:"target_url"`
		Remark    *string `json:"remark"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	p, err := h.store.UpdateProxyPerson(id, in.Name, in.TargetURL, in.Remark)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, p)
}

// DeleteProxyPerson 删除代理人员:DELETE /api/proxy/people/{id}
func (h *Handler) DeleteProxyPerson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := h.store.DeleteProxyPerson(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ListProxyServices 返回代理 service 列表:GET /api/proxy/services
func (h *Handler) ListProxyServices(w http.ResponseWriter, _ *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, services)
}

// CreateProxyService 新增代理 service:POST /api/proxy/services
func (h *Handler) CreateProxyService(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name             string `json:"name"`
		ListenPort       int    `json:"listen_port"`
		PathPrefix       string `json:"path_prefix"`
		ForwardPath      string `json:"forward_path"`
		TargetURL        string `json:"target_url"`
		SelectedPersonID *int64 `json:"selected_person_id"`
		StaticRoot       string `json:"static_root"`
		Enabled          *bool  `json:"enabled"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}
	svc, err := h.store.CreateProxyService(store.ProxyServiceInput{
		Name:             in.Name,
		ListenPort:       in.ListenPort,
		PathPrefix:       in.PathPrefix,
		ForwardPath:      in.ForwardPath,
		TargetURL:        in.TargetURL,
		SelectedPersonID: in.SelectedPersonID,
		StaticRoot:       in.StaticRoot,
		Enabled:          enabled,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, svc)
}

// UpdateProxyService 局部更新代理 service:PATCH /api/proxy/services/{id}
func (h *Handler) UpdateProxyService(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	patch, ok := readProxyServicePatch(w, r)
	if !ok {
		return
	}
	svc, err := h.store.UpdateProxyService(id, patch)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, svc)
}

// DeleteProxyService 删除代理 service:DELETE /api/proxy/services/{id}
func (h *Handler) DeleteProxyService(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := h.store.DeleteProxyService(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ProxyNginxStatus 返回 Nginx 状态:GET /api/proxy/nginx/status
func (h *Handler) ProxyNginxStatus(w http.ResponseWriter, _ *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	status, err := nginxmgr.StatusOf(services)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, status)
}

// ProxyNginxStart 启动 Nginx:POST /api/proxy/nginx/start
func (h *Handler) ProxyNginxStart(w http.ResponseWriter, _ *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	status, err := nginxmgr.Start(services)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, status)
}

// ProxyNginxReload 重载 Nginx:POST /api/proxy/nginx/reload
func (h *Handler) ProxyNginxReload(w http.ResponseWriter, _ *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	status, err := nginxmgr.Reload(services)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, status)
}

// ProxyNginxConfig 返回当前将生成的 Nginx 配置文本:GET /api/proxy/nginx/config
func (h *Handler) ProxyNginxConfig(w http.ResponseWriter, _ *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	preview, err := nginxmgr.PreviewConfig(services)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

// ProxyNginxTest 写入当前配置并执行 nginx -t,但不重载:POST /api/proxy/nginx/test
func (h *Handler) ProxyNginxTest(w http.ResponseWriter, _ *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	result, err := nginxmgr.CheckConfig(services)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// ProxyListDirectories 列出本机目录,供静态目录选择器使用:GET /api/proxy/fs?path=...
func (h *Handler) ProxyListDirectories(w http.ResponseWriter, r *http.Request) {
	list, err := nginxmgr.ListDirectories(r.URL.Query().Get("path"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

// ProxyDefaultServices 解析默认 nginx.conf 里仍启用的 server。
func (h *Handler) ProxyDefaultServices(w http.ResponseWriter, _ *http.Request) {
	services, err := nginxmgr.DefaultConfigServices()
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, services)
}

// ProxyCheckPort 检查监听端口是否可用。
func (h *Handler) ProxyCheckPort(w http.ResponseWriter, r *http.Request) {
	port, _ := strconv.Atoi(r.URL.Query().Get("port"))
	currentID, _ := strconv.ParseInt(r.URL.Query().Get("service_id"), 10, 64)
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, nginxmgr.CheckPort(services, port, currentID))
}

// ProxyMetrics 返回各 Service 的代理次数摘要。
func (h *Handler) ProxyMetrics(w http.ResponseWriter, _ *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	metrics, err := nginxmgr.Metrics(services)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, metrics)
}

// ProxyLogs 分页读取 access log,支持跨 Service 筛选。
func (h *Handler) ProxyLogs(w http.ResponseWriter, r *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	opts := proxyLogOptionsFromQuery(r, nil)
	page, err := nginxmgr.Logs(services, opts, offset, limit)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, page)
}

// ProxyServiceLogs 分页读取某个 Service 的 access log。
func (h *Handler) ProxyServiceLogs(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	opts := proxyLogOptionsFromQuery(r, &id)
	page, err := nginxmgr.Logs(services, opts, offset, limit)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, page)
}

// ProxyStats 返回代理图表数据。
func (h *Handler) ProxyStats(w http.ResponseWriter, r *http.Request) {
	services, err := h.store.ListProxyServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	people, err := h.store.ListProxyPeople()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	stats, err := nginxmgr.BuildStats(services, people, r.URL.Query().Get("range"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func proxyLogOptionsFromQuery(r *http.Request, serviceID *int64) nginxmgr.LogOptions {
	q := r.URL.Query()
	opts := nginxmgr.LogOptions{
		ServiceID: serviceID,
		Method:    q.Get("method"),
		Status:    q.Get("status"),
		Query:     q.Get("q"),
		TargetURL: q.Get("target_url"),
	}
	if raw := q.Get("service_id"); raw != "" && serviceID == nil {
		if id, err := strconv.ParseInt(raw, 10, 64); err == nil {
			opts.ServiceID = &id
		}
	}
	if raw := q.Get("person_id"); raw != "" {
		if id, err := strconv.ParseInt(raw, 10, 64); err == nil {
			opts.PersonID = &id
		}
	}
	if raw := q.Get("since"); raw != "" {
		if ts, err := time.Parse(time.RFC3339, raw); err == nil {
			opts.Since = ts
		}
	}
	return opts
}

func readProxyServicePatch(w http.ResponseWriter, r *http.Request) (store.ProxyServicePatch, bool) {
	var raw map[string]json.RawMessage
	if !readJSON(w, r, &raw) {
		return store.ProxyServicePatch{}, false
	}
	var patch store.ProxyServicePatch
	for key, value := range raw {
		switch key {
		case "name":
			var v string
			if !decodePatchField(w, value, &v) {
				return patch, false
			}
			patch.Name = &v
		case "listen_port":
			var v int
			if !decodePatchField(w, value, &v) {
				return patch, false
			}
			patch.ListenPort = &v
		case "path_prefix":
			var v string
			if !decodePatchField(w, value, &v) {
				return patch, false
			}
			patch.PathPrefix = &v
		case "forward_path":
			var v string
			if !decodePatchField(w, value, &v) {
				return patch, false
			}
			patch.ForwardPath = &v
		case "target_url":
			var v string
			if !decodePatchField(w, value, &v) {
				return patch, false
			}
			patch.TargetURL = &v
		case "selected_person_id":
			patch.SelectedPersonIDSet = true
			if !bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
				var v int64
				if !decodePatchField(w, value, &v) {
					return patch, false
				}
				patch.SelectedPersonID = &v
			}
		case "static_root":
			var v string
			if !decodePatchField(w, value, &v) {
				return patch, false
			}
			patch.StaticRoot = &v
		case "enabled":
			var v bool
			if !decodePatchField(w, value, &v) {
				return patch, false
			}
			patch.Enabled = &v
		}
	}
	return patch, true
}

func decodePatchField(w http.ResponseWriter, value json.RawMessage, dst any) bool {
	if err := json.Unmarshal(value, dst); err != nil {
		writeError(w, http.StatusBadRequest, "请求体字段格式错误: "+err.Error())
		return false
	}
	return true
}
