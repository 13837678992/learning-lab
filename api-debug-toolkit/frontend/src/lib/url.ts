/**
 * URL helpers.
 */

/**
 * 去掉 scheme + host:port,保留 path + query + hash。
 * 已经是相对路径(/foo)或根(/)?原样返回。
 * 协议相对 URL(//host/path)?原样返回(没办法判定目标 host)。
 * 解析失败(非法字符 / 异常)也原样返回。
 *
 * 例子:
 *   stripOrigin("http://192.168.1.5:8080/api/users?id=1") => "/api/users?id=1"
 *   stripOrigin("https://api.example.com/x")             => "/x"
 *   stripOrigin("/api/users")                            => "/api/users"
 *   stripOrigin("//host/path")                           => "//host/path"
 *   stripOrigin("not a url")                             => "not a url"
 */
export function stripOrigin(url: string): string {
  if (!url) return url;
  // 协议相对 URL:无法判定目标 host,原样返回
  if (url.startsWith("//")) return url;
  // 已经是相对路径
  if (url.startsWith("/")) return url;
  // 快速拒绝:包含非法字符的字符串不是合法 URL
  if (/[\s<>"{}|\\^` -]/.test(url)) return url;
  try {
    const u = new URL(url, "http://x");
    return (u.pathname || "") + (u.search || "") + (u.hash || "");
  } catch {
    return url;
  }
}

/**
 * 去掉 URL 上的 ?query(保留 path + hash)。
 *
 * 设计:接口报错表单里 URL 字段**只展示纯 URL**,query 由专门的 KV 输入框管理 —
 * 否则同一份 query 在 URL 字段和 query 字段重复出现,提交时容易"双份拼接"出错。
 *
 *   stripQuery("/api/users?id=1")              => "/api/users"
 *   stripQuery("/api/users?id=1#h")            => "/api/users#h"
 *   stripQuery("https://x.com/p?a=1")          => "https://x.com/p"
 *   stripQuery("/api/users")                   => "/api/users"
 *   stripQuery("")                             => ""
 */
export function stripQuery(url: string): string {
  if (!url) return url;
  const qi = url.indexOf("?");
  if (qi < 0) return url;
  const hi = url.indexOf("#", qi);
  if (hi < 0) return url.slice(0, qi);
  return url.slice(0, qi) + url.slice(hi);
}

/**
 * 从一个 IP / host 串里提取纯 host(去 scheme、路径、端口),用于「我是不是前端」的比较。
 * 前端 IP 配置可能带 scheme/端口(http://192.168.1.10:5173),而我的请求 IP 是裸 IP。
 *   ipHost("http://192.168.1.10:5173/") => "192.168.1.10"
 *   ipHost("192.168.1.10:8080")         => "192.168.1.10"
 *   ipHost("192.168.1.10")              => "192.168.1.10"
 * 只在「host 无其它冒号」(即 IPv4[:port])时剥端口,避免误伤 IPv6。
 */
export function ipHost(raw: string): string {
  let s = (raw ?? "").trim();
  if (!s) return "";
  const scheme = s.indexOf("://");
  if (scheme >= 0) s = s.slice(scheme + 3);
  s = s.split("/")[0]; // 去路径
  const m = s.match(/^(.*?):(\d+)$/);
  if (m && !m[1].includes(":")) s = m[1]; // 仅 IPv4:port 时剥端口
  return s.toLowerCase();
}
