/**
 * 用户本地偏好(localStorage)。
 *
 * 跟「配置设置」里那些需要后端持久化的字段(前端 IP / Header 参数名)不一样,
 * 这里放的是**纯前端、按浏览器/设备隔离**的偏好,不入库不广播。
 */

const KEY_REALTIME = "devtool.realtime";

/** 读「实时更新(WebSocket 推送)」开关,默认开启。 */
export function loadRealtimeEnabled(): boolean {
  try {
    const v = window.localStorage.getItem(KEY_REALTIME);
    if (v === null) return true; // 默认开
    return v === "1";
  } catch {
    return true;
  }
}

/** 写「实时更新」开关 */
export function saveRealtimeEnabled(enabled: boolean) {
  try {
    window.localStorage.setItem(KEY_REALTIME, enabled ? "1" : "0");
  } catch {
    /* localStorage 不可用就不存,下次启动回到默认 */
  }
}
