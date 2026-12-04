package api

import (
	"encoding/json"
	"net/http"

	"devtool/internal/store"
)

// broadcastRecordChange 给所有"全局订阅"WS 推一条 record 变更事件。
// action: "create" / "update" / "delete" / "run"。
func (h *Handler) broadcastRecordChange(id int64, action string) {
	if raw, err := json.Marshal(map[string]any{
		"type":   "record_changed",
		"id":     id,
		"action": action,
	}); err == nil {
		h.hub.BroadcastAll(raw)
	}
}

// broadcastMessageChange 给所有"全局订阅"WS 推一条留言变更事件。
// 列表页收到后对该 record 走「精准刷新单条」,留言未读角标实时更新。
func (h *Handler) broadcastMessageChange(recordID int64) {
	if raw, err := json.Marshal(map[string]any{
		"type":      "message_changed",
		"record_id": recordID,
	}); err == nil {
		h.hub.BroadcastAll(raw)
	}
}

// ListRecords 列出登记记录:GET /api/records?category=error|missing&code=xxx
//   - category:可选,error | missing,不传返回全部
//   - code:可选,按人员工号过滤(配合 ?code=110 那种分享链接用;人员工号必填,见 store.CreatePerson)
func (h *Handler) ListRecords(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	category := q.Get("category")
	code := q.Get("code")

	var (
		records []store.Record
		err     error
	)
	if code != "" {
		// 按工号找到人员,再按 person_id 过滤记录
		p, perr := h.store.GetPersonByCode(code)
		if perr != nil {
			writeError(w, http.StatusInternalServerError, perr.Error())
			return
		}
		if p == nil {
			// 找不到匹配人员 → 返回空列表(不要 404,前端当作"空"处理)
			writeJSON(w, http.StatusOK, []store.Record{})
			return
		}
		records, err = h.store.ListRecordsByPerson(p.ID, category)
	} else {
		records, err = h.store.ListRecords(category)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	// 摘要:把 last_run 的 body/headers/target_url/method 清空,大接口不浪费 list 带宽
	// (用户在「查看接口返回值」时单独调 GET /api/records/{id}/last-run 拿详情)。
	for i := range records {
		summarizeLastRun(records[i].LastRun)
	}
	writeJSON(w, http.StatusOK, records)
}

// GetRecordByID 返回单条记录:GET /api/records/{id}
//
// 用途:列表页收到 WS「某条变更」事件后,只精准拉这一条做原位替换,
// 避免每次变更都全量拉整张列表。返回的 last_run 同样是摘要(与列表一致)。
func (h *Handler) GetRecordByID(w http.ResponseWriter, r *http.Request) {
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
	summarizeLastRun(rec.LastRun)
	writeJSON(w, http.StatusOK, rec)
}

// CreateRecord 新增记录:POST /api/records
// body 为完整的 Record(见 store.Record;按 category 决定哪些字段有效)。
func (h *Handler) CreateRecord(w http.ResponseWriter, r *http.Request) {
	var rec store.Record
	if !readJSON(w, r, &rec) {
		return
	}
	created, err := h.store.CreateRecord(&rec)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	summarizeLastRun(created.LastRun)
	h.broadcastRecordChange(created.ID, "create")
	writeJSON(w, http.StatusCreated, created)
}

// UpdateRecord 局部更新记录:PATCH /api/records/{id}
//
// 实现:先取出现有记录,再把请求体 JSON 中出现的字段覆盖上去
// (JSON 里没出现的字段保持原值),最后整条保存。
// 因此既能用来改状态(只传 {"status":"fixed"}),也能用来整条编辑。
func (h *Handler) UpdateRecord(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	existing, err := h.store.GetRecord(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if existing == nil {
		writeError(w, http.StatusNotFound, "记录不存在")
		return
	}

	// 把请求体的字段解码并覆盖到 existing 上(只覆盖出现的字段)。
	if !readJSON(w, r, existing) {
		return
	}
	existing.ID = id // 防止请求体里的 id 串改

	if err := h.store.UpdateRecord(existing); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	summarizeLastRun(existing.LastRun)
	h.broadcastRecordChange(id, "update")
	writeJSON(w, http.StatusOK, existing)
}

// DeleteRecord 删除记录:DELETE /api/records/{id}
func (h *Handler) DeleteRecord(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := h.store.DeleteRecord(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.broadcastRecordChange(id, "delete")
	w.WriteHeader(http.StatusNoContent)
}

// GetLastRun 返回某条 record 最近一次「测试运行」的完整结果(含 body / headers):
// GET /api/records/{id}/last-run
//
// list 端点只返回 last_run 摘要(没 body/headers,大接口不浪费带宽),
// 用户点「查看接口返回值」时单独调这个端点拉详情。
func (h *Handler) GetLastRun(w http.ResponseWriter, r *http.Request) {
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
	if rec.LastRun == nil {
		writeError(w, http.StatusNotFound, "该记录还没跑过测试运行")
		return
	}
	writeJSON(w, http.StatusOK, rec.LastRun)
}

// summarizeLastRun 把 last_run 的「重字段」(body/headers/target_url/method)清空,
// 留下 status/ok/duration_ms/error/run_at 作为摘要返回。
// 必须在 writeJSON 前对每条 record 调一次(store 层的 RunResult 是全字段读出来的)。
func summarizeLastRun(rr *store.RunResult) {
	if rr == nil {
		return
	}
	rr.Body = ""
	rr.Headers = nil
	rr.TargetURL = ""
	rr.Method = ""
	rr.StatusText = ""
}
