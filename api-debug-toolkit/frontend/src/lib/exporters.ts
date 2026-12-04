/**
 * 把一条「接口报错」记录导出成常见的请求格式,方便后端同学直接粘到工具里复现。
 * 支持:cURL / fetch(JS) / Postman(collection item JSON)/ HTTPie / 纯 URL。
 *
 * URL 处理:保留记录里登记的 url(可能是相对路径或带 host),并拼上启用的 query。
 * Body:raw 模式用 body_raw;kv 模式拼成 form-urlencoded(key=value&...)。
 * Header:只导出 enabled 的行。
 */
import type { KV, Record as ApiRecord } from "@/types";

export type ExportFormat = "curl" | "fetch" | "postman" | "httpie" | "url";

export const EXPORT_FORMATS: { value: ExportFormat; label: string }[] = [
  { value: "curl", label: "cURL" },
  { value: "fetch", label: "fetch (JS)" },
  { value: "postman", label: "Postman (JSON)" },
  { value: "httpie", label: "HTTPie" },
  { value: "url", label: "纯 URL" },
];

function enabled(kvs: KV[]): KV[] {
  return (kvs ?? []).filter((kv) => kv.enabled && kv.key);
}

/** 拼出含 query 的完整 URL(相对/绝对都按原样,只追加 query)。 */
export function fullUrl(record: ApiRecord): string {
  const qs = enabled(record.query)
    .map((q) => `${encodeURIComponent(q.key)}=${encodeURIComponent(q.value)}`)
    .join("&");
  const base = record.url || "";
  if (!qs) return base;
  return base.includes("?") ? `${base}&${qs}` : `${base}?${qs}`;
}

/** body 字符串(raw 原样;kv → form-urlencoded)。返回 "" 表示无 body。 */
function bodyString(record: ApiRecord): string {
  if (record.body_mode === "kv") {
    return enabled(record.body_params)
      .map((kv) => `${encodeURIComponent(kv.key)}=${encodeURIComponent(kv.value)}`)
      .join("&");
  }
  return (record.body_raw ?? "").trim();
}

function bodyContentType(record: ApiRecord): string | null {
  if (record.body_mode === "kv") return "application/x-www-form-urlencoded";
  const raw = (record.body_raw ?? "").trim();
  if (!raw) return null;
  // 粗略判断 JSON
  if (raw.startsWith("{") || raw.startsWith("[")) return "application/json";
  return null;
}

export function toCurl(record: ApiRecord): string {
  const url = fullUrl(record);
  const parts = [`curl -X ${record.method} '${url}'`];
  for (const h of enabled(record.headers)) {
    parts.push(`  -H '${h.key}: ${h.value}'`);
  }
  const ct = bodyContentType(record);
  if (ct && !enabled(record.headers).some((h) => h.key.toLowerCase() === "content-type")) {
    parts.push(`  -H 'Content-Type: ${ct}'`);
  }
  const body = bodyString(record);
  if (body) {
    parts.push(`  --data '${body.replace(/'/g, "'\\''")}'`);
  }
  return parts.join(" \\\n");
}

export function toFetch(record: ApiRecord): string {
  const url = fullUrl(record);
  const headers: globalThis.Record<string, string> = {};
  for (const h of enabled(record.headers)) headers[h.key] = h.value;
  const ct = bodyContentType(record);
  if (ct && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
    headers["Content-Type"] = ct;
  }
  const body = bodyString(record);
  const init: { method: string; headers: typeof headers; body?: string } = {
    method: record.method,
    headers,
  };
  if (body) init.body = body;
  return `fetch(${JSON.stringify(url)}, ${JSON.stringify(init, null, 2)});`;
}

export function toHttpie(record: ApiRecord): string {
  const url = fullUrl(record);
  const parts = [`http ${record.method} '${url}'`];
  for (const h of enabled(record.headers)) {
    parts.push(`${h.key}:'${h.value}'`);
  }
  if (record.body_mode === "kv") {
    for (const kv of enabled(record.body_params)) {
      parts.push(`${kv.key}='${kv.value}'`);
    }
  } else {
    const raw = (record.body_raw ?? "").trim();
    if (raw) parts.push(`<<< '${raw.replace(/'/g, "'\\''")}'`);
  }
  return parts.join(" ");
}

export function toPostman(record: ApiRecord): string {
  const body = bodyString(record);
  const item = {
    name: record.title || record.url || "接口报错",
    request: {
      method: record.method,
      header: enabled(record.headers).map((h) => ({ key: h.key, value: h.value })),
      url: {
        raw: fullUrl(record),
        path: (record.url || "").split("?")[0].split("/").filter(Boolean),
        query: enabled(record.query).map((q) => ({ key: q.key, value: q.value })),
      },
      ...(body
        ? {
            body:
              record.body_mode === "kv"
                ? {
                    mode: "urlencoded",
                    urlencoded: enabled(record.body_params).map((kv) => ({ key: kv.key, value: kv.value })),
                  }
                : { mode: "raw", raw: record.body_raw ?? "" },
          }
        : {}),
    },
  };
  return JSON.stringify(item, null, 2);
}

export function exportRecord(record: ApiRecord, format: ExportFormat): string {
  switch (format) {
    case "curl":
      return toCurl(record);
    case "fetch":
      return toFetch(record);
    case "postman":
      return toPostman(record);
    case "httpie":
      return toHttpie(record);
    case "url":
      return fullUrl(record);
    default:
      return fullUrl(record);
  }
}
