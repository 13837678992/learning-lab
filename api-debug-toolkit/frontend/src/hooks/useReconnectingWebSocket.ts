import { useEffect, useRef } from "react";

/**
 * useReconnectingWebSocket —— 自愈式 WebSocket。
 *
 * 解决的核心问题:移动端把页面切到后台再切回来时,系统会冻结 JS 定时器、
 * 挂起 socket,原生 WebSocket 不会自动重连 → 回前台后漏掉所有实时更新。
 *
 * 自愈策略(组合拳):
 *  1. 断线指数退避重连:onclose/onerror → 1s,2s,4s… 上限 15s;连上后归零。
 *  2. 回前台 / 网络恢复 / 窗口聚焦立即重连(visibilitychange / online / focus)——
 *     这是修复移动端后台问题的关键:回前台先判断 socket 是否还活着,
 *     死了(或长时间没收到数据,疑似半开)立刻重建连接。
 *  3. 应用层心跳:每 25s 发一帧文本,既保活 NAT/代理,也能让浏览器更早
 *     发现「半开」连接(对端已断但本地还以为 OPEN)从而触发 onclose → 重连。
 *     后端 readPump 读到后直接丢弃即可,无需回应。
 *
 * 用法:
 *   useReconnectingWebSocket({
 *     path: "/api/records/ws",
 *     onMessage: (data) => { ... },
 *   });
 *
 * 回调用 ref 存,身份变化不会触发重连;只有 path / enabled 变化才重连。
 */
interface Options {
  /** WebSocket 路径(相对,自动按当前页面协议拼 ws/wss + host),如 "/api/records/ws"。 */
  path: string;
  /** 收到一帧并 JSON.parse 成功后回调。解析失败的帧静默忽略。 */
  onMessage: (data: unknown) => void;
  /** 每次(重)连成功(onopen)后回调,可用来拉一次全量做兜底。 */
  onOpen?: () => void;
  /** false 时不连接(已连则断开)。用于「浮窗打开才连」这类场景。默认 true。 */
  enabled?: boolean;
}

const HEARTBEAT_MS = 25_000;
const MAX_BACKOFF_MS = 15_000;
/** 回前台时,若 socket 距上次收到数据超过这个时长,视为可疑半开,主动重建。 */
const STALE_MS = 30_000;

export function useReconnectingWebSocket({ path, onMessage, onOpen, enabled = true }: Options) {
  const onMessageRef = useRef(onMessage);
  const onOpenRef = useRef(onOpen);
  onMessageRef.current = onMessage;
  onOpenRef.current = onOpen;

  useEffect(() => {
    if (!enabled) return;

    let ws: WebSocket | null = null;
    let disposed = false;
    let retry = 0;
    let lastRecvAt = Date.now();
    let reconnectTimer: number | undefined;
    let heartbeatTimer: number | undefined;

    const stopHeartbeat = () => {
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    };

    const startHeartbeat = () => {
      stopHeartbeat();
      heartbeatTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send("ping");
          } catch {
            /* 发送失败说明连接已坏,浏览器随后会触发 onclose → 重连 */
          }
        }
      }, HEARTBEAT_MS);
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** retry);
      retry += 1;
      reconnectTimer = window.setTimeout(connect, delay);
    };

    /** 拆掉旧 socket 的回调再关闭,避免它的 onclose 又排一次重连。 */
    const closeQuietly = (sock: WebSocket | null) => {
      if (!sock) return;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        sock.close();
      } catch {
        /* ignore */
      }
    };

    function connect() {
      if (disposed) return;
      const proto = window.location.protocol === "https:" ? "wss" : "ws";
      try {
        ws = new WebSocket(`${proto}://${window.location.host}${path}`);
      } catch {
        scheduleReconnect();
        return;
      }
      ws.onopen = () => {
        retry = 0;
        lastRecvAt = Date.now();
        startHeartbeat();
        onOpenRef.current?.();
      };
      ws.onmessage = (ev) => {
        lastRecvAt = Date.now();
        try {
          onMessageRef.current(JSON.parse(ev.data));
        } catch {
          /* 忽略非 JSON 帧 */
        }
      };
      ws.onerror = () => {
        /* 紧跟着会触发 onclose,统一在那里处理重连 */
      };
      ws.onclose = () => {
        stopHeartbeat();
        if (!disposed) scheduleReconnect();
      };
    }

    /** 立即重建连接(归零退避计数)。 */
    const forceReconnect = () => {
      if (disposed) return;
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
      retry = 0;
      const old = ws;
      ws = null;
      closeQuietly(old);
      connect();
    };

    /** 回前台 / 联网 / 聚焦:确保连接是新鲜可用的。 */
    const ensureFresh = () => {
      if (disposed) return;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        forceReconnect();
      } else if (Date.now() - lastRecvAt > STALE_MS) {
        // 仍显示 OPEN 但很久没数据,后台冻结后常见的「假活」,直接重建。
        forceReconnect();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") ensureFresh();
    };

    connect();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", ensureFresh);
    window.addEventListener("focus", ensureFresh);

    return () => {
      disposed = true;
      stopHeartbeat();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", ensureFresh);
      window.removeEventListener("focus", ensureFresh);
      closeQuietly(ws);
      ws = null;
    };
  }, [path, enabled]);
}
