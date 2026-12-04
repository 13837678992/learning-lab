/**
 * 全局共享类型定义。
 * 字段命名与后端 JSON(snake_case)保持一致,避免来回转换。
 */

/** 一行键值参数(query / header / body 表单项)。enabled=false 在测试运行时被忽略。 */
export interface KV {
  key: string;
  value: string;
  enabled: boolean;
}

/** 联调人员。ip 用于测试运行时替换目标 host(可带端口,如 192.168.1.5:8080)。
 *  code 是工号(可空),用于地址栏 ?code=xxx 快速定位某人。 */
export interface Person {
  id: number;
  name: string;
  ip: string;
  code: string;
  created_at: string;
}

/** 记录类别:接口报错 / 接口未做。 */
export type Category = "error" | "missing";

/** 记录状态生命周期:待处理 → 已修复 → 已验证。 */
export type Status = "open" | "fixed" | "verified";

/** body 编辑模式:原始文本 / 键值表单。 */
export type BodyMode = "raw" | "kv";

/** 一条登记记录。按 category 决定哪些字段有效。 */
export interface Record {
  id: number;
  category: Category;

  // ── 接口报错(error)相关 ──
  person_id: number | null;
  carry_person_ip: boolean;
  method: string;
  url: string;
  query: KV[];
  headers: KV[];
  body_mode: BodyMode;
  body_raw: string;
  body_params: KV[];
  response: string;
  preview: string;

  // ── 接口未做(missing)相关 ──
  missing_name: string;

  // ── 通用 ──
  title: string;
  status: Status;
  created_at: string;
  updated_at: string;

  /** 该记录最近一次「测试运行」结果摘要(后端 list 端点只塞状态/duration/error,
   *  不带 body/headers — 大接口返回不浪费 list 带宽);用户点查看时单独 GET 详情。 */
  last_run: LastRunSummary | null;

  /** 该记录的留言总数(后端子查询统计)。前端用「总数 − 本地已读条数」算未读角标;
   *  留言不支持删除,总数单调递增,差值即未读数。 */
  message_count: number;
}

/** 新建记录时的输入(不含后端生成的 id / 时间戳 / last_run / message_count)。 */
export type NewRecord = Omit<Record, "id" | "created_at" | "updated_at" | "last_run" | "message_count">;

/** 全局设置。 */
export interface Settings {
  frontend_ip: string;
  /** 卡片快捷 Header 输入框默认参数名(一般是 Token,前缀可能不同),也是新增表单默认显示的 header。 */
  header_param_name: string;
  /** 自动刷新 Token 的登录接口(F12 复制的 fetch 字符串;调用时 host 换成卡片对应 IP)。 */
  login_api: string;
  /** 登录返回值里 token 字段的 dot-path(如 "data.token");留空则尝试常见路径。 */
  token_path: string;
  /** 自动刷新 Token 后拼接的前缀(如 "Bearer ");留空则不拼接。 */
  token_prefix: string;
  /** Swagger 文档路径(如 "/swagger");默认 "/swagger"。 */
  swagger_path: string;
}

/** 前端代理页的人员。注意:这套人员与联调登记的 Person 完全独立。 */
export interface ProxyPerson {
  id: number;
  name: string;
  target_url: string;
  remark: string;
  created_at: string;
  updated_at: string;
}

/** Nginx 中的一条 server/service 配置。 */
export interface ProxyService {
  id: number;
  name: string;
  listen_port: number;
  path_prefix: string;
  forward_path: string;
  target_url: string;
  selected_person_id: number | null;
  static_root: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

/** DevTool 管理的 Nginx 运行状态。 */
export interface NginxStatus {
  running: boolean;
  pid: number;
  started_at: string;
  uptime_seconds: number;
  process_count: number;
  service_count: number;
  enabled_service_count: number;
  nginx_root: string;
  executable: string;
  config_path: string;
  message: string;
}

export interface ProxyOverview {
  people: ProxyPerson[];
  services: ProxyService[];
  nginx: NginxStatus;
  metrics: ProxyServiceMetric[];
}

export interface ProxyDefaultService {
  listen: string[];
  server_name: string;
  line: number;
  snippet: string;
}

export interface ProxyServiceMetric {
  service_id: number;
  request_count: number;
  last_access_at: string;
  avg_request_time: number;
  status_2xx: number;
  status_3xx: number;
  status_4xx: number;
  status_5xx: number;
  status_other: number;
}

export interface ProxyLogEntry {
  time: string;
  service_id: number;
  server_port: string;
  remote_addr: string;
  method: string;
  uri: string;
  status: number;
  bytes: number;
  request_time: number;
  upstream_time: string;
  upstream_addr: string;
  proxy_person_id: string;
  target_url: string;
  raw: string;
}

export interface ProxyLogPage {
  entries: ProxyLogEntry[];
  next_offset: number;
  truncated: boolean;
}

export interface ProxyStatsBucket {
  time: string;
  count: number;
}

export interface ProxyServiceStat {
  service_id: number;
  name: string;
  count: number;
}

export interface ProxyPersonStat {
  person_id: number | null;
  name: string;
  target_url: string;
  count: number;
}

export interface ProxyMethodStat {
  method: string;
  count: number;
}

export interface ProxyStatusStat {
  status: string;
  count: number;
}

export interface ProxyStats {
  total: number;
  range: string;
  buckets: ProxyStatsBucket[];
  services: ProxyServiceStat[];
  people: ProxyPersonStat[];
  methods: ProxyMethodStat[];
  statuses: ProxyStatusStat[];
}

export interface ProxyConfigPreview {
  config_path: string;
  config: string;
}

export interface ProxyConfigCheck {
  ok: boolean;
  config_path: string;
  output: string;
}

export interface ProxyPortCheck {
  port: number;
  available: boolean;
  message: string;
}

export interface DirectoryEntry {
  name: string;
  path: string;
}

export interface DirectoryList {
  path: string;
  parent: string;
  entries: DirectoryEntry[];
  roots: DirectoryEntry[];
}

/** /api/parse 的返回:从粘贴字符串解析出的结构化字段。 */
export interface ParsedRequest {
  format: "fetch" | "curl" | "url";
  method: string;
  url: string;
  query: KV[];
  headers: KV[];
  body_mode: BodyMode;
  body_raw: string;
  body_params: KV[];
}

/** 测试运行结果。 */
export interface RunResult {
  ok: boolean;
  target_url: string;
  method: string;
  status: number;
  status_text: string;
  headers: KV[];
  body: string;
  duration_ms: number;
  error: string;
  run_at?: string;
}

/**
 * 测试运行结果摘要(后端 list 端点返回,无 body/headers/target_url/method,
 * 避免大接口返回把整个 body 灌进列表响应)。
 * 用户点「查看接口返回值」时单独 GET /api/records/{id}/last-run 拿完整 RunResult。
 */
export interface LastRunSummary {
  ok: boolean;
  status: number;
  status_text: string;
  duration_ms: number;
  error: string;
  run_at?: string;
}

/** 创建一行空白 KV(默认启用)。 */
export function emptyKV(): KV {
  return { key: "", value: "", enabled: true };
}
