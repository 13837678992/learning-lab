// Package parser 把用户从浏览器 F12「网络」面板复制出来的请求字符串,
// 解析成结构化字段(方法/URL/query/headers/body),供前端「粘贴解析」自动回填。
//
// 支持三种常见来源,自动识别:
//   - fetch:Chrome「Copy as fetch」/「Copy as fetch (Node.js)」生成的 JS 片段(默认);
//   - curl: 「Copy as cURL」生成的命令行;
//   - url:  纯 URL 字符串。
//
// 解析结果复用 store.KV 结构,便于 API 层直接落库。
package parser

import (
	"encoding/json"
	"fmt"
	"net/url"
	"sort"
	"strings"

	"devtool/internal/store"
)

// Parsed 是解析输出。Format 记录识别到的来源类型,方便前端提示。
type Parsed struct {
	Format     string     `json:"format"` // "fetch" | "curl" | "url"
	Method     string     `json:"method"`
	URL        string     `json:"url"` // 仅 scheme+host+path,query 已拆到 Query
	Query      []store.KV `json:"query"`
	Headers    []store.KV `json:"headers"`
	BodyMode   string     `json:"body_mode"` // "raw" | "kv"
	BodyRaw    string     `json:"body_raw"`
	BodyParams []store.KV `json:"body_params"`
}

// Parse 是入口:识别格式后分派到对应解析函数。
func Parse(text string) (*Parsed, error) {
	t := strings.TrimSpace(text)
	if t == "" {
		return nil, fmt.Errorf("内容为空")
	}

	switch detectFormat(t) {
	case "curl":
		return parseCurl(t)
	case "fetch":
		return parseFetch(t)
	default:
		return parseURL(t)
	}
}

// detectFormat 粗略判断来源类型。
func detectFormat(t string) string {
	lower := strings.ToLower(t)
	switch {
	case strings.HasPrefix(lower, "curl"):
		return "curl"
	case strings.Contains(lower, "fetch("):
		return "fetch"
	default:
		return "url"
	}
}

// ───────────────────────── URL ─────────────────────────

// parseURL 解析纯 URL,拆出 query。
func parseURL(raw string) (*Parsed, error) {
	base, query, err := splitURL(raw)
	if err != nil {
		return nil, err
	}
	return &Parsed{
		Format:   "url",
		Method:   "GET",
		URL:      base,
		Query:    query,
		Headers:  []store.KV{},
		BodyMode: "raw",
	}, nil
}

// splitURL 把一个 URL 拆成「不含 query 的 base」+「query 的 KV 列表」。
// base 保留 scheme+host+path(可能只是 path),query 顺序保持原样。
func splitURL(raw string) (string, []store.KV, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return "", nil, fmt.Errorf("URL 解析失败: %w", err)
	}

	kvs := make([]store.KV, 0)
	// 用 RawQuery 手动按出现顺序拆,避免 url.Values(map)打乱顺序。
	if u.RawQuery != "" {
		for _, pair := range strings.Split(u.RawQuery, "&") {
			if pair == "" {
				continue
			}
			k, v, _ := strings.Cut(pair, "=")
			dk, _ := url.QueryUnescape(k)
			dv, _ := url.QueryUnescape(v)
			kvs = append(kvs, store.KV{Key: dk, Value: dv, Enabled: true})
		}
	}

	u.RawQuery = ""
	u.Fragment = ""
	return u.String(), kvs, nil
}

// ───────────────────────── fetch ─────────────────────────

