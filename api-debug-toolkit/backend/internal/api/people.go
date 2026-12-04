package api

import "net/http"

// ListPeople 返回全部人员:GET /api/people
func (h *Handler) ListPeople(w http.ResponseWriter, _ *http.Request) {
	people, err := h.store.ListPeople()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, people)
}

// CreatePerson 新增人员:POST /api/people  body: {name, ip, code}
func (h *Handler) CreatePerson(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string `json:"name"`
		IP   string `json:"ip"`
		Code string `json:"code"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	p, err := h.store.CreatePerson(in.Name, in.IP, in.Code)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

// DeletePerson 删除人员:DELETE /api/people/{id}
func (h *Handler) DeletePerson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := h.store.DeletePerson(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// UpdatePerson 局部更新人员:PATCH /api/people/{id}
// body 可含 name / ip / code 三者任一(只更新出现的字段);nil 表示不改。
// 校验规则同 CreatePerson(name/ip/code 非空、code 唯一)。
func (h *Handler) UpdatePerson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var in struct {
		Name *string `json:"name"`
		IP   *string `json:"ip"`
		Code *string `json:"code"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	p, err := h.store.UpdatePerson(id, in.Name, in.IP, in.Code)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, p)
}
