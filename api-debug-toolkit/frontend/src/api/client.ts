/**
 * 统一的后端接口请求封装。
 *
 * 设计要点:
 *  - 走相对路径 "/api/..."。前端由后端同源提供,请求自动指向同域同端口,
 *    天然无跨域(无需配置 CORS / baseURL)。
 *  - 底层 request() 统一处理 JSON 解析与 HTTP 错误;业务函数只关心数据。
 *
 * 扩展:新增接口照下方模式补一个函数即可。
 */

import type {
  NewRecord,
  ParsedRequest,
  Person,
  DirectoryList,
  NginxStatus,
  ProxyConfigCheck,
  ProxyConfigPreview,
  ProxyDefaultService,
  ProxyLogPage,
  ProxyOverview,
  ProxyPerson,
  ProxyPortCheck,
  ProxyService,
  ProxyServiceMetric,
  ProxyStats,
  Record,
  RunResult,
  Settings,
} from "@/types";

/** 后端接口统一前缀,与后端路由约定一致。 */
const API_BASE = "/api";

/** 携带 HTTP 状态码的接口错误。 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** 底层请求:发请求 → 校验状态 → 解析 JSON。 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });

  if (!res.ok) {
    // 后端错误统一形如 { "error": "..." };读不到就用状态码兜底。
    let msg = `请求失败 (HTTP ${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      /* 忽略非 JSON 错误体 */
    }
    throw new ApiError(res.status, msg);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const apiGet = <T>(path: string) => request<T>(path, { method: "GET" });
const apiPost = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const apiPut = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) });
const apiPatch = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "PATCH", body: body === undefined ? undefined : JSON.stringify(body) });
const apiDelete = (path: string) => request<void>(path, { method: "DELETE" });

/* ───────────────────────── 健康检查 ───────────────────────── */

export interface HealthResponse {
  status: string;
  time: string;
}
export const getHealth = () => apiGet<HealthResponse>("/health");

/* ───────────────────────── 人员 ───────────────────────── */

export const listPeople = () => apiGet<Person[]>("/people");
export const createPerson = (name: string, ip: string, code: string) =>
  apiPost<Person>("/people", { name, ip, code });
export const deletePerson = (id: number) => apiDelete(`/people/${id}`);
/** 局部更新:任一字段为 undefined 表示不改 */
export const updatePerson = (
  id: number,
  patch: { name?: string; ip?: string; code?: string },
) => apiPatch<Person>(`/people/${id}`, patch);

/* ───────────────────────── 设置 ───────────────────────── */

export const getSettings = () => apiGet<Settings>("/settings");
export const updateSettings = (
  frontend_ip: string,
  header_param_name: string,
  login_api: string,
  token_path: string,
  token_prefix: string,
  swagger_path: string,
) => apiPut<Settings>("/settings", { frontend_ip, header_param_name, login_api, token_path, token_prefix, swagger_path });

/* ───────────────────────── 前端代理管理 ───────────────────────── */

export const getProxyOverview = () => apiGet<ProxyOverview>("/proxy/overview");

export const listProxyPeople = () => apiGet<ProxyPerson[]>("/proxy/people");
export const createProxyPerson = (name: string, target_url: string, remark: string) =>
  apiPost<ProxyPerson>("/proxy/people", { name, target_url, remark });
export const updateProxyPerson = (
  id: number,
  patch: { name?: string; target_url?: string; remark?: string },
) => apiPatch<ProxyPerson>(`/proxy/people/${id}`, patch);
export const deleteProxyPerson = (id: number) => apiDelete(`/proxy/people/${id}`);

export const listProxyServices = () => apiGet<ProxyService[]>("/proxy/services");
export const createProxyService = (svc: {
  name: string;
  listen_port: number;
  path_prefix: string;
  forward_path: string;
  target_url: string;
  selected_person_id?: number | null;
  static_root: string;
  enabled: boolean;
}) => apiPost<ProxyService>("/proxy/services", svc);
export const updateProxyService = (
  id: number,
  patch: Partial<{
    name: string;
    listen_port: number;
    path_prefix: string;
    forward_path: string;
    target_url: string;
    selected_person_id: number | null;
    static_root: string;
    enabled: boolean;
  }>,
) => apiPatch<ProxyService>(`/proxy/services/${id}`, patch);
export const deleteProxyService = (id: number) => apiDelete(`/proxy/services/${id}`);

export const getNginxStatus = () => apiGet<NginxStatus>("/proxy/nginx/status");
export const startNginx = () => apiPost<NginxStatus>("/proxy/nginx/start");
export const reloadNginx = () => apiPost<NginxStatus>("/proxy/nginx/reload");
export const getNginxConfig = () => apiGet<ProxyConfigPreview>("/proxy/nginx/config");
export const testNginxConfig = () => apiPost<ProxyConfigCheck>("/proxy/nginx/test");
export const listNginxDefaultServices = () => apiGet<ProxyDefaultService[]>("/proxy/nginx/default-services");
export const checkProxyPort = (port: number, serviceId?: number | null) => {
  const q = new URLSearchParams({ port: String(port) });
  if (serviceId) q.set("service_id", String(serviceId));
  return apiGet<ProxyPortCheck>(`/proxy/ports/check?${q.toString()}`);
};
export const getProxyMetrics = () => apiGet<ProxyServiceMetric[]>("/proxy/metrics");
export const getProxyStats = (range = "24h") => apiGet<ProxyStats>(`/proxy/stats?range=${encodeURIComponent(range)}`);

export interface ProxyLogFilter {
  service_id?: number | null;
  offset?: number;
  limit?: number;
  since?: string;
  method?: string;
  status?: string;
  q?: string;
  person_id?: number | null;
  target_url?: string;
}

