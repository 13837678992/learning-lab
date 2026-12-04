package store

import (
	"database/sql"
	"errors"
)

// settings 表是一个简单的 key-value 配置存储。
// 目前只用到一个键:frontend_ip(测试运行不携带人员 IP 时使用的默认目标 IP)。
// 未来要加全局配置,直接复用 GetSetting / SetSetting 即可。

const settingFrontendIP = "frontend_ip"
const settingHeaderParam = "header_param_name"
const settingLoginAPI = "login_api"
const settingTokenPath = "token_path"
const settingTokenPrefix = "token_prefix"
const settingSwaggerPath = "swagger_path"

// GetSetting 读取配置项,不存在时返回 def。
func (s *Store) GetSetting(key, def string) (string, error) {
	var v string
	err := s.db.QueryRow(`SELECT value FROM settings WHERE key = ?`, key).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return def, nil // 不存在视为默认值
	}
	if err != nil {
		return def, err
	}
	return v, nil
}

// SetSetting 写入(或覆盖)配置项。
func (s *Store) SetSetting(key, value string) error {
	_, err := s.db.Exec(
		`INSERT INTO settings (key, value) VALUES (?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		key, value,
	)
	return err
}

// GetFrontendIP / SetFrontendIP 是 frontend_ip 的便捷封装。
func (s *Store) GetFrontendIP() (string, error) { return s.GetSetting(settingFrontendIP, "") }
func (s *Store) SetFrontendIP(ip string) error  { return s.SetSetting(settingFrontendIP, ip) }

// GetHeaderParamName / SetHeaderParamName 是「卡片快捷 Header 输入框默认参数名」的便捷封装。
// 默认 "Token"。
func (s *Store) GetHeaderParamName() (string, error) {
	return s.GetSetting(settingHeaderParam, "Token")
}
func (s *Store) SetHeaderParamName(name string) error { return s.SetSetting(settingHeaderParam, name) }

// GetLoginAPI / SetLoginAPI:自动刷新 Token 用的登录接口(从 F12 复制的 fetch 字符串)。
// 内含方法/地址/账号密码;调用时 host 会被替换成卡片对应的目标 IP。
func (s *Store) GetLoginAPI() (string, error) { return s.GetSetting(settingLoginAPI, "") }
func (s *Store) SetLoginAPI(v string) error   { return s.SetSetting(settingLoginAPI, v) }

// GetTokenPath / SetTokenPath:登录返回值里 token 字段的 dot-path(如 "data.token")。
// 留空时 RefreshToken 会尝试一组常见键。
func (s *Store) GetTokenPath() (string, error) { return s.GetSetting(settingTokenPath, "") }
func (s *Store) SetTokenPath(v string) error   { return s.SetSetting(settingTokenPath, v) }

// GetTokenPrefix / SetTokenPrefix:自动刷新 Token 后拼接的前缀。
// 例如配置 "Bearer " 则最终 Token 值为 "Bearer <actual-token>"。留空则不拼接。
func (s *Store) GetTokenPrefix() (string, error) { return s.GetSetting(settingTokenPrefix, "") }
func (s *Store) SetTokenPrefix(v string) error   { return s.SetSetting(settingTokenPrefix, v) }

func (s *Store) GetSwaggerPath() (string, error) { return s.GetSetting(settingSwaggerPath, "/api/doc.html") }
func (s *Store) SetSwaggerPath(v string) error   { return s.SetSetting(settingSwaggerPath, v) }
