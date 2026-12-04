import { useEffect } from "react";

/**
 * 监听剪贴板:当页面被聚焦或重新可见时,读取剪贴板内容。
 * 如果内容像是从浏览器控制台复制出来的接口(fetch / curl / 纯 URL),
 * 回调 onApi(text) 会被触发一次。
 *
 * 浏览器机制: navigator.clipboard.readText() 需要 secure context + 用户手势。
 * 我们用 focus / visibilitychange 作为触发信号,等同隐式用户手势。
 * 后台标签页拿不到权限,这是预期行为。
 */
export function useClipboardSniffer(onApi: (text: string) => void) {
  useEffect(() => {
    let lastSeen = "";
    let cancelled = false;

    async function check() {
      if (cancelled) return;
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      if (typeof navigator === "undefined" || !navigator.clipboard?.readText) return; // jsdom / 非 secure
      let text: string;
      try {
        text = await navigator.clipboard.readText();
      } catch {
        return; // 浏览器拒绝(权限问题)
      }
      if (cancelled) return;
      if (!text || text === lastSeen) return;
      lastSeen = text;
      if (looksLikeApiSnippet(text)) onApi(text);
    }

    const onFocus = () => {
      void check();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void check();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    // 初次挂载:若页面已处于前台且有焦点,主动查一次(覆盖「打开就已激活」的场景)。
    if (typeof document !== "undefined" && document.hasFocus?.()) {
      void check();
    }
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [onApi]);
}

/** 简单启发式:内容看起来像是从控制台复制的接口吗? */
export function looksLikeApiSnippet(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  if (/^fetch\s*\(/i.test(s)) return true;
  if (/^curl\s+/i.test(s)) return true;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return !!u.hostname && !!u.pathname;
    } catch {
      return false;
    }
  }
  return false;
}
