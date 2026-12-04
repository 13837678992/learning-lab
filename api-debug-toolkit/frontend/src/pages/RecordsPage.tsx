import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { App, Badge, Button, Dropdown, Empty, Input, Select, Space, Tabs, Tooltip, Typography } from "antd";
import { CheckOutlined, DeleteOutlined, DownOutlined, PlusOutlined, ReloadOutlined, SettingOutlined, TeamOutlined, UserOutlined } from "@ant-design/icons";

import RecordCard from "@/components/RecordCard";
import ErrorRecordForm from "@/components/ErrorRecordForm";
import MissingRecordForm from "@/components/MissingRecordForm";
import RecordDetailModal from "@/components/RecordDetailModal";
import TestRunResultModal from "@/components/TestRunResultModal";
import QuickAddModal from "@/components/QuickAddModal";
import * as api from "@/api/client";
import type { Category, Person, Record as ApiRecord, RunResult, Status } from "@/types";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { unreadOf, isMessageRelevant, type SeenMap } from "@/lib/unread";
import type { FloatOrigin } from "@/App";

/**
 * RecordsPage —— 唯一主页面。
 *
 * 流程(v4):
 *  - 「测试运行」由本页处理:调 runRecord → 把结果存 localRuns(立即生效)→ reload 持久化。
 *  - 「查看接口返回值」用合并后的 lastRun(localRuns ?? record.last_run)打开只读结果弹窗。
 *  - 剪贴板命中接口字符串 → 打开 QuickAddModal(标题+人员,可取消)。
 *  - 状态过滤默认「未完成」(待处理+已修复,不含已验证)。
 */
type StatusFilter = "active" | "all" | Status;

interface RecordsPageProps {
  people: Person[];
  errorRecords: ApiRecord[];
  missingRecords: ApiRecord[];
  reload: () => Promise<void>;
  /** 列表最后同步时间(由 App 维护,本地操作 / WS 推送都会更新) */
  lastSyncedAt: number;
  /** 留言已读跟踪表(算未读角标用) */
  seenMap: SeenMap;
  /** 最近变更的 record id 集合(卡片据此播放高亮动画) */
  recentIds: Set<number>;
  onStatusChange: (id: number, status: Status) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onUpdatePerson: (id: number, personId: number | null) => Promise<void>;
  /** 配置的默认 Header 参数名(如 Token) */
  headerParamName: string;
  /** 剪贴板监听命中后,由 App 注入,触发后立刻清空(避免重复弹) */
  quickAddText?: string | null;
  onConsumedQuickAdd?: () => void;
  /** 人员过滤(URL ?code= 自动设置,或用户手动下拉) */
  personFilterId: number | "all";
  onPersonFilterChange: (id: number | "all") => void;
  /** 打开全局留言浮窗(全局唯一,App.tsx 顶层挂载,不会被卡片遮挡);origin 是触发按钮位置,做开窗动画 */
  onOpenMessage: (r: ApiRecord, origin?: FloatOrigin) => void;
  /** 顶部按钮挪到本页后,这两个 callback 触发打开 */
  onOpenPeople: () => void;
  onOpenSettings: () => void;
  /** 一键清除所有留言未读角标(卡片 + Tab) */
  onClearBadges?: () => void;
  /** 留言通知定向:我是否「前端」(前端对所有卡片都收通知) */
  amIFrontend?: boolean;
  /** 我匹配到的人员 id(只有「卡片指定人员 == 我」才对该卡片收通知) */
  myPersonId?: number | null;
  /** 当前登录人(后端按请求 IP 匹配 people.ip 解出来的);顶栏要显示「ip · 名字」 */
  whoami?: { ip: string; name: string } | null;
  /**
   * 本端将要变更某条 id(新建/编辑/状态/删除/测试运行)前调一下,
   * 让 App 抑制该 id 1.5s 内的 WS 回声(避免「我刚改完,我的卡片自己再闪一次」)。
   * 没 id(新增不知道新 id)就 no-op,新增卡片的入场走的是 card-stagger 而不是闪。
   */
  onLocalChange?: (id?: number) => void;
}

const STATUS_FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "未完成(待处理+已修复)" },
  { value: "all", label: "全部状态" },
  { value: "open", label: "待处理" },
  { value: "fixed", label: "已修复" },
  { value: "verified", label: "已验证" },
];

