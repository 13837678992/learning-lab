package api

import "net/http"

// GetSettings 返回全局设置:GET /api/settings → {frontend_ip, header_param_name, login_api, token_path, token_prefix, swagger_path}
func (h *Handler) GetSettings(w http.ResponseWriter, _ *http.Request) {
	ip, err := h.store.GetFrontendIP()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	headerParam, err := h.store.GetHeaderParamName()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	loginAPI, err := h.store.GetLoginAPI()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	tokenPath, err := h.store.GetTokenPath()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	tokenPrefix, err := h.store.GetTokenPrefix()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	swaggerPath, err := h.store.GetSwaggerPath()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"frontend_ip":       ip,
		"header_param_name": headerParam,
		"login_api":         loginAPI,
		"token_path":        tokenPath,
		"token_prefix":      tokenPrefix,
		"swagger_path":      swaggerPath,
	})
}

// UpdateSettings 更新全局设置:PUT /api/settings
// body: {frontend_ip, header_param_name, login_api, token_path, token_prefix, swagger_path}
func (h *Handler) UpdateSettings(w http.ResponseWriter, r *http.Request) {
	var in struct {
		FrontendIP      string `json:"frontend_ip"`
		HeaderParamName string `json:"header_param_name"`
		LoginAPI        string `json:"login_api"`
		TokenPath       string `json:"token_path"`
		TokenPrefix     string `json:"token_prefix"`
		SwaggerPath     string `json:"swagger_path"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if err := h.store.SetFrontendIP(in.FrontendIP); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := h.store.SetHeaderParamName(in.HeaderParamName); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := h.store.SetLoginAPI(in.LoginAPI); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := h.store.SetTokenPath(in.TokenPath); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := h.store.SetTokenPrefix(in.TokenPrefix); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := h.store.SetSwaggerPath(in.SwaggerPath); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"frontend_ip":       in.FrontendIP,
		"header_param_name": in.HeaderParamName,
		"login_api":         in.LoginAPI,
		"token_path":        in.TokenPath,
		"token_prefix":      in.TokenPrefix,
		"swagger_path":      in.SwaggerPath,
	})
}
