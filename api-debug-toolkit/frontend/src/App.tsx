import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, App as AntApp, Badge, Layout, Segmented, Spin } from "antd";
import { ApiOutlined, CodeOutlined, CopyOutlined, UnorderedListOutlined } from "@ant-design/icons";

import RecordsPage from "@/pages/RecordsPage";
import ProxyPage from "@/pages/ProxyPage";
import SnippetsPage from "@/pages/SnippetsPage";
import PeopleModal from "@/pages/PeopleModal";
import SettingsModal from "@/pages/SettingsModal";
import MessageFloat from "@/components/MessageFloat";
import * as api from "@/api/client";
import { useClipboardSniffer } from "@/hooks/useClipboardSniffer";
import { useReconnectingWebSocket } from "@/hooks/useReconnectingWebSocket";
import { useTitleNotification } from "@/hooks/useTitleNotification";
import { loadSeen, markAllRead, markRead, unreadOf, isMessageRelevant, type SeenMap } from "@/lib/unread";
import { ipHost } from "@/lib/url";
import { loadRealtimeEnabled } from "@/lib/userPrefs";
import type { Person, Record, Status } from "@/types";
import "@/App.css";

const { Header, Content } = Layout;

/** 留言浮窗触发点(留言按钮中心),用于开窗动画的 transform-origin。 */
export interface FloatOrigin {
  x: number;
  y: number;
}

/**
 * App —— 联调登记工具主壳。
 *
 * 实时同步(v5):
 *  - 全局 WebSocket /api/records/ws 用自愈 hook(心跳 + 断线重连 + 回前台重连),
 *    解决移动端切后台漏更新的问题。
 *  - 收到 record_changed / message_changed 后**精准更新单条**(只 GET 那一条做原位
 *    替换/插入/删除),而非全量拉列表;变更的卡片做一次「来消息」高亮动画。
 *  - 「上次同步」时间随任意数据变化更新(本地操作 / WS 推送都算)。
 *  - 留言未读角标:后端在 record 上带 message_count,本地 localStorage 记已读条数。
 */