export const getProxyLogs = (filter: ProxyLogFilter = {}) => {
  const q = new URLSearchParams();
  q.set("offset", String(filter.offset ?? 0));
  q.set("limit", String(filter.limit ?? 100));
  if (filter.service_id) q.set("service_id", String(filter.service_id));
  if (filter.since) q.set("since", filter.since);
  if (filter.method) q.set("method", filter.method);
  if (filter.status) q.set("status", filter.status);
  if (filter.q) q.set("q", filter.q);
  if (filter.person_id) q.set("person_id", String(filter.person_id));
  if (filter.target_url) q.set("target_url", filter.target_url);
  return apiGet<ProxyLogPage>(`/proxy/logs?${q.toString()}`);
};

export const getProxyServiceLogs = (id: number, offset = 0, limit = 100) =>
  getProxyLogs({ service_id: id, offset, limit });

export const listDirectories = (path?: string) => {
  const q = new URLSearchParams();
  if (path) q.set("path", path);
  return apiGet<DirectoryList>(`/proxy/fs${q.toString() ? `?${q.toString()}` : ""}`);
};

/* ───────────────────────── 记录 ───────────────────────── */

/** 列表过滤:按人员工号。工号在 store.CreatePerson 已强制非空 + 唯一。 */
export interface ListRecordsFilter {
  code?: string;
}

export const listRecords = (category: "error" | "missing", filter?: ListRecordsFilter) => {
  const q = new URLSearchParams({ category });
  if (filter?.code) q.set("code", filter.code);
  return apiGet<Record[]>(`/records?${q.toString()}`);
};
export const createRecord = (rec: NewRecord) => apiPost<Record>("/records", rec);
/** 拿单条记录(带 last_run 摘要 + message_count)。列表页收到 WS 变更事件后只精准拉这一条。 */
export const getRecord = (id: number) => apiGet<Record>(`/records/${id}`);
/** 局部更新:只传要改的字段即可(如 { status: "fixed" })。 */
export const updateRecord = (id: number, patch: Partial<Record>) =>
  apiPatch<Record>(`/records/${id}`, patch);
export const deleteRecord = (id: number) => apiDelete(`/records/${id}`);

/* ───────────────────────── 解析 & 测试运行 ───────────────────────── */

/** 解析从 F12 复制的字符串(fetch / curl / url),返回结构化字段。 */
export const parseRequest = (text: string) => apiPost<ParsedRequest>("/parse", { text });

/** 后端代发请求做测试运行。结果会自动落库到 record_runs,下次 GET 列表会带在 last_run 字段里(摘要)。 */
export const runRecord = (id: number) => apiPost<RunResult>(`/records/${id}/run`);

/** 调配置的登录接口刷新 token(host 自动换成卡片对应 IP),返回新 token。前端拿到后填进 Token 行并保存。 */
export const refreshToken = (recordId: number) =>
  apiPost<{ token: string }>(`/records/${recordId}/refresh-token`);

/** 拿某条 record 最近一次「测试运行」的完整结果(含 body / headers)。
 *  list 端点只返回摘要,大接口返回不浪费带宽;打开"查看"浮窗时单独调这个。 */
export const getLastRun = (recordId: number) => apiGet<RunResult>(`/records/${recordId}/last-run`);

/* ───────────────────────── 留言 + 当前用户 ───────────────────────── */

/** 一条留言(按 record 分组)。person_id 关联 people.id。 */
export interface Message {
  id: number;
  record_id: number;
  person_id: number;
  content: string;
  /** "text" 普通文字;"image" 图片留言(字节走 imageUrl(id) 拉取,列表/广播不带字节)。 */
  kind: "text" | "image";
  /** 引用的消息 id(可空)。 */
  reply_to?: number | null;
  created_at: string;
}

/** /api/whoami 返回:用请求 IP 匹配 people.ip 找当前用户。 */
export interface Whoami {
  ip: string;
  person: Person | null;
}

/* ───────────────────────── 留言 + 当前用户 ───────────────────────── */

/** 用请求 IP 匹配 people.ip,前端用来识别"我是谁"以区分自己/他人。 */
export const getWhoami = () => apiGet<Whoami>("/whoami");

/** 列出某条 record 的所有留言(按时间正序)。 */
export const listMessages = (recordId: number) => apiGet<Message[]>(`/records/${recordId}/messages`);

/** 给某条 record 发一条留言;后端用请求 IP 自动识别发送者。replyTo 可选(引用)。 */
export const sendMessage = (recordId: number, content: string, replyTo?: number | null) =>
  apiPost<Message>(`/records/${recordId}/messages`, { content, reply_to: replyTo ?? undefined });

/**
 * 图片留言:直接 POST 原始字节(Content-Type 用 blob.type),可选引用。返回新建的 Message。
 * 不走 request() 因为那会强制 application/json;这里要发二进制。
 */
export async function uploadMessageImage(
  recordId: number,
  blob: Blob,
  replyTo?: number | null,
): Promise<Message> {
  const qs = replyTo != null ? `?reply_to=${replyTo}` : "";
  const res = await fetch(`${API_BASE}/records/${recordId}/messages/image${qs}`, {
    method: "POST",
    headers: { "Content-Type": blob.type || "image/png" },
    body: blob,
  });
  if (!res.ok) {
    let msg = `上传失败 (HTTP ${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      /* 忽略非 JSON 错误体 */
    }
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as Message;
}

/** 某条图片留言的取图 URL(给 <img> / antd Image 的 src 用)。 */
export const imageUrl = (messageId: number) => `${API_BASE}/messages/${messageId}/image`;
