import { useEffect } from "react";

/**
 * useTitleNotification —— 浏览器标签标题实时提醒。
 *
 * 行为(用户选定:未读数前缀 + 后台闪烁):
 *  - 有未读留言时,标题加前缀:`(3) 联调登记`。
 *  - 当页面切到后台(visibilityState === "hidden")且此刻有未读/新更新时,
 *    标题在 `🔴 新消息` 与正常标题之间每秒交替闪烁,吸引用户回来。
 *  - 回到前台立即停止闪烁并复原标题。
 *
 * 经典「标签页闪烁提醒」技巧:只改 document.title,无需任何权限。
 */
const BASE_TITLE = "联调登记";
const FLASH_TEXT = "🔴 新消息";
const FLASH_INTERVAL_MS = 1000;

export function useTitleNotification(totalUnread: number) {
  const baseWithCount =
    totalUnread > 0 ? `(${totalUnread > 99 ? "99+" : totalUnread}) ${BASE_TITLE}` : BASE_TITLE;

  useEffect(() => {
    let flashTimer: number | undefined;
    let toggled = false;

    const stopFlash = () => {
      if (flashTimer) {
        window.clearInterval(flashTimer);
        flashTimer = undefined;
      }
      document.title = baseWithCount;
    };

    const startFlash = () => {
      if (flashTimer) return;
      flashTimer = window.setInterval(() => {
        toggled = !toggled;
        document.title = toggled ? FLASH_TEXT : baseWithCount;
      }, FLASH_INTERVAL_MS);
    };

    const sync = () => {
      if (document.visibilityState === "hidden" && totalUnread > 0) {
        startFlash();
      } else {
        stopFlash();
      }
    };

    // 默认先把标题更新到位(含未读数前缀)
    document.title = baseWithCount;
    sync();

    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      if (flashTimer) window.clearInterval(flashTimer);
    };
  }, [baseWithCount, totalUnread]);
}