export default function RecordsPage({
  people,
  errorRecords,
  missingRecords,
  reload,
  lastSyncedAt,
  seenMap,
  recentIds,
  onStatusChange,
  onDelete,
  onUpdatePerson,
  headerParamName,
  quickAddText,
  onConsumedQuickAdd,
  personFilterId,
  onPersonFilterChange,
  onOpenMessage,
  onOpenPeople,
  onOpenSettings,
  onClearBadges = () => {},
  amIFrontend = false,
  myPersonId = null,
  whoami,
  onLocalChange = () => {},
}: RecordsPageProps) {
  const { message, modal } = App.useApp();
  const [tab, setTab] = useState<Category>("error");
  const [search, setSearch] = useState("");
  // 强制每秒重渲染一次,让"xx 秒前"实时跳
  const [, forceTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => forceTick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);

  // 手动刷新按钮:loading 态短暂显示,reload 完自动结束;refreshing 用于让图标转圈
  const [refreshing, setRefreshing] = useState(false);
  const onManualRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await reload();
    } finally {
      // 至少转 300ms,避免"转一下就停"感觉不响应
      window.setTimeout(() => setRefreshing(false), 300);
    }
  }, [refreshing, reload]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [errorFormOpen, setErrorFormOpen] = useState(false);
  const [missingFormOpen, setMissingFormOpen] = useState(false);
  const [editRecord, setEditRecord] = useState<ApiRecord | null>(null);
  const [detailRecord, setDetailRecord] = useState<ApiRecord | null>(null);
  /** 点「查看接口返回值」时打开的只读结果弹窗内容。 */
  const [viewRun, setViewRun] = useState<{
    record: ApiRecord;
    /** 详情(完整 RunResult,含 body/headers);首次打开时 lazy fetch */
    result: RunResult | null;
    loading: boolean;
  } | null>(null);
  /** 本次会话内已加载过的详情缓存(避免同一 record 重复 GET) */
  const lastRunCache = useRef<Map<number, RunResult>>(new Map());

  const debouncedSearch = useDebouncedValue(search, 200);

  const records = tab === "error" ? errorRecords : missingRecords;

  // 卡片的 lastRun 字段直接用 record.last_run(摘要;够判断"跑过"用了)。
  // 不再用 effectiveLastRun / localRuns,因为详情已经懒加载(打开"查看"时单独 GET)。

  const visibleRecords = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return records.filter((r) => {
      // 人员过滤(前端做,不触发后端 reload — 避免切换人员时整页闪一下)
      if (personFilterId !== "all" && r.person_id !== personFilterId) return false;
      if (statusFilter === "active") {
        if (r.status === "verified") return false;
      } else if (statusFilter !== "all" && r.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [r.url, r.missing_name, r.preview, r.title].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [records, debouncedSearch, statusFilter, personFilterId]);

  // 测试运行:调接口 → 详情(新结果)缓存到 cache + reload 让 list 摘要刷新。
  // loading / 成功对勾由卡片上的 ActionButton 自己管理(await 本函数完成)。
  const runTest = useCallback(
    async (r: ApiRecord) => {
      // 抑制自己的 WS 回声(后端 RunRecord 也会 broadcast "run" 事件)
      onLocalChange(r.id);
      try {
        const result = await api.runRecord(r.id);
        // 缓存到 in-memory,下次"查看"直接拿(避免再 GET)
        lastRunCache.current.set(r.id, result);
        if (result.ok) {
          message.success(`运行完成 ${result.status}`);
        } else {
          message.warning("运行失败,可在「查看接口返回值」里看原因");
        }
        void reload();
      } catch (e) {
        message.error(e instanceof api.ApiError ? e.message : "运行失败");
      }
    },
    [message, reload, onLocalChange],
  );

  // 打开"查看接口返回值"浮窗:先看内存缓存,有就直接用;
  // 没有 → 调 GET /api/records/{id}/last-run 拿详情,加载中。
  const openRunResult = useCallback(
    async (r: ApiRecord) => {
      if (!r.last_run) {
        message.warning("该记录还没跑过,先点「测试运行」");
        return;
      }
      const cached = lastRunCache.current.get(r.id);
      if (cached) {
        setViewRun({ record: r, result: cached, loading: false });
        return;
      }
      // 先开弹窗显示 loading,再异步拉详情
      setViewRun({ record: r, result: null, loading: true });
      try {
        const result = await api.getLastRun(r.id);
        lastRunCache.current.set(r.id, result);
        setViewRun({ record: r, result, loading: false });
      } catch (e) {
        message.error(e instanceof api.ApiError ? e.message : "加载返回值失败");
        setViewRun(null);
      }
    },
    [message],
  );

  // 关闭弹窗时清掉 record 引用(避免关闭后 modal 仍显示旧内容)
  const closeViewRun = useCallback(() => setViewRun(null), []);

  // 编辑分流:接口报错 → ErrorRecordForm;接口未做 → MissingRecordForm(各自的编辑弹窗)。
  const openEdit = useCallback((r: ApiRecord) => {
    setEditRecord(r);
    if (r.category === "missing") {
      setMissingFormOpen(true);
    } else {
      setErrorFormOpen(true);
    }
  }, []);

  const handleDetailEdit = useCallback(
    (r: ApiRecord) => {
      setDetailRecord(null);
      openEdit(r);
    },
    [openEdit],
  );

  const handleDetailRun = useCallback(
    (r: ApiRecord) => {
      setDetailRecord(null);
      // 详情里点"测试运行"也走同一个打开逻辑(懒加载)
      void openRunResult(r);
    },
    [openRunResult],
  );

  const closeErrorForm = useCallback(() => {
    setErrorFormOpen(false);
    setEditRecord(null);
  }, []);

  // 快捷保存 Header:把配置参数名对应的 header 值改掉(没有就新增一行),PATCH 整条 headers
  const quickSaveHeader = useCallback(
    async (r: ApiRecord, value: string) => {
      const key = headerParamName;
      const headers = [...(r.headers ?? [])];
      const idx = headers.findIndex((h) => h.key && h.key.toLowerCase() === key.toLowerCase());
      if (idx >= 0) {
        headers[idx] = { ...headers[idx], value, enabled: true };
      } else {
        headers.push({ key, value, enabled: true });
      }
      await api.updateRecord(r.id, { headers });
      await reload();
    },
    [headerParamName, reload],
  );

  // 实时显示"上次同步:xx 秒前"(用 lastSyncedAt + 1s 强制 tick)
  const ageSec = Math.max(0, Math.floor((Date.now() - lastSyncedAt) / 1000));

  // Tab 计数:展示「未完成数-总数」(如 2-4)。
  // 未完成 = status 非 verified(open + fixed),口径与状态过滤里的「active」一致。
  const tabCounts = useMemo(() => {
    const undone = (rs: ApiRecord[]) => rs.filter((r) => r.status !== "verified").length;
    return {
      error: { undone: undone(errorRecords), total: errorRecords.length },
      missing: { undone: undone(missingRecords), total: missingRecords.length },
    };
  }, [errorRecords, missingRecords]);

  // Tab 留言未读角标:该分类下所有卡片的未读之和(口径同 App 顶栏标题角标)。
  // 解决「我在某个 Tab,另一个 Tab 来了留言我看不到」—— 未读会显示在对应 Tab 上。
  const tabUnread = useMemo(() => {
    const sum = (rs: ApiRecord[]) =>
      rs.reduce(
        (acc, r) => acc + (isMessageRelevant(r, amIFrontend, myPersonId) ? unreadOf(r.id, r.message_count, seenMap) : 0),
        0,
      );
    return { error: sum(errorRecords), missing: sum(missingRecords) };
  }, [errorRecords, missingRecords, seenMap, amIFrontend, myPersonId]);

  // 批量删除「已验证」记录(仅状态过滤为「已验证」时入口可见)。
  // 后端无批量接口 → 逐条 DELETE(顺序执行,规避 SQLite 并发写锁),完成后 reload 一次。
  // 双保险:无论传进来什么,只删 status==="verified" 的;弹确认框显示条数,二次确认后才执行。
  const bulkDeleteVerified = useCallback(
    (candidates: ApiRecord[], label: string) => {
      const targets = candidates.filter((r) => r.status === "verified");
      if (targets.length === 0) {
        message.info("没有符合条件的已验证记录");
        return;
      }
      modal.confirm({
        title: label,
        content: `将删除 ${targets.length} 条已验证记录,删除后不可恢复,确定继续吗?`,
        okText: `删除 ${targets.length} 条`,
        okType: "danger",
        cancelText: "取消",
        onOk: async () => {
          let done = 0;
          try {
            for (const r of targets) {
              onLocalChange(r.id);
              await api.deleteRecord(r.id);
              done += 1;
            }
            message.success(`已删除 ${done} 条已验证记录`);
          } catch (e) {
            message.error(
              `删除中断(已删 ${done}/${targets.length}):${e instanceof api.ApiError ? e.message : "失败"}`,
            );
          } finally {
            await reload();
          }
        },
      });
    },
    [modal, message, onLocalChange, reload],
  );

  return (
    <div className="records-page">
      <div className="records-tabs-row">
        <Tabs
          activeKey={tab}
          onChange={(k) => setTab(k as Category)}
          items={[
            {
              key: "error",
              label: (
                <span>
                  {`接口报错 (${tabCounts.error.undone}-${tabCounts.error.total})`}
                  {tabUnread.error > 0 && (
                    <Badge count={tabUnread.error} size="small" overflowCount={99} style={{ marginLeft: 6 }} />
                  )}
                </span>
              ),
            },
            {
              key: "missing",
              label: (
                <span>
                  {`接口未做 (${tabCounts.missing.undone}-${tabCounts.missing.total})`}
                  {tabUnread.missing > 0 && (
                    <Badge count={tabUnread.missing} size="small" overflowCount={99} style={{ marginLeft: 6 }} />
                  )}
                </span>
              ),
            },
          ]}
        />
        {/* 「我是谁」徽章:IP · 名字。放在「上次同步」左边,符合「越身份性的越靠左」 */}
        {whoami && (
          <span
            className="whoami-pill"
            title={`你当前的请求 IP:${whoami.ip || "未知"}`}
            style={{ marginLeft: "auto" }}
          >
            <UserOutlined style={{ marginRight: 6, fontSize: 11 }} />
            <span className="whoami-pill__ip">{whoami.ip || "?"}</span>
            <span className="whoami-pill__dot">·</span>
            <span className="whoami-pill__name">{whoami.name}</span>
          </span>
        )}
        {/* 列表最后同步时间(放人员管理按钮左侧,符合"从左到右"读序) */}
        <Typography.Text
          type="secondary"
          style={{
            fontSize: 12,
            marginLeft: whoami ? 12 : "auto",
            whiteSpace: "nowrap",
          }}
          title={`列表本地最后同步: ${new Date(lastSyncedAt).toLocaleTimeString()}`}
        >
          上次同步:{ageSec} 秒前
        </Typography.Text>
        <Space size={8}>
          <button type="button" className="hdr-action-btn hdr-action-btn--teal" onClick={onOpenPeople}>
            <TeamOutlined className="hdr-action-btn__icon" />
            <span className="hdr-action-btn__label">人员管理</span>
          </button>
          <button type="button" className="hdr-action-btn hdr-action-btn--violet" onClick={onOpenSettings}>
            <SettingOutlined className="hdr-action-btn__icon" />
            <span className="hdr-action-btn__label">配置设置</span>
          </button>
        </Space>
      </div>

      <div className="toolbar">
        <Input.Search
          placeholder="搜索 URL / 接口名 / 备注 / 标题"
          allowClear
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: 240 }}
        />
        <Select<StatusFilter>
          value={statusFilter}
          onChange={setStatusFilter}
          options={STATUS_FILTER_OPTIONS}
          style={{ minWidth: 190 }}
        />
        <Select<number | "all">
          value={personFilterId}
          onChange={onPersonFilterChange}
          style={{ minWidth: 160 }}
          placeholder="按人员过滤"
          options={[
            { value: "all", label: "全部人员" },
            ...people.map((p) => ({
              value: p.id,
              label: p.name,
            })),
          ]}
        />
        <Button
          type="primary"
          className="btn-primary-gradient"
          icon={<PlusOutlined />}
          onClick={() => {
            if (tab === "error") {
              setEditRecord(null);
              setErrorFormOpen(true);
            } else {
              setMissingFormOpen(true);
            }
          }}
        >
          新增
        </Button>
        {/* 手动刷新按钮 — WS 已经实时同步,这里只给个手动 trigger(loading 时图标转圈) */}
        <Tooltip title="手动刷新列表(WS 也会自动推,这个是兜底)">
          <Button
            icon={<ReloadOutlined spin={refreshing} />}
            onClick={onManualRefresh}
            size="small"
            aria-label="手动刷新"
          />
        </Tooltip>

        {/* 一键已读:清掉所有留言未读角标(卡片 + Tab)。 */}
        <Tooltip
          title={
            tabUnread.error + tabUnread.missing > 0
              ? `一键清除所有留言未读角标(当前 ${tabUnread.error + tabUnread.missing} 条)`
              : "一键清除所有留言未读角标"
          }
        >
          <Button
            icon={<CheckOutlined />}
            onClick={onClearBadges}
            size="small"
            aria-label="全部已读"
          >
            全部已读
          </Button>
        </Tooltip>

        {/* 清理已验证:仅在状态过滤为「已验证」时出现。一个下拉按钮里两项 —— 全部 / 一周前。
            作用对象是「当前列表里的已验证卡片」(已含人员/搜索过滤),弹框二次确认后逐条删。 */}
        {statusFilter === "verified" && (
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                { key: "all", label: "删除全部已验证", danger: true },
                { key: "week", label: "删除一周前的已验证", danger: true },
              ],
              onClick: ({ key }) => {
                if (key === "all") {
                  bulkDeleteVerified(visibleRecords, "删除全部已验证记录");
                } else {
                  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
                  const old = visibleRecords.filter((r) => {
                    const t = Date.parse(r.created_at);
                    return !Number.isNaN(t) && t < cutoff;
                  });
                  bulkDeleteVerified(old, "删除一周前的已验证记录");
                }
              },
            }}
          >
            <Button danger icon={<DeleteOutlined />}>
              清理已验证 <DownOutlined />
            </Button>
          </Dropdown>
        )}
      </div>

      {visibleRecords.length === 0 ? (
        <Empty
          description={
            records.length === 0
              ? `暂无${tab === "error" ? "报错" : "缺失"}记录,点右上「新增」开始登记`
              : "没有匹配的记录,试试调整搜索或状态过滤"
          }
          style={{ padding: "64px 0" }}
        />
      ) : (
        <div className="card-grid">
          <AnimatePresence mode="popLayout" initial={false}>
            {visibleRecords.map((r) => (
              <motion.div
                key={r.id}
                layout="position"
                /* 第一次出现(数据刚加载 / 别人刚新建)淡入;后续 prop 变化(精准更新 / 状态推进)
                   不走 initial→animate,卡片完全持久在 DOM,只由 card-breathe 提示。 */
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
                transition={{ duration: 0.22, ease: "easeOut" }}
              >
                <RecordCard
                  record={r}
                  people={people}
                  headerParamName={headerParamName}
                  lastRun={r.last_run}
                  unread={isMessageRelevant(r, amIFrontend, myPersonId) ? unreadOf(r.id, r.message_count, seenMap) : 0}
                  justUpdated={recentIds.has(r.id)}
                  onStatusChange={onStatusChange}
                  onDelete={onDelete}
                  onUpdatePerson={onUpdatePerson}
                  onQuickSaveHeader={quickSaveHeader}
                  onRunTest={runTest}
                  onOpenRunResult={openRunResult}
                  onOpenEdit={openEdit}
                  onOpenMessage={onOpenMessage}
                  reload={reload}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      <ErrorRecordForm
        open={errorFormOpen}
        people={people}
        headerParamName={headerParamName}
        initialRecord={editRecord ?? undefined}
        onClose={closeErrorForm}
        onSubmitted={async (createdId) => {
          onLocalChange(createdId);
          closeErrorForm();
          await reload();
        }}
        onUpdated={async (updatedId) => {
          onLocalChange(updatedId);
          closeErrorForm();
          await reload();
        }}
      />
      <MissingRecordForm
        open={missingFormOpen}
        people={people}
        initialRecord={editRecord?.category === "missing" ? editRecord : undefined}
        onClose={() => {
          setMissingFormOpen(false);
          setEditRecord(null);
        }}
        onSubmitted={async (id) => {
          onLocalChange(id);
          setMissingFormOpen(false);
          setEditRecord(null);
          await reload();
        }}
      />

      <RecordDetailModal
        open={!!detailRecord}
        record={detailRecord}
        onClose={() => setDetailRecord(null)}
        onEdit={handleDetailEdit}
        onRun={handleDetailRun}
      />

      <TestRunResultModal
        open={!!viewRun}
        loading={viewRun?.loading ?? false}
        result={viewRun?.result ?? null}
        onClose={closeViewRun}
        onRerun={viewRun ? () => void runTest(viewRun.record) : undefined}
        requestInfo={viewRun ? { method: viewRun.record.method, url: viewRun.record.url } : undefined}
      />

      <QuickAddModal
        open={!!quickAddText}
        pasteText={quickAddText ?? ""}
        people={people}
        onCancel={() => onConsumedQuickAdd?.()}
        onCreated={async (id) => {
          onLocalChange(id);
          onConsumedQuickAdd?.();
          await reload();
        }}
      />
    </div>
  );
}