// parseFetch 解析 Chrome「Copy as fetch」片段。
// 形如:fetch("URL", { "headers": {...}, "body": "...", "method": "POST" });
func parseFetch(text string) (*Parsed, error) {
	// 1) 提取第一个字符串字面量作为 URL。
	rawURL, after, ok := firstJSString(text)
	if !ok {
		return nil, fmt.Errorf("未能从 fetch 中识别出 URL")
	}

	p := &Parsed{Format: "fetch", Method: "GET", Headers: []store.KV{}, BodyMode: "raw"}

	base, query, err := splitURL(rawURL)
	if err != nil {
		return nil, err
	}
	p.URL, p.Query = base, query

	// 2) 提取 URL 之后的 options 对象 {...} 并按 JSON 解析。
	if objStr, ok := firstBraceObject(after); ok {
		var opts struct {
			Method  string            `json:"method"`
			Headers map[string]string `json:"headers"`
			Body    *string           `json:"body"`
		}
		if err := json.Unmarshal([]byte(objStr), &opts); err == nil {
			if opts.Method != "" {
				p.Method = strings.ToUpper(opts.Method)
			}
			p.Headers = mapToKV(opts.Headers)
			if opts.Body != nil && *opts.Body != "" {
				p.BodyMode, p.BodyRaw, p.BodyParams = detectBody(*opts.Body)
				if p.Method == "GET" { // 有 body 时方法多半不是 GET
					p.Method = "POST"
				}
			}
		}
	}
	return p, nil
}

// ───────────────────────── curl ─────────────────────────

// parseCurl 解析「Copy as cURL」命令。
func parseCurl(text string) (*Parsed, error) {
	tokens := tokenizeShell(stripLineContinuations(text))

	p := &Parsed{Format: "curl", Method: "", Headers: []store.KV{}, BodyMode: "raw"}
	var rawURL, body string

	for i := 0; i < len(tokens); i++ {
		tok := tokens[i]
		next := func() string { // 取下一个 token 作为当前 flag 的值
			if i+1 < len(tokens) {
				i++
				return tokens[i]
			}
			return ""
		}
		switch {
		case tok == "curl":
			// 跳过命令名
		case tok == "-X" || tok == "--request":
			p.Method = strings.ToUpper(next())
		case tok == "-H" || tok == "--header":
			k, v, found := strings.Cut(next(), ":")
			if found {
				p.Headers = append(p.Headers, store.KV{
					Key: strings.TrimSpace(k), Value: strings.TrimSpace(v), Enabled: true,
				})
			}
		case tok == "-d" || tok == "--data" || tok == "--data-raw" ||
			tok == "--data-binary" || tok == "--data-ascii":
			body = next()
		case tok == "-b" || tok == "--cookie":
			p.Headers = append(p.Headers, store.KV{Key: "Cookie", Value: next(), Enabled: true})
		case tok == "-A" || tok == "--user-agent":
			p.Headers = append(p.Headers, store.KV{Key: "User-Agent", Value: next(), Enabled: true})
		case tok == "-e" || tok == "--referer":
			p.Headers = append(p.Headers, store.KV{Key: "Referer", Value: next(), Enabled: true})
		case tok == "--url":
			rawURL = next()
		case strings.HasPrefix(tok, "-"):
			// 其余开关(-L、-s、-k、--compressed 等)不带值,忽略。
		default:
			if rawURL == "" {
				rawURL = tok
			}
		}
	}

	if rawURL == "" {
		return nil, fmt.Errorf("未能从 curl 中识别出 URL")
	}
	base, query, err := splitURL(rawURL)
	if err != nil {
		return nil, err
	}
	p.URL, p.Query = base, query

	if body != "" {
		p.BodyMode, p.BodyRaw, p.BodyParams = detectBody(body)
	}
	if p.Method == "" {
		if body != "" {
			p.Method = "POST"
		} else {
			p.Method = "GET"
		}
	}
	return p, nil
}

// ───────────────────────── 公共小工具 ─────────────────────────

// mapToKV 把 header map 转成按 key 排序的 KV 列表(map 无序,排序保证稳定输出)。
func mapToKV(m map[string]string) []store.KV {
	out := make([]store.KV, 0, len(m))
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		out = append(out, store.KV{Key: k, Value: m[k], Enabled: true})
	}
	return out
}