export default function App() {
  const { message } = AntApp.useApp();
  const [activePage, setActivePage] = useState<"records" | "proxy" | "snippets">("records");
  const [peopleModalOpen, setPeopleModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const [people, setPeople] = useState<Person[]>([]);
  const [frontendIP, setFrontendIP] = useState("");
  const [headerParamName, setHeaderParamName] = useState("Token");
  /** 自动刷新 Token 的登录接口配置(透传给配置弹窗;实际调用由后端读 settings) */
  const [loginApi, setLoginApi] = useState("");
  const [tokenPath, setTokenPath] = useState("");
  const [tokenPrefix, setTokenPrefix] = useState("");
  /** /api/whoami 结果:用请求 IP 匹配 people.ip 找到「我是谁」,顶栏要显示 IP + 名字 */
  const [whoami, setWhoami] = useState<{ ip: string; name: string } | null>(null);
  /** 我匹配到的人员 id(留言通知定向用:卡片指定人员 == 我才通知);没匹配到 = null */
  const [myPersonId, setMyPersonId] = useState<number | null>(null);
  const [errorRecords, setErrorRecords] = useState<Record[]>([]);
  const [missingRecords, setMissingRecords] = useState<Record[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [online, setOnline] = useState(false);

  // 列表最后同步时间:任何数据变化(本地操作 / 全量 reload / WS 精准合并)都更新。
  const [lastSyncedAt, setLastSyncedAt] = useState<number>(() => Date.now());
  const markSynced = useCallback(() => setLastSyncedAt(Date.now()), []);

  // 「最近被远端更新」的 record id 集合 —— 卡片据此播放一次呼吸高亮动画。
  // 关键:这张集合只对**远端 WS 推送**触发的变更生效;本地用户自己点「修复 / 已验证」
  // 触发的 reloadRecords 不应让自己也闪一下(那会被理解为「我没操作啊」)。
  // 持续 4.7s 配合 App.css 的 .record-card--breathe(1500ms × 3 次 = 4.5s,留 200ms 余量)。
  const [recentIds, setRecentIds] = useState<Set<number>>(() => new Set());
  const flashTimers = useRef<Map<number, number>>(new Map());

  // 「我们自己刚改过的 id」:本端发起的变更(状态推进 / 编辑 / 删除 / 测试运行 / 留言)
  // 后端会把同一事件回声推回给我们(WS 广播不区分发送者),applyRecordChange 收到
  // 这些 echo 时不应再闪一次,避免「我点了修复,我的卡片自己再闪一次」的诡异感。
  // 用 Set + 1.5s 过期窗口(短到下次远端真有变更不会被屏蔽,长到能把我们自己的 echo 挡掉)。
  const selfEchoes = useRef<Map<number, number>>(new Map());
  const markSelfEcho = useCallback((id: number) => {
    const ex = selfEchoes.current.get(id);
    if (ex) window.clearTimeout(ex);
    const t = window.setTimeout(() => {
      selfEchoes.current.delete(id);
    }, 1500);
    selfEchoes.current.set(id, t);
  }, []);

  const flash = useCallback((id: number) => {
    setRecentIds((prev) => {
      const n = new Set(prev);
      n.add(id);
      return n;
    });
    const ex = flashTimers.current.get(id);
    if (ex) window.clearTimeout(ex);
    const t = window.setTimeout(() => {
      setRecentIds((prev) => {
        const n = new Set(prev);
        n.delete(id);
        return n;
      });
      flashTimers.current.delete(id);
    }, 4700);
    flashTimers.current.set(id, t);
  }, []);
  useEffect(() => {
    // 卸载时清掉所有 flash 定时器
    const timers = flashTimers.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  // 「实时更新」开关:配置弹窗里可关。关掉后 WS 收到帧不再 dispatch(也不 reload 列表),
  // 需要手动点右上「刷新」拉最新数据。WS 连接本身仍然保持,避免反复连断 — 反正只是过滤回调。
  const [realtimeEnabled, setRealtimeEnabled] = useState<boolean>(() => loadRealtimeEnabled());
  // 用 ref 持有最新值,WS 回调闭包里能读到(避免 onMessage 引用变化触发整套重连)
  const realtimeRef = useRef(realtimeEnabled);
  useEffect(() => {
    realtimeRef.current = realtimeEnabled;
  }, [realtimeEnabled]);

  // 留言已读跟踪(localStorage)
  const [seenMap, setSeenMap] = useState<SeenMap>(() => loadSeen());

  // 剪贴板监听命中后,先存到这里;RecordsPage 在 effect 里消费一次后清空。
  const [quickAddText, setQuickAddText] = useState<string | null>(null);
  useClipboardSniffer((text) => setQuickAddText(text));

  // 全局唯一的留言浮窗:在 App 顶层挂载,用 React Portal 渲染到 body 避开父级 CSS 上下文。
  const [msgFloat, setMsgFloat] = useState<{ open: boolean; record: Record | null; origin: FloatOrigin | null }>({
    open: false,
    record: null,
    origin: null,
  });
  // 让 WS 回调能读到当前浮窗状态(避免闭包陈旧)
  const msgFloatRef = useRef(msgFloat);
  useEffect(() => {
    msgFloatRef.current = msgFloat;
  }, [msgFloat]);

  const openMessageFloat = useCallback((r: Record, origin?: FloatOrigin) => {
    setMsgFloat({ open: true, record: r, origin: origin ?? null });
    // 打开即标记该记录全部已读(把 seen 推到当前总数)
    setSeenMap((prev) => markRead(r.id, r.message_count, prev));
  }, []);
  const closeMessageFloat = useCallback(() => {
    setMsgFloat((s) => ({ ...s, open: false }));
  }, []);

  // 人员过滤(默认 "all";URL ?code=xxx 命中后会设为对应 person.id)
  // 关键设计:人员过滤**完全在前端做**(visibleRecords 里按 personFilterId 二次过滤),
  // 后端列表始终返回全量。这样切人员只触发 RecordsPage 内部一次重渲染,
  // 卡片 DOM 持久,不会出现"页面闪一下"。URL ?code= 仍同步,只为分享/刷新后恢复过滤。
  const [personFilterId, setPersonFilterId] = useState<number | "all">("all");
  // 首次挂载:读 URL ?code= 暂存,等 people 加载完再映射到 personFilterId。
  const initialCodeRef = useRef<string | null>(null);
  useEffect(() => {
    const u = new URL(window.location.href);
    initialCodeRef.current = u.searchParams.get("code");
  }, []);

  // ── 数据加载(全量,不带任何过滤参数 — 人员过滤已下沉到前端) ──
  const reloadRecords = useCallback(async () => {
    const [errs, miss] = await Promise.all([
      api.listRecords("error"),
      api.listRecords("missing"),
    ]);
    setErrorRecords(errs);
    setMissingRecords(miss);
    markSynced();
  }, [markSynced]);

  const reloadPeople = useCallback(async () => setPeople(await api.listPeople()), []);

  // ── WS 精准更新单条 ──
  // 收到某条 record 的变更(create/update/run/message)后,只 GET 这一条做原位合并,
  // 不再全量拉列表。删除则直接从本地数组摘掉。
  // 若是本端 1.5s 内自己刚改的 id(selfEchoes),只做数据合并、不闪(避免自我回声)。
  // 注意:人员过滤已下沉到前端做(visibleRecords 里过滤),WS 永远收所有变更,
  // 不再因为"当前过滤不包含这条"而过滤掉变更。
  const applyRecordChange = useCallback(
    async (id: number, action?: string) => {
      const isSelfEcho = selfEchoes.current.has(id);
      const removeEverywhere = () => {
        setErrorRecords((prev) => prev.filter((r) => r.id !== id));
        setMissingRecords((prev) => prev.filter((r) => r.id !== id));
        markSynced();
      };
      if (action === "delete") {
        removeEverywhere();
        return;
      }
      try {
        const rec = await api.getRecord(id);
        const setSame = rec.category === "error" ? setErrorRecords : setMissingRecords;
        const setOther = rec.category === "error" ? setMissingRecords : setErrorRecords;
        setSame((prev) => {
          const idx = prev.findIndex((r) => r.id === rec.id);
          if (idx >= 0) {
            const c = [...prev];
            c[idx] = rec;
            return c;
          }
          // 新建(id 最大)→ 插到队首,保持 id DESC
          return [rec, ...prev];
        });
        setOther((prev) => (prev.some((r) => r.id === rec.id) ? prev.filter((r) => r.id !== rec.id) : prev));
        // 聊天窗正开着这条 → 顺手标记已读,避免角标冒出来
        if (msgFloatRef.current.open && msgFloatRef.current.record?.id === rec.id) {
          setSeenMap((prev) => markRead(rec.id, rec.message_count, prev));
        }
        // 远端才闪;本端自己刚改的(WS 回声)不闪
        if (!isSelfEcho) flash(rec.id);
        markSynced();
      } catch (e) {
        if (e instanceof api.ApiError && e.status === 404) {
          removeEverywhere();
          return;
        }
        // 其它错误 → 退回一次全量兜底
        try {
          await reloadRecords();
        } catch {
          /* ignore */
        }
      }
    },
    [markSynced, flash, reloadRecords],
  );

  // WS 收到的帧分派
  const handleWsMessage = useCallback(
    (data: unknown) => {
      // 实时更新被用户关掉了 → 直接丢弃这一帧。手动「刷新」按钮拉取最新数据。
      if (!realtimeRef.current) return;
      const payload = data as { type?: string; id?: number; action?: string; record_id?: number };
      if (payload?.type === "record_changed" && typeof payload.id === "number") {
        void applyRecordChange(payload.id, payload.action);
      } else if (payload?.type === "message_changed" && typeof payload.record_id === "number") {
        void applyRecordChange(payload.record_id, "message");
      }
    },
    [applyRecordChange],
  );

  // 自愈式全局 WS:断线重连 + 回前台/联网立即重连。每次(重)连成功后全量兜底一次,
  // 补上后台期间错过的变更。
  // 注:WS 连接本身始终建立,「实时更新」关掉只是在 handleWsMessage 里短路 — 这样用户开/关
  // 不会引发连接重建,体验更稳。
  useReconnectingWebSocket({
    path: "/api/records/ws",
    onMessage: handleWsMessage,
    onOpen: () => {
      setOnline(true);
      // 连上后总是全量同步一次(就算实时关着也要,这是首次/重连兜底)
      void reloadRecords();
    },
  });

  // 首次加载
  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        await Promise.all([
          reloadPeople(),
          reloadRecords(),
          api.getSettings().then((s) => {
            setFrontendIP(s.frontend_ip);
            setHeaderParamName(s.header_param_name || "Token");
            setLoginApi(s.login_api || "");
            setTokenPath(s.token_path || "");
            setTokenPrefix(s.token_prefix || "");
          }),
          api
            .getWhoami()
            .then((w) => {
              setWhoami({
                ip: w.ip || "",
                name: w.person?.name || "(未登记)",
              });
              setMyPersonId(w.person?.id ?? null);
            })
            .catch(() => {
              /* whoami 失败不阻塞主流程,顶栏不显示登录人即可 */
            }),
        ]);
        setOnline(true);
        setLoadError("");
      } catch (e) {
        setLoadError(e instanceof api.ApiError ? e.message : "加载失败,请确认后端已启动");
      } finally {
        setLoading(false);
      }
    })();
  }, [reloadPeople, reloadRecords]);

  // 拿到人员列表后,如果 URL 上有 ?code= 暂存值,把它映射到 personFilterId(只跑一次)。
  // 之后切换人员就纯前端操作了,不会再来这里。
  useEffect(() => {
    const code = initialCodeRef.current;
    if (!code) return;
    const p = people.find((x) => x.code === code);
    if (p) {
      setPersonFilterId(p.id);
      initialCodeRef.current = null; // 用过即清,避免后续 people 变化又跳回去
    }
  }, [people]);

  // ── 记录通用操作(传给卡片) ──
  const onStatusChange = useCallback(
    async (id: number, status: Status) => {
      markSelfEcho(id);
      await api.updateRecord(id, { status });
      await reloadRecords();
    },
    [reloadRecords, markSelfEcho],
  );
  const onDeleteRecord = useCallback(
    async (id: number) => {
      markSelfEcho(id);
      await api.deleteRecord(id);
      message.success("已删除");
      await reloadRecords();
    },
    [reloadRecords, message, markSelfEcho],
  );
  const onUpdatePerson = useCallback(
    async (id: number, personId: number | null) => {
      markSelfEcho(id);
      await api.updateRecord(id, { person_id: personId });
      await reloadRecords();
    },
    [reloadRecords, markSelfEcho],
  );

  // 本端任何会触发后端广播的变更前都调一下,防止 WS 回声再给卡片闪一次。
  // 编辑表单不知道要改的 id(在 initialRecord 上),用 callback 把 id 取出来。
  const markLocalChange = useCallback(
    (id?: number) => {
      if (id != null) markSelfEcho(id);
    },
    [markSelfEcho],
  );

  // 人员过滤变化 → 只更新 URL ?code=(纯地址栏同步,不触发后端 reload)
  const handlePersonFilterChange = useCallback(
    (id: number | "all") => {
      setPersonFilterId(id);
      const u = new URL(window.location.href);
      u.searchParams.delete("code");
      if (id !== "all") {
        const p = people.find((p) => p.id === id);
        if (p?.code) u.searchParams.set("code", p.code);
      }
      window.history.replaceState(null, "", u.toString());
    },
    [people],
  );

  // 我是不是「前端」:我的请求 IP 的 host == 配置的前端 IP 的 host(前端 IP 可能带端口,故只比 host)。
  const amIFrontend = useMemo(() => {
    const me = ipHost(whoami?.ip ?? "");
    const fe = ipHost(frontendIP);
    return !!fe && !!me && fe === me;
  }, [whoami, frontendIP]);

  // 未读总数 → 浏览器标签标题实时更新(未读前缀 + 后台闪烁)。
  // 按人员定向:只统计「与我相关」的记录(我是前端 → 全部;否则只算指定我为人员的卡片)。
  const totalUnread = useMemo(() => {
    let sum = 0;
    for (const r of errorRecords)
      if (isMessageRelevant(r, amIFrontend, myPersonId)) sum += unreadOf(r.id, r.message_count, seenMap);
    for (const r of missingRecords)
      if (isMessageRelevant(r, amIFrontend, myPersonId)) sum += unreadOf(r.id, r.message_count, seenMap);
    return sum;
  }, [errorRecords, missingRecords, seenMap, amIFrontend, myPersonId]);
  useTitleNotification(totalUnread);

  // 前端 IP 没配置 → 通知定向无法识别「我是前端」,进页面提醒一次去配置。
  const frontendWarnedRef = useRef(false);
  useEffect(() => {
    if (loading) return;
    if (!frontendIP.trim() && !frontendWarnedRef.current) {
      frontendWarnedRef.current = true;
      message.warning("未配置前端 IP:留言通知/测试运行默认目标会不准,请在右上角「配置设置」里填写。", 6);
    }
  }, [loading, frontendIP, message]);

  // 一键清除角标:把所有记录的已读数推到各自 message_count,卡片 + Tab 角标一起清空。
  const onClearBadges = useCallback(() => {
    setSeenMap((prev) => markAllRead([...errorRecords, ...missingRecords], prev));
  }, [errorRecords, missingRecords]);

  return (
    <Layout style={{ height: "100vh" }}>
      <Header
        className="app-header"
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 24px", flexShrink: 0 }}
      >
        <div className="brand-inline">
          <CodeOutlined className="brand-inline__icon" style={{ fontSize: 22 }} />
          <span>DevTool</span>
        </div>
        <Segmented
          className="app-nav"
          value={activePage}
          onChange={(v) => setActivePage(v as "records" | "proxy" | "snippets")}
          options={[
            { value: "records", label: "联调登记", icon: <UnorderedListOutlined /> },
            { value: "proxy", label: "前端代理", icon: <ApiOutlined /> },
            { value: "snippets", label: "代码块", icon: <CopyOutlined /> },
          ]}
        />
        <Badge status={online ? "success" : "error"} text={online ? "go服务在线" : "go服务离线"} />
      </Header>

      <Content style={{ padding: 24, overflow: "auto", flex: 1 }}>
        {loadError && (
          <Alert type="error" showIcon message={loadError} style={{ marginBottom: 16 }} />
        )}

        {loading ? (
          <div style={{ textAlign: "center", padding: 80 }}>
            <Spin size="large" />
          </div>
        ) : activePage === "records" ? (
          <RecordsPage
            people={people}
            errorRecords={errorRecords}
            missingRecords={missingRecords}
            reload={reloadRecords}
            lastSyncedAt={lastSyncedAt}
            seenMap={seenMap}
            recentIds={recentIds}
            onStatusChange={onStatusChange}
            onDelete={onDeleteRecord}
            onUpdatePerson={onUpdatePerson}
            headerParamName={headerParamName}
            quickAddText={quickAddText}
            onConsumedQuickAdd={() => setQuickAddText(null)}
            personFilterId={personFilterId}
            onPersonFilterChange={handlePersonFilterChange}
            onOpenMessage={openMessageFloat}
            onOpenPeople={() => setPeopleModalOpen(true)}
            onOpenSettings={() => setSettingsModalOpen(true)}
            onLocalChange={markLocalChange}
            onClearBadges={onClearBadges}
            amIFrontend={amIFrontend}
            myPersonId={myPersonId}
            whoami={whoami}
          />
        ) : activePage === "snippets" ? (
          <SnippetsPage />
        ) : (
          <ProxyPage />
        )}
      </Content>

      <PeopleModal
        open={peopleModalOpen}
        people={people}
        onClose={() => setPeopleModalOpen(false)}
        reload={reloadPeople}
      />
      <SettingsModal
        open={settingsModalOpen}
        frontendIP={frontendIP}
        headerParamName={headerParamName}
        loginApi={loginApi}
        tokenPath={tokenPath}
        tokenPrefix={tokenPrefix}
        onClose={() => setSettingsModalOpen(false)}
        onSaved={(ip, hp, la, tp, tpr) => {
          setFrontendIP(ip);
          setHeaderParamName(hp || "Token");
          setLoginApi(la);
          setTokenPath(tp);
          setTokenPrefix(tpr);
        }}
        onRealtimeChange={setRealtimeEnabled}
      />

      <MessageFloat
        open={msgFloat.open}
        record={msgFloat.record}
        origin={msgFloat.origin}
        people={people}
        onClose={closeMessageFloat}
      />
    </Layout>
  );
}
