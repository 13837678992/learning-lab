import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { App, Badge, Button, Dropdown, Input, Popconfirm, Tag, Tooltip, type MenuProps } from "antd";
import {
  CheckCircleOutlined,
  CommentOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  FileTextOutlined,
  FormOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";

import MethodPill from "@/components/MethodPill";
import PersonDropdown from "@/components/PersonDropdown";
import ActionButton from "@/components/ActionButton";
import ParameterEditModal from "@/components/ParameterEditModal";
import { ApiError, refreshToken, updateRecord } from "@/api/client";
import type { LastRunSummary, Person, Record as ApiRecord, Status } from "@/types";
import type { FloatOrigin } from "@/App";
import { buildDefaultTitle, formatRelativeTime } from "@/lib/format";
import { EXPORT_FORMATS, exportRecord, type ExportFormat } from "@/lib/exporters";
import { stripQuery } from "@/lib/url";

/**
 * RecordCard —— 卡片(v4):
 *  - 顶部一行:状态 Tag + MethodPill + 动作按钮(运行 / 返回值 / 复制)
 *  - 标题(可选)
 *  - URL + query 一行(复制按钮)
 *  - 快捷 Header 输入框(配置的参数名,如 Token;失焦/回车自动保存)
 *  - Body 一行(复制按钮)
 *  - 底部:人员 + 单个状态推进按钮 + 编辑 + 删除
 */
interface RecordCardProps {
  record: ApiRecord;
  people: Person[];
  /** 配置的默认 Header 参数名(如 Token) */
  headerParamName: string;
  /** 该记录最近一次测试运行的摘要(没 body/headers,只用来判断"跑过没") */
  lastRun: LastRunSummary | null;
  /** 留言未读数(>0 时在「留言」按钮上显示角标) */
  unread: number;
  /** 是否刚被 WS 精准更新过(true 时播放一次「来消息」高亮动画) */
  justUpdated: boolean;
  onStatusChange: (id: number, status: Status) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onUpdatePerson: (id: number, personId: number | null) => Promise<void>;
  onQuickSaveHeader: (record: ApiRecord, value: string) => Promise<void>;
  onRunTest: (record: ApiRecord) => void | Promise<void>;
  onOpenRunResult: (r: ApiRecord) => void;
  onOpenEdit: (r: ApiRecord) => void;
  /** 打开全局留言浮窗(全站唯一,不会同时开多个);origin 为触发按钮位置,做开窗动画 */
  onOpenMessage: (r: ApiRecord, origin?: FloatOrigin) => void;
  /** 标题保存成功后父组件 reload 列表 */
  reload: () => Promise<void>;
}

const STATUS_TAG: { [k in Status]: { color: string; text: string; cls?: string } } = {
  open: { color: "default", text: "待处理" },
  fixed: { color: "gold", text: "已修复", cls: "status-tag-amber" },
  verified: { color: "green", text: "已验证", cls: "status-tag-green" },
};

export default function RecordCard({
  record,
  people,
  headerParamName,
  lastRun,
  unread,
  justUpdated,
  onStatusChange,
  onDelete,
  onUpdatePerson,
  onQuickSaveHeader,
  onRunTest,
  onOpenRunResult,
  onOpenEdit,
  onOpenMessage,
  reload,
}: RecordCardProps) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const [pulsing, setPulsing] = useState(false);
  const [personBusy, setPersonBusy] = useState(false);
  // 标题编辑 state
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [titleSaving, setTitleSaving] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);

  // 「显示用状态」:正常跟随 record.status;但当状态推进按钮正在播放对勾动画时,
  // 先冻结显示(animatingRef),等对勾播完再采纳新状态,避免按钮在打勾途中被切走。
  const [displayStatus, setDisplayStatus] = useState<Status>(record.status);
  const animatingRef = useRef(false);
  useEffect(() => {
    if (!animatingRef.current) setDisplayStatus(record.status);
  }, [record.status]);

  const isError = record.category === "error";
  const st = STATUS_TAG[displayStatus] ?? STATUS_TAG.open;
  const hasRun = !!lastRun;

  // 快捷 Header 输入框:取配置参数名对应的 header 值
  const matchedHeader = (record.headers ?? []).find(
    (h) => h.key && headerParamName && h.key.toLowerCase() === headerParamName.toLowerCase(),
  );
  const [headerVal, setHeaderVal] = useState(matchedHeader?.value ?? "");
  const [headerSaving, setHeaderSaving] = useState(false);
  // Token 行有「显示态(纯文本)」/「编辑态(input)」 — 默认显示文本,点击进入编辑(参考标题模式)
  const [headerEditing, setHeaderEditing] = useState(false);
  // 自动刷新 Token 的 loading 态
  const [refreshingToken, setRefreshingToken] = useState(false);
  // 记录变化时同步输入框(例如别处编辑后 reload)
  useEffect(() => {
    setHeaderVal(matchedHeader?.value ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchedHeader?.value, record.id]);

  async function guard(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function triggerPulse() {
    setPulsing(true);
    window.setTimeout(() => setPulsing(false), 650);
  }

  // 状态推进 + 对勾动画的回调组:onAction 发起变更(冻结显示),对勾播完后(onDone)
  // 再采纳新状态并脉冲;失败则解冻并提示。供「修复 / 已验证 / 取消验证 / 重开」共用。
  function statusAction(next: Status) {
    return {
      onAction: async () => {
        animatingRef.current = true;
        await onStatusChange(record.id, next);
      },
      onDone: () => {
        animatingRef.current = false;
        setDisplayStatus(next);
        triggerPulse();
      },
      onError: (e: unknown) => {
        animatingRef.current = false;
        setDisplayStatus(record.status);
        message.error(e instanceof ApiError ? e.message : "操作失败");
      },
    };
  }

  async function handlePersonChange(pid: number | null) {
    setPersonBusy(true);
    try {
      await onUpdatePerson(record.id, pid);
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "更新人员失败");
    } finally {
      setPersonBusy(false);
    }
  }

  async function saveTitle() {
    if (!titleEditing || titleSaving) return;
    const trimmed = titleDraft.trim();
    // 空标题自动兜底(method+url),保证卡片上始终有东西
    const next = trimmed || buildDefaultTitle(record.method, record.url || record.missing_name);
    // 没变就不调 API
    if (next === (record.title || buildDefaultTitle(record.method, record.url || record.missing_name))) {
      setTitleEditing(false);
      return;
    }
    setTitleSaving(true);
    try {
      await updateRecord(record.id, { title: next });
      setTitleEditing(false);
      await reload();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "保存标题失败");
    } finally {
      setTitleSaving(false);
    }
  }

  async function saveHeader() {
    const original = matchedHeader?.value ?? "";
    if (headerVal === original) {
      setHeaderEditing(false);
      return; // 没变化不保存,但要退出编辑态
    }
    setHeaderSaving(true);
    try {
      await onQuickSaveHeader(record, headerVal);
      message.success(`${headerParamName} 已更新`);
      setHeaderEditing(false);
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "保存失败");
      setHeaderVal(original); // 回滚
    } finally {
      setHeaderSaving(false);
    }
  }

  // 自动刷新 Token:调后端登录接口拿新 token → 填进本 header 并保存(复用 onQuickSaveHeader)。
  async function handleRefreshToken() {
    if (refreshingToken) return;
    setRefreshingToken(true);
    try {
      const { token } = await refreshToken(record.id);
      await onQuickSaveHeader(record, token);
      setHeaderVal(token); // 即时反映,reload 回来也是这个值
      message.success(`${headerParamName} 已自动刷新`);
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "刷新 Token 失败");
    } finally {
      setRefreshingToken(false);
    }
  }

  function handleOpenResult() {
    if (!hasRun) {
      message.warning("该记录还没跑过,先点「测试运行」");
      return;
    }
    onOpenRunResult(record);
  }

  async function handleCopy(format: ExportFormat) {
    const text = exportRecord(record, format);
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else fallbackCopy(text);
      message.success(`已复制为 ${labelOf(format)}`);
    } catch {
      message.error("复制失败");
    }
  }

  const copyMenu: MenuProps = {
    items: EXPORT_FORMATS.map((f) => ({ key: f.value, label: f.label })),
    onClick: ({ key }) => handleCopy(key as ExportFormat),
  };

  // URL 行只展示「纯接口地址」(不含 query)—— query 由专门字段管理,卡片上不再拼出来。
  const displayUrl = stripQuery(record.url);
  // urlLine(URL + 启用的 query)仅供下方「复制 URL(含 query)」用,不再用于显示。
  const urlLine = buildUrlLine(record.url, record.query ?? []);
  const bodyLine = buildBodyLine(record);

  // 状态 Tag 悬浮快速切换:菜单项随当前状态变化,点了直接推进(等价于底部按钮)。
  const quickSwitch = async (next: Status) => {
    try {
      await onStatusChange(record.id, next);
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "操作失败");
    }
  };
  const statusQuickItems: MenuProps["items"] =
    displayStatus === "open"
      ? [
          { key: "fixed", label: "标记为已修复" },
          { key: "verified", label: "标记为已验证" },
        ]
      : displayStatus === "fixed"
        ? [
            { key: "verified", label: "标记为已验证" },
            { key: "open", label: "重新打开(待处理)" },
          ]
        : [
            { key: "fixed", label: "取消验证(回到已修复)" },
            { key: "open", label: "重新打开(待处理)" },
          ];

  return (
    <article className={`record-card-v2 record-card-v2--${displayStatus}${justUpdated ? " record-card--breathe" : ""}`}>
      <span className="record-card-v2__stripe" aria-hidden />

      {/* 头部:状态 + 方法 + 标题 + 人员(右) + 动作按钮(右) */}
      <header className="record-card-v2__head">
        {/* 状态 Tag:悬浮弹出快速切换菜单(等价于底部状态按钮)。带 ⌄ 提示可展开。 */}
        <Dropdown
          trigger={["hover"]}
          menu={{ items: statusQuickItems, onClick: ({ key }) => void quickSwitch(key as Status) }}
        >
          <Tag
            className={[st.cls, pulsing ? "status-tag-pulse" : ""].filter(Boolean).join(" ")}
            color={st.cls ? undefined : st.color}
            style={{ margin: 0, cursor: "pointer" }}
          >
            {st.text} <DownOutlined style={{ fontSize: 9 }} />
          </Tag>
        </Dropdown>
        {isError && <MethodPill method={record.method} />}

        {/* 标题(可点击改):第一行,MethodPill 后面,占中间剩余空间 */}
        {titleEditing ? (
          <Input
            autoFocus
            size="small"
            value={titleDraft}
            disabled={titleSaving}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => void saveTitle()}
            onPressEnter={(e) => {
              e.preventDefault();
              void saveTitle();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setTitleEditing(false);
                setTitleDraft(record.title ?? "");
              }
            }}
            maxLength={80}
            className="record-card-v2__title-input"
            style={{ flex: 1, minWidth: 120, fontSize: 13 }}
          />
        ) : (
          <Tooltip title="点击快速修改标题" placement="top">
            <div
              className="record-card-v2__title record-card-v2__title--editable"
              onClick={() => {
                setTitleDraft(record.title ?? "");
                setTitleEditing(true);
              }}
            >
              {record.title || buildDefaultTitle(record.method, record.url || record.missing_name)}
            </div>
          </Tooltip>
        )}

        {/* 人员选择框(头部最右 — 第一行结束) */}
        <div className="record-card-v2__head-person">
          <PersonDropdown people={people} value={record.person_id} onChange={handlePersonChange} disabled={personBusy} />
        </div>
      </header>

      {/* URL + query 一行 + 复制 Dropdown(URL / query / body 三选一) */}
      {isError && (
        <div className="record-card-v2__line">
          <span className="record-card-v2__line-label">URL</span>
          <code className="record-card-v2__line-text mono" title={displayUrl}>
            {displayUrl}
          </code>
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                {
                  key: "url",
                  label: "URL(含 query)",
                  onClick: () => copyText(urlLine, "URL 已复制", message),
                },
                {
                  key: "query",
                  label: "query(裸串)",
                  onClick: () =>
                    copyText(buildQueryString(record.query ?? []), "query 已复制", message),
                },
                {
                  key: "body",
                  label: "body",
                  onClick: () => copyText(buildBodyLine(record), "body 已复制", message),
                },
              ],
            }}
          >
            <Tooltip title="复制 URL / query / body">
              <Button
                type="text"
                size="small"
                icon={<CopyOutlined />}
                aria-label="复制 URL / query / body"
                className="card-line-copy-btn"
              />
            </Tooltip>
          </Dropdown>
        </div>
      )}

      {/* 快捷 Header 输入框(配置参数名,如 Token) — 默认显示文本,点击进入编辑(参考标题) */}
      {isError && headerParamName && (
        <div className="record-card-v2__line">
          <span className="record-card-v2__line-label" title={headerParamName} style={{ width: "auto", maxWidth: 90, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {headerParamName}
          </span>
          {headerEditing ? (
            <Input
              autoFocus
              size="small"
              value={headerVal}
              placeholder={`快速修改 ${headerParamName}`}
              onChange={(e) => setHeaderVal(e.target.value)}
              onBlur={saveHeader}
              onPressEnter={saveHeader}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setHeaderVal(matchedHeader?.value ?? "");
                  setHeaderEditing(false);
                }
              }}
              disabled={headerSaving}
              style={{ flex: 1, fontFamily: "var(--mono, monospace)" }}
              className="mono"
            />
          ) : (
            <Tooltip title={headerVal ? `点击修改 ${headerParamName}` : `点击设置 ${headerParamName}`}>
              <code
                className="record-card-v2__line-text mono record-card-v2__token--editable"
                title={headerVal}
                onClick={() => setHeaderEditing(true)}
              >
                {headerVal || <span style={{ color: "#94A3B8" }}>{`(未设置 ${headerParamName})`}</span>}
              </code>
            </Tooltip>
          )}
          <Tooltip title={`自动登录刷新 ${headerParamName}`}>
            <Button
              type="text"
              size="small"
              icon={<ReloadOutlined spin={refreshingToken} />}
              className="card-line-copy-btn"
              aria-label={`刷新 ${headerParamName}`}
              disabled={refreshingToken}
              onClick={handleRefreshToken}
            />
          </Tooltip>
          <Tooltip title={`复制 ${headerParamName}`}>
            <Button
              type="text"
              size="small"
              icon={<CopyOutlined />}
              className="card-line-copy-btn"
              aria-label={`复制 ${headerParamName}`}
              onClick={() => copyText(headerVal, `${headerParamName} 已复制`, message)}
            />
          </Tooltip>
        </div>
      )}

      {/* Token 自动刷新功能提示(放 Token 行下面,简述用法) */}
      {isError && headerParamName && (
        <div className="record-card-v2__hint">
          Token 失效?点上方 {headerParamName} 行的 ⟳ 自动登录刷新并保存
        </div>
      )}

      {/* Body 一行 */}
      {isError && (
        <div className="record-card-v2__line">
          <span className="record-card-v2__line-label">Body</span>
          <code className="record-card-v2__line-text mono" title={bodyLine}>
            {bodyLine || <span className="record-card-v2__line-empty">(空)</span>}
          </code>
          <Tooltip title="编辑参数">
            <Button
              type="text"
              size="small"
              icon={<FormOutlined />}
              className="card-line-copy-btn"
              aria-label="编辑参数"
              onClick={() => setParamsOpen(true)}
            />
          </Tooltip>
          <Tooltip title="复制 Body">
            <Button
              type="text"
              size="small"
              icon={<CopyOutlined />}
              className="card-line-copy-btn"
              aria-label="复制 Body"
              onClick={() => copyText(bodyLine, "Body 已复制", message)}
            />
          </Tooltip>
        </div>
      )}

      {isError && (
        <ParameterEditModal
          open={paramsOpen}
          record={record}
          onClose={() => setParamsOpen(false)}
          onSaved={async () => {
            setParamsOpen(false);
            await reload();
          }}
        />
      )}

      {/* 缺失类型:显示接口名 */}
      {!isError && record.missing_name && (
        <div className="record-card-v2__line">
          <span className="record-card-v2__line-label">接口</span>
          <code className="record-card-v2__line-text mono">{record.missing_name}</code>
        </div>
      )}

      {/* 备注(短) */}
      {record.preview && (
        <div className="record-card-v2__preview" title={record.preview}>
          {record.preview}
        </div>
      )}

      {/* 底部:所有动作按钮一行 — 运行 / 返回值 / 复制 / 状态推进 / 编辑 / 留言 / 删除 */}
      <footer className="record-card-v2__foot">
        {isError && (
          <Tooltip title="测试运行(发请求看响应)">
            <ActionButton
              size="small"
              icon={<ThunderboltOutlined />}
              mode="reset"
              className="card-icon-btn"
              aria-label="测试运行"
              onAction={async () => {
                await onRunTest(record);
              }}
              onError={(e) => message.error(e instanceof ApiError ? e.message : "运行失败")}
            />
          </Tooltip>
        )}
        {isError && (
          <Tooltip title={hasRun ? "查看上次测试运行的响应" : "请先测试运行"}>
            <Button
              size="small"
              icon={<FileTextOutlined />}
              onClick={handleOpenResult}
              disabled={!hasRun}
              className={`card-icon-btn${hasRun ? "" : " is-disabled"}`}
              aria-label="返回值"
            />
          </Tooltip>
        )}
        {isError && (
          <Dropdown menu={copyMenu} trigger={["click"]}>
            <Tooltip title="复制(fetch / curl / URL …)">
              <Button
                size="small"
                icon={<CopyOutlined />}
                className="card-icon-btn"
                aria-label="复制"
              />
            </Tooltip>
          </Dropdown>
        )}

        {/* 状态推进按钮组:用户要求保留文字(光看图标分不清动作)。
            按 displayStatus 渲染 3 套之一(AnimatePresence 单元素 key 让整组淡入淡出)。 */}
        <AnimatePresence mode="wait" initial={false}>
          {displayStatus === "open" && (
            <motion.div
              key="open"
              className="record-card-v2__status-cluster"
              initial={{ opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
            >
              <ActionButton
                size="small"
                icon={<CheckCircleOutlined />}
                mode="vanish"
                className="card-text-btn fix-nudge"
                {...statusAction("fixed")}
              >
                修复
              </ActionButton>
            </motion.div>
          )}
          {displayStatus === "fixed" && (
            <motion.div
              key="fixed"
              className="record-card-v2__status-cluster"
              initial={{ opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
            >
              <Tooltip title="重新打开(回到待处理)">
                <ActionButton
                  size="small"
                  icon={<RollbackOutlined />}
                  mode="vanish"
                  className="card-icon-btn"
                  aria-label="重新打开"
                  {...statusAction("open")}
                />
              </Tooltip>
              <ActionButton
                size="small"
                icon={<SafetyCertificateOutlined />}
                mode="vanish"
                className="card-text-btn"
                {...statusAction("verified")}
              >
                已验证
              </ActionButton>
            </motion.div>
          )}
          {displayStatus === "verified" && (
            <motion.div
              key="verified"
              className="record-card-v2__status-cluster"
              initial={{ opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
            >
              <ActionButton
                size="small"
                icon={<SafetyCertificateOutlined />}
                mode="vanish"
                className="card-text-btn"
                {...statusAction("fixed")}
              >
                取消验证
              </ActionButton>
            </motion.div>
          )}
        </AnimatePresence>

        <Tooltip title="编辑记录">
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => onOpenEdit(record)}
            className="card-icon-btn"
            aria-label="编辑"
          />
        </Tooltip>
        <Badge count={unread} size="small" overflowCount={99}>
          <Tooltip title={unread > 0 ? `留言(${unread} 条未读)` : "留言"}>
            <Button
              size="small"
              icon={<CommentOutlined />}
              className="card-icon-btn"
              aria-label="留言"
              onClick={(e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                onOpenMessage(record, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
              }}
            />
          </Tooltip>
        </Badge>
        <Popconfirm
          title="确定删除这条记录吗?"
          onConfirm={() => guard(() => onDelete(record.id))}
          okText="删除"
          cancelText="取消"
        >
          <Tooltip title="删除记录">
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              loading={busy}
              className="card-icon-btn card-icon-btn--del"
              aria-label="删除"
            />
          </Tooltip>
        </Popconfirm>
        <span className="record-card-v2__updated">{formatRelativeTime(record.created_at)}</span>
      </footer>
      {/* 修复引导小字:仅待处理时出现,呼应「修复」按钮的呼吸高亮 */}
      {displayStatus === "open" && (
        <div className="record-card-v2__hint record-card-v2__hint--fix">
          修复完成后记得点上方「修复」标记状态
        </div>
      )}
    </article>
  );
}

function labelOf(f: ExportFormat): string {
  return EXPORT_FORMATS.find((x) => x.value === f)?.label ?? f;
}

function buildUrlLine(url: string, query: { key: string; value: string; enabled: boolean }[]): string {
  const enabledQ = query.filter((q) => q.enabled && q.key);
  if (enabledQ.length === 0) return url || "";
  const qs = enabledQ.map((q) => `${encodeURIComponent(q.key)}=${encodeURIComponent(q.value)}`).join("&");
  if (!url) return `?${qs}`;
  return url.includes("?") ? `${url}&${qs}` : `${url}?${qs}`;
}

/** 把 query 拼成纯 "a=1&b=2"(不带 ? 前缀,也不带 path),供"复制 query"按钮用 */
function buildQueryString(query: { key: string; value: string; enabled: boolean }[]): string {
  return query
    .filter((q) => q.enabled && q.key)
    .map((q) => `${encodeURIComponent(q.key)}=${encodeURIComponent(q.value)}`)
    .join("&");
}

function buildBodyLine(record: ApiRecord): string {
  if (record.body_mode === "kv") {
    return (record.body_params ?? [])
      .filter((kv) => kv.enabled && kv.key)
      .map((kv) => `${encodeURIComponent(kv.key)}=${encodeURIComponent(kv.value)}`)
      .join("&");
  }
  return (record.body_raw ?? "").replace(/\s+/g, " ").trim();
}

function fallbackCopy(text: string) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

async function copyText(text: string, ok: string, message: { success: (t: string) => void; error: (t: string) => void }) {
  if (!text) {
    message.error("无内容可复制");
    return;
  }
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else fallbackCopy(text);
    message.success(ok);
  } catch {
    message.error("复制失败");
  }
}