// detectBody 推断 body 形态:
//   - JSON(对象/数组)→ raw 模式,原文放 BodyRaw;
//   - 表单 application/x-www-form-urlencoded(a=1&b=2)→ kv 模式,拆成 BodyParams;
//   - 其余 → raw 模式。
func detectBody(body string) (mode, raw string, kv []store.KV) {
	trimmed := strings.TrimSpace(body)
	if trimmed == "" {
		return "raw", "", nil
	}
	// JSON?
	if strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[") {
		var js any
		if json.Unmarshal([]byte(trimmed), &js) == nil {
			return "raw", trimmed, nil
		}
	}
	// 表单?(含 = 且不含空白/换行,形如 a=1&b=2)
	if strings.Contains(trimmed, "=") && !strings.ContainsAny(trimmed, " \n\t") {
		pairs := strings.Split(trimmed, "&")
		out := make([]store.KV, 0, len(pairs))
		for _, pair := range pairs {
			k, v, _ := strings.Cut(pair, "=")
			dk, _ := url.QueryUnescape(k)
			dv, _ := url.QueryUnescape(v)
			out = append(out, store.KV{Key: dk, Value: dv, Enabled: true})
		}
		return "kv", "", out
	}
	return "raw", trimmed, nil
}

// firstJSString 提取字符串里第一个 JS 字符串字面量(支持单/双引号),
// 返回其内容、该字面量之后的剩余文本、是否成功。会处理反斜杠转义。
func firstJSString(s string) (content, rest string, ok bool) {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c == '"' || c == '\'' {
			quote := c
			var sb strings.Builder
			for j := i + 1; j < len(s); j++ {
				ch := s[j]
				if ch == '\\' && j+1 < len(s) {
					// 保留转义后的字符(\" \' \\ 等)。
					sb.WriteByte(s[j+1])
					j++
					continue
				}
				if ch == quote {
					return sb.String(), s[j+1:], true
				}
				sb.WriteByte(ch)
			}
			return "", "", false // 未闭合
		}
	}
	return "", "", false
}

// firstBraceObject 从文本中提取第一个完整的 {...} 对象(含嵌套),
// 能正确跳过字符串内部的花括号。返回对象文本(含首尾大括号)与是否成功。
func firstBraceObject(s string) (string, bool) {
	start := strings.IndexByte(s, '{')
	if start < 0 {
		return "", false
	}
	depth := 0
	inStr := false
	var strQuote byte
	for i := start; i < len(s); i++ {
		c := s[i]
		if inStr {
			if c == '\\' {
				i++ // 跳过转义字符
				continue
			}
			if c == strQuote {
				inStr = false
			}
			continue
		}
		switch c {
		case '"', '\'':
			inStr = true
			strQuote = c
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return s[start : i+1], true
			}
		}
	}
	return "", false
}

// stripLineContinuations 去掉 shell 行续写(反斜杠 + 换行),把多行 curl 拼成一行。
func stripLineContinuations(s string) string {
	s = strings.ReplaceAll(s, "\\\r\n", " ")
	s = strings.ReplaceAll(s, "\\\n", " ")
	return s
}

// tokenizeShell 按 shell 规则分词:空白分隔,单/双引号内空白不分割,处理反斜杠转义。
func tokenizeShell(s string) []string {
	var tokens []string
	var cur strings.Builder
	inToken := false
	var quote byte // 0 表示不在引号内

	flush := func() {
		if inToken {
			tokens = append(tokens, cur.String())
			cur.Reset()
			inToken = false
		}
	}

	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case quote != 0:
			if c == '\\' && quote == '"' && i+1 < len(s) {
				cur.WriteByte(s[i+1]) // 双引号内支持转义
				i++
			} else if c == quote {
				quote = 0
			} else {
				cur.WriteByte(c)
			}
		case c == '\'' || c == '"':
			quote = c
			inToken = true
		case c == '\\' && i+1 < len(s):
			cur.WriteByte(s[i+1])
			i++
			inToken = true
		case c == ' ' || c == '\t' || c == '\n' || c == '\r':
			flush()
		default:
			cur.WriteByte(c)
			inToken = true
		}
	}
	flush()
	return tokens
}
