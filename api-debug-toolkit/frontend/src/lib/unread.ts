/**
 * 留言未读跟踪 —— 纯客户端,基于 localStorage(每个浏览器各记各的)。
 *
 * 后端在每条 record 上附带 message_count(留言总数,单调递增,留言不可删)。
 * 本地记住每条 record「上次看到的总数」(seen);未读 = max(0, total − seen)。
 * 打开聊天窗即把 seen 更新为当前 total(标记该记录全部已读)。
 *
 * 读写模式参照 MessageFloat 的 loadPos/savePos:try/catch 静默失败,
 * private mode / quota 满也不影响主流程。
 */

const STORAGE_KEY = "devtool.msg-seen";

/** recordId → 已看到的留言条数。 */
export type SeenMap = { [recordId: number]: number };

/** 从 localStorage 读已读表;失败 / 格式不对 → 空表。 */
export function loadSeen(): SeenMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const o = JSON.parse(raw);
      if (o && typeof o === "object") return o as SeenMap;
    }
  } catch {
    /* ignore */
  }
  return {};
}

function saveSeen(m: SeenMap) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(m));
  } catch {
    /* quota / private mode 静默失败 */
  }
}

/** 计算某条记录的未读数。 */
export function unreadOf(recordId: number, total: number, seen: SeenMap): number {
  return Math.max(0, total - (seen[recordId] ?? 0));
}

/**
 * 把某条记录标记为「已读到 total 条」,写回 localStorage 并返回新的 map(不可变,便于 setState)。
 * total 一般传 record.message_count。
 */
export function markRead(recordId: number, total: number, seen: SeenMap): SeenMap {
  if ((seen[recordId] ?? 0) >= total) return seen; // 没新内容,避免无谓 setState
  const next = { ...seen, [recordId]: total };
  saveSeen(next);
  return next;
}

/**
 * 一键已读:把传入的所有记录都标记为「已读到各自的 message_count」,清掉全部未读角标。
 * 只在确有变化时写回 + 返回新 map(否则返回原引用,避免无谓 setState / 重渲染)。
 */
export function markAllRead(records: { id: number; message_count: number }[], seen: SeenMap): SeenMap {
  let changed = false;
  const next: SeenMap = { ...seen };
  for (const r of records) {
    if ((next[r.id] ?? 0) < r.message_count) {
      next[r.id] = r.message_count;
      changed = true;
    }
  }
  if (!changed) return seen;
  saveSeen(next);
  return next;
}

/**
 * 这条记录的留言是否该通知「我」(用于未读角标 + 浏览器标题提醒):
 *  - 我是前端(amIFrontend)→ 所有记录都算;
 *  - 否则只有「我是该记录指定人员」时才算(record.person_id === myPersonId);
 *  - 记录没指定人员、或我不是指定人员 → 不算(不显示角标、不计入标题)。
 */
export function isMessageRelevant(
  record: { person_id: number | null },
  amIFrontend: boolean,
  myPersonId: number | null,
): boolean {
  if (amIFrontend) return true;
  return myPersonId != null && record.person_id != null && record.person_id === myPersonId;
}
