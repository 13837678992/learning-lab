import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { App, Button, Empty, Image, Input, Modal } from "antd";
import {
  CloseOutlined,
  DragOutlined,
  SendOutlined,
  WarningOutlined,
} from "@ant-design/icons";

import * as api from "@/api/client";
import type { Message } from "@/api/client";
import type { Person, Record as ApiRecord } from "@/types";
import type { FloatOrigin } from "@/App";
import { useReconnectingWebSocket } from "@/hooks/useReconnectingWebSocket";
import { formatChatTime, truncate } from "@/lib/format";
import { GRADIENT_PRIMARY, MONO } from "@/theme";

/**
 * MessageFloat —— 卡片「留言」弹出的悬浮聊天窗。
 *
 * 关键功能:
 *  1. 可拖动:头部按下整窗跟随;四向拖拽缩放(左/右/下 + 四角),位置与尺寸都实时存 localStorage;
 *  2. 当前用户识别:打开时 GET /api/whoami,识别成功自己气泡右对齐,失败顶部红条 + 禁用发送;
 *  3. 留言实时:自愈式 WebSocket(心跳 + 断线重连 + 回前台重连),hello 拉历史、message 增量追加;
 *  4. 开/关动画:framer-motion 从触发按钮位置缩放展开 / 回缩(transform-origin 指向按钮中心);
 *  5. 用 fixed + Portal 渲染到 body,避免被父级 transform/卡片背景遮挡。
 */
interface MessageFloatProps {
  open: boolean;
  record: ApiRecord | null;
  /** 触发按钮位置(留言按钮中心),用于开窗动画 transform-origin。 */
  origin?: FloatOrigin | null;
  people: Person[];
  onClose: () => void;
}

const DEFAULT_W = 340;
const DEFAULT_H = 480;
const MIN_W = 280;
const MIN_H = 320;
const POS_STORAGE_KEY = "devtool.msg-float.pos";
const SIZE_STORAGE_KEY = "devtool.msg-float.size";

interface Size {
  w: number;
  h: number;
}
interface Pos {
  x: number;
  y: number;
}

