/**
 * 时间 / 文本格式化小工具。
 */

/**
 * 把 ISO 时间戳格式化为「X 分钟前」「X 小时前」「X 天前」等相对时间。
 * - 不超过 60s:刚刚
 * - 不超过 60m:X 分钟前
 * - 不超过 24h:X 小时前
 * - 否则:YYYY-MM-DD HH:mm
 */
export function formatRelativeTime(iso: string): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const diff = Date.now() - t;
  if (diff < 0) return formatDateTime(iso);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "刚刚";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} 天前`;
  return formatDateTime(iso);
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 聊天气泡时间戳:
 * - 当天:HH:mm
 * - 今年内的其它日子:MM-DD HH:mm
 * - 跨年:YYYY-MM-DD HH:mm
 * 解决「几天前的留言只看到时分,分不清是哪天」。
 */
export function formatChatTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  const now = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return hm;
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
  if (d.getFullYear() === now.getFullYear()) return md;
  return `${d.getFullYear()}-${md}`;
}

/** 简单截断文本,超过 max 加 … */
export function truncate(text: string, max: number): string {
  if (!text) return "";
  if (text.length <= max) return text;
  return text.slice(0, max) + "…";
}

/**
 * 根据 method + url 拼一个默认标题(用于用户没填 title 时的兜底)。
 * 例:"GET /api/orders/{id}";URL 超过 30 字符截断。
 * 缺失类型没有 method/url,传 missing_name。
 */
export function buildDefaultTitle(method: string, url: string): string {
  const m = (method || "GET").toUpperCase();
  const u = (url || "").trim();
  if (!u) return m;
  return truncate(`${m} ${u}`, 40);
}