/** 视口内的最大尺寸(留 20px 余量)。 */
function maxSize(): Size {
  return { w: Math.max(MIN_W, window.innerWidth - 20), h: Math.max(MIN_H, window.innerHeight - 20) };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 从 localStorage 读上次尺寸(失败 / 越界 → 默认,并夹到视口内)。 */
function loadSize(): Size {
  const mx = maxSize();
  try {
    const raw = localStorage.getItem(SIZE_STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (typeof s?.w === "number" && typeof s?.h === "number" && Number.isFinite(s.w) && Number.isFinite(s.h)) {
        return { w: clamp(s.w, MIN_W, mx.w), h: clamp(s.h, MIN_H, mx.h) };
      }
    }
  } catch {
    /* ignore */
  }
  return { w: DEFAULT_W, h: DEFAULT_H };
}

function saveSize(s: Size) {
  try {
    localStorage.setItem(SIZE_STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** 默认位置:视口中央(夹在视口内)。 */
function defaultPos(size: Size): Pos {
  return {
    x: Math.max(20, (window.innerWidth - size.w) / 2),
    y: Math.max(20, (window.innerHeight - size.h) / 2),
  };
}

/** 从 localStorage 读上次位置(失败 / 越界 → 默认中央)。 */
function loadPos(size: Size): Pos {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (typeof p?.x === "number" && typeof p?.y === "number" && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        return {
          x: clamp(p.x, 0, Math.max(0, window.innerWidth - size.w)),
          y: clamp(p.y, 0, Math.max(0, window.innerHeight - 60)),
        };
      }
    }
  } catch {
    /* ignore */
  }
  return defaultPos(size);
}

function savePos(p: Pos) {
  try {
    localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

// 6 色调色板,根据 person.id 哈希取一个,稳定不变。
const AVATAR_PALETTE = [
  { bg: "#0891B2", fg: "#fff" },
  { bg: "#6366F1", fg: "#fff" },
  { bg: "#F59E0B", fg: "#fff" },
  { bg: "#10B981", fg: "#fff" },
  { bg: "#EC4899", fg: "#fff" },
  { bg: "#0EA5E9", fg: "#fff" },
];

function avatarColor(personId: number) {
  return AVATAR_PALETTE[personId % AVATAR_PALETTE.length];
}

function firstChar(name: string): string {
  const t = (name ?? "").trim();
  return t ? t[0] : "?";
}

/** 缩放手柄方向。 */
type ResizeDir = "e" | "w" | "s" | "ne" | "nw" | "se" | "sw";
const RESIZE_HANDLES: { dir: ResizeDir; cls: string }[] = [
  { dir: "e", cls: "msg-float__rz msg-float__rz--e" },
  { dir: "w", cls: "msg-float__rz msg-float__rz--w" },
  { dir: "s", cls: "msg-float__rz msg-float__rz--s" },
  { dir: "ne", cls: "msg-float__rz msg-float__rz--ne" },
  { dir: "nw", cls: "msg-float__rz msg-float__rz--nw" },
  { dir: "se", cls: "msg-float__rz msg-float__rz--se" },
  { dir: "sw", cls: "msg-float__rz msg-float__rz--sw" },
];

export default function MessageFloat({ open, record, origin, people, onClose }: MessageFloatProps) {
  const { message } = App.useApp();
  const reduceMotion = useReducedMotion();

  const [size, setSize] = useState<Size>(loadSize);
  const [pos, setPos] = useState<Pos>(() => loadPos(loadSize()));
  const [drag, setDrag] = useState<null | { ox: number; oy: number }>(null);
  const [resize, setResize] = useState<null | {
    dir: ResizeDir;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    startLeft: number;
    startTop: number;
  }>(null);

  const [messages, setMessages] = useState<Message[]>([]);
  const [me, setMe] = useState<Person | null>(null);
  const [myIp, setMyIp] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  /** 当前正在引用的消息(发送后清空)。 */
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  /** 待确认发送的粘贴图片(开着确认弹窗);url 是预览用的 objectURL。 */
  const [pending, setPending] = useState<{ file: File; url: string } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  // TextArea 实例引用:发送后用它 .focus() 让输入框保持聚焦(可连发)。
  const inputRef = useRef<any>(null);

  // 打开 / 切换 record:清空旧消息 + 拉 whoami 识别身份
  useEffect(() => {
    if (!open || !record) return;
    let cancelled = false;
    setMessages([]);
    setReplyTo(null);
    setLoading(true);
    (async () => {
      try {
        const w = await api.getWhoami();
        if (cancelled) return;
        setMe(w.person);
        setMyIp(w.ip);
      } catch {
        /* whoami 失败不致命,WS 仍会连;发送时再提示 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, record?.id]);

  // 自愈式留言 WS:打开才连;hello → 拉历史,message → 增量追加。
  const wsPath = record ? `/api/records/${record.id}/ws` : "";
  const handleWs = useCallback(
    (data: unknown) => {
      const payload = data as { type?: string; message?: Message };
      if (!record) return;
      if (payload?.type === "hello") {
        // (重)连成功 → 拉一次最新历史(也补上断线期间错过的留言)
        api
          .listMessages(record.id)
          .then((msgs) => setMessages(msgs))
          .catch((e) => message.error(e instanceof api.ApiError ? e.message : "加载留言失败"))
          .finally(() => setLoading(false));
        return;
      }
      if (payload?.type === "message" && payload.message) {
        const m = payload.message;
        setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      }
    },
    [record?.id, message],
  );
  useReconnectingWebSocket({
    path: wsPath,
    enabled: open && !!record,
    onMessage: handleWs,
  });

  // 新消息自动滚到底
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const t = window.setTimeout(() => {
      el.scrollTop = el.scrollHeight;
    }, 0);
    return () => window.clearTimeout(t);
  }, [messages, loading, open]);

  // ESC 关闭
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // 粘贴图片:只要聊天窗开着,在页面任意位置 Ctrl+V 图片都拦下来 → 弹二次确认(不必先聚焦输入框)。
  useEffect(() => {
    if (!open || !record) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.kind === "file" && it.type.startsWith("image/")) {
          const file = it.getAsFile();
          if (file) {
            e.preventDefault();
            setPending((prev) => {
              if (prev) URL.revokeObjectURL(prev.url);
              return { file, url: URL.createObjectURL(file) };
            });
          }
          return;
        }
      }
    };
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("paste", onPaste);
      // 关窗 / 切换 record 时清掉未确认的待发图片
      setPending((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return null;
      });
    };
  }, [open, record?.id]);

  // 拖动(整窗)
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: MouseEvent) => {
      setPos({
        x: clamp(e.clientX - drag.ox, 0, window.innerWidth - size.w),
        y: clamp(e.clientY - drag.oy, 0, window.innerHeight - 60),
      });
    };
    const onUp = () => {
      setDrag(null);
      setPos((cur) => {
        savePos(cur);
        return cur;
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [drag, size.w]);

  // 缩放(四向 + 四角)
  useEffect(() => {
    if (!resize) return;
    const onMove = (e: MouseEvent) => {
      const r = resize;
      const dx = e.clientX - r.startX;
      const dy = e.clientY - r.startY;
      const mx = maxSize();
      let w = r.startW;
      let h = r.startH;
      let left = r.startLeft;
      let top = r.startTop;
      if (r.dir.includes("e")) w = clamp(r.startW + dx, MIN_W, mx.w);
      if (r.dir.includes("w")) w = clamp(r.startW - dx, MIN_W, mx.w);
      if (r.dir.includes("s")) h = clamp(r.startH + dy, MIN_H, mx.h);
      if (r.dir.includes("n")) h = clamp(r.startH - dy, MIN_H, mx.h);
      // 左 / 上边:尺寸变化要反向挪动 left/top,保持对边不动
      if (r.dir.includes("w")) left = r.startLeft + (r.startW - w);
      if (r.dir.includes("n")) top = r.startTop + (r.startH - h);
      left = clamp(left, 0, Math.max(0, window.innerWidth - w));
      top = clamp(top, 0, Math.max(0, window.innerHeight - h));
      setSize({ w, h });
      setPos({ x: left, y: top });
    };
    const onUp = () => {
      setResize(null);
      setSize((s) => {
        saveSize(s);
        return s;
      });
      setPos((p) => {
        savePos(p);
        return p;
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [resize]);

  // 视口大小变化时夹一下位置与尺寸,别飘出 / 撑爆屏外
  useEffect(() => {
    const onResize = () => {
      const mx = maxSize();
      setSize((s) => ({ w: clamp(s.w, MIN_W, mx.w), h: clamp(s.h, MIN_H, mx.h) }));
      setPos((p) => ({
        x: clamp(p.x, 0, Math.max(0, window.innerWidth - size.w)),
        y: clamp(p.y, 0, window.innerHeight - 60),
      }));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [size.w]);

  const personOf = useCallback((pid: number) => people.find((p) => p.id === pid), [people]);

  /** 渲染气泡里的「被引用消息」小块。原消息已删/过期则提示。 */
  const renderQuotedRef = (replyToId: number) => {
    const q = messages.find((x) => x.id === replyToId);
    const qName = q ? personOf(q.person_id)?.name || `用户#${q.person_id}` : "";
    const qText = !q ? "原消息已删除" : q.kind === "image" ? "[图片]" : truncate(q.content, 40);
    return (
      <div className="msg-quote-ref">
        {q && <span className="msg-quote-ref__name">{qName}</span>}
        <span className="msg-quote-ref__text">{qText}</span>
      </div>
    );
  };

  async function handleSend() {
    const text = input.trim();
    if (!text || !record || sending) return;
    if (!me) {
      message.error(`无法识别你的 IP (${myIp}),无法发送。请先在「人员管理」中添加对应 IP`);
      return;
    }
    setSending(true);
    try {
      await api.sendMessage(record.id, text, replyTo?.id ?? null);
      setInput("");
      setReplyTo(null);
      const fresh = await api.listMessages(record.id);
      setMessages(fresh);
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "发送失败");
    } finally {
      setSending(false);
      refocusInput();
    }
  }

  /** 发送一张图片(粘贴触发)。沿用当前的引用(若有)。 */
  async function sendImage(file: File | Blob) {
    if (!record || sending) return;
    if (!me) {
      message.error(`无法识别你的 IP (${myIp}),无法发送。请先在「人员管理」中添加对应 IP`);
      return;
    }
    setSending(true);
    try {
      await api.uploadMessageImage(record.id, file, replyTo?.id ?? null);
      setReplyTo(null);
      const fresh = await api.listMessages(record.id);
      setMessages(fresh);
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "图片发送失败");
    } finally {
      setSending(false);
      refocusInput();
    }
  }

  /** 发送后把焦点还给输入框(下一帧,等 sending 解除、控件可交互)。 */
  function refocusInput() {
    window.setTimeout(() => inputRef.current?.focus?.(), 0);
  }

  /** 清掉待确认图片(并释放预览 objectURL)。 */
  function clearPending() {
    setPending((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  }

  /** 确认发送待确认的粘贴图片。 */
  async function confirmSendImage() {
    if (!pending) return;
    const file = pending.file;
    clearPending();
    await sendImage(file);
  }

  function startDrag(e: React.MouseEvent) {
    if (e.button !== 0) return;
    setDrag({ ox: e.clientX - pos.x, oy: e.clientY - pos.y });
  }

  function startResize(dir: ResizeDir, e: React.MouseEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setResize({
      dir,
      startX: e.clientX,
      startY: e.clientY,
      startW: size.w,
      startH: size.h,
      startLeft: pos.x,
      startTop: pos.y,
    });
  }

  const recordTitle = record
    ? record.title || record.url || record.missing_name || `记录 #${record.id}`
    : "";

  // 开窗动画的 transform-origin:指向触发按钮中心(相对浮窗左上角)。
  const originStyle =
    origin != null
      ? `${clamp(origin.x - pos.x, 0, size.w)}px ${clamp(origin.y - pos.y, 0, size.h)}px`
      : "center center";

  return createPortal(
    <AnimatePresence>
      {open && record && (
        <motion.div
          className="msg-float"
          style={{
            position: "fixed",
            left: pos.x,
            top: pos.y,
            width: size.w,
            height: size.h,
            zIndex: 1000,
            transformOrigin: originStyle,
          }}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
          transition={{ duration: reduceMotion ? 0.12 : 0.18, ease: "easeOut" }}
        >
          {/* 头部(可拖) */}
          <div
            className="msg-float__head"
            onMouseDown={startDrag}
            style={{ cursor: drag ? "grabbing" : "grab" }}
          >
            <DragOutlined style={{ opacity: 0.5, marginRight: 4 }} />
            <span className="msg-float__title">{recordTitle}</span>
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              onMouseDown={(e) => e.stopPropagation()}
              style={{ marginLeft: "auto" }}
              aria-label="关闭留言窗"
            />
          </div>

          {/* 未识别身份时,顶部红条 */}
          {!me && (
            <div className="msg-float__warn">
              <WarningOutlined style={{ marginRight: 6 }} />
              无法识别你的 IP (<span className="mono">{myIp || "?"}</span>),请先在「人员管理」中添加对应 IP 后再发言。
            </div>
          )}

          {/* 消息列表 */}
          <div className="msg-float__list" ref={listRef}>
            {loading ? (
              <div className="msg-float__loading">加载中…</div>
            ) : messages.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="暂无留言,说点什么吧"
                style={{ marginTop: 60 }}
              />
            ) : (
              messages.map((m) => {
                const isMe = me != null && m.person_id === me.id;
                const p = personOf(m.person_id);
                const label = p?.name || `用户#${m.person_id}`;
                const ac = avatarColor(m.person_id);
                return (
                  <div
                    key={m.id}
                    className={`msg-bubble-row ${isMe ? "msg-bubble-row--me" : "msg-bubble-row--other"}`}
                  >
                    {!isMe && (
                      <div className="msg-avatar" style={{ background: ac.bg, color: ac.fg }} title={label}>
                        {firstChar(label)}
                      </div>
                    )}
                    <div className="msg-bubble-stack">
                      {!isMe && <div className="msg-bubble-name">{label}</div>}
                      <div
                        className={`msg-bubble ${isMe ? "msg-bubble--me" : "msg-bubble--other"}${
                          m.kind === "image" ? " msg-bubble--image" : ""
                        }`}
                      >
                        {m.reply_to != null && renderQuotedRef(m.reply_to)}
                        {m.kind === "image" ? (
                          <Image
                            src={api.imageUrl(m.id)}
                            alt="图片留言"
                            style={{ maxWidth: 200, maxHeight: 220, borderRadius: 6, display: "block" }}
                          />
                        ) : (
                          m.content
                        )}
                      </div>
                      <div className="msg-bubble-time">
                        <span>{formatChatTime(m.created_at)}</span>
                        <button
                          type="button"
                          className="msg-quote-btn"
                          onClick={() => setReplyTo(m)}
                          title="引用这条消息"
                        >
                          引用
                        </button>
                      </div>
                    </div>
                    {isMe && (
                      <div className="msg-avatar" style={{ background: ac.bg, color: ac.fg }} title={label}>
                        {firstChar(label)}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* 输入区:可选「引用」条 + 输入行 */}
          <div className="msg-float__foot">
            {replyTo && (
              <div className="msg-reply-bar">
                <span className="msg-reply-bar__text">
                  引用 {personOf(replyTo.person_id)?.name || `用户#${replyTo.person_id}`}:
                  {replyTo.kind === "image" ? "[图片]" : truncate(replyTo.content, 30)}
                </span>
                <Button
                  type="text"
                  size="small"
                  icon={<CloseOutlined />}
                  onClick={() => setReplyTo(null)}
                  aria-label="取消引用"
                />
              </div>
            )}
            <div className="msg-float__foot-row">
              <Input.TextArea
                ref={inputRef}
                autoSize={{ minRows: 2, maxRows: 6 }}
                placeholder={me ? "输入留言,回车发送(可直接粘贴图片);Shift+Enter 换行" : "未识别身份,无法发送"}
                value={input}
                disabled={!me}
                onChange={(e) => setInput(e.target.value)}
                onPressEnter={(e) => {
                  if (!e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                style={{ fontFamily: MONO, fontSize: 13 }}
              />
              <Button
                type="primary"
                className="btn-primary-gradient"
                icon={<SendOutlined />}
                onClick={() => void handleSend()}
                loading={sending}
                disabled={!me || !input.trim()}
                aria-label="发送"
                style={{ marginLeft: 8 }}
              />
            </div>
          </div>

          {/* 四向 + 四角缩放手柄 */}
          {RESIZE_HANDLES.map((h) => (
            <div key={h.dir} className={h.cls} onMouseDown={(e) => startResize(h.dir, e)} />
          ))}

          {/* 粘贴图片二次确认 */}
          <Modal
            open={!!pending}
            title="发送这张图片?"
            onOk={() => void confirmSendImage()}
            onCancel={clearPending}
            okText="发送"
            cancelText="取消"
            okButtonProps={{ className: "btn-primary-gradient", loading: sending }}
            zIndex={1100}
            destroyOnHidden
          >
            {pending && (
              <img
                src={pending.url}
                alt="待发送图片"
                style={{ maxWidth: "100%", maxHeight: 360, display: "block", margin: "0 auto", borderRadius: 8 }}
              />
            )}
          </Modal>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

// 用 GRADIENT_PRIMARY 让 antd btn-primary-gradient 在外层能拿到;留个引用避免 tree-shake 抱怨
void GRADIENT_PRIMARY;
