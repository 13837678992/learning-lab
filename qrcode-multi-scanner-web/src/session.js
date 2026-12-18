import {
  parseQrPayload,
  recoverFrameText,
  KIND_FRAME,
  KIND_PLAIN,
} from './protocol.js'

/**
 * 连续扫码任务会话。
 *
 * 职责：接收二维码原始文本 → 按协议归类到对应任务 → 去重 / 乱序 / 缺失统计 →
 * 所有分片到齐后自动合并与校验。不触碰 DOM，可单独在 Node 里测试。
 *
 * 任务（task）有两种：
 *
 * - frame：JSON 协议帧，按 frame.id 隔离，按 index 存放，天然支持乱序、去重、缺失统计、
 *   MD5 校验与 gzip 解压；
 * - plain：当前生成端实际输出的纯文本分片。协议本身没有编号 / 总数 / 校验，
 *   所以只能按扫描顺序拼接，重复内容按「与上一张相同」判定为重复（同一张二维码会被
 *   摄像头连续多帧识别到，必须忽略）。
 *
 * 会话只记录分片原文，不修改、不 trim、不拼接进存储；合并只在状态计算时按需进行。
 */

export const PLAIN_TASK_ID = '__plain__'

export const TASK_KIND_PLAIN = 'plain'
export const TASK_KIND_FRAME = 'frame'

export const RECOVERY_PENDING = 'pending'
export const RECOVERY_OK = 'ok'
export const RECOVERY_FAILED = 'failed'

/** 单次接收的结果状态。 */
export const ACCEPT_ADDED = 'added'
export const ACCEPT_DUPLICATE = 'duplicate'
export const ACCEPT_INVALID = 'invalid'
export const ACCEPT_OTHER_TASK = 'other-task'
export const ACCEPT_CONFLICT = 'conflict'

const encoder = new TextEncoder()

function emptyTask(id, kind, extra = {}) {
  return {
    id,
    kind,
    total: null,
    checksum: null,
    // frame 任务
    parts: new Map(),
    // plain 任务
    chunks: [],
    // 统计
    duplicates: 0,
    invalid: 0,
    updates: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    recovery: null,
    ...extra,
  }
}

export class ScanSession {
  constructor() {
    /** @type {Map<string, object>} */
    this.tasks = new Map()
    /** 当前正在进行的任务 id；null 表示还没有任何任务。 */
    this.activeTaskId = null
  }

  /** 当前活动任务；没有则返回 null。 */
  get activeTask() {
    return this.activeTaskId ? this.tasks.get(this.activeTaskId) || null : null
  }

  /** 所有任务（活动任务排在最前）。 */
  listTasks() {
    const list = [...this.tasks.values()]
    list.sort((a, b) => {
      if (a.id === this.activeTaskId) return -1
      if (b.id === this.activeTaskId) return 1
      return b.updatedAt - a.updatedAt
    })
    return list
  }

  setActiveTask(id) {
    if (this.tasks.has(id)) this.activeTaskId = id
  }

  /** 清空全部任务。 */
  reset() {
    this.tasks.clear()
    this.activeTaskId = null
  }

  isEmpty() {
    return this.tasks.size === 0
  }

  /**
   * 接收一张二维码的原始文本。
   *
   * @param {string} raw 二维码原始内容
   * @param {{force?: boolean}} [options] force=true 时即使与上一张相同也追加（仅 plain 任务有意义）
   * @returns {{status: string, taskId?: string, task?: object, reason?: string,
   *            index?: number, total?: number, recovery?: object}}
   */
  accept(raw, options = {}) {
    const parsed = parseQrPayload(raw)

    if (parsed.kind === KIND_PLAIN) {
      return this.#acceptPlain(parsed.text, options)
    }
    if (parsed.kind === KIND_FRAME) {
      return this.#acceptFrame(parsed.frame, parsed.error)
    }

    return { status: ACCEPT_INVALID, reason: '无法识别的二维码内容' }
  }

  #acceptPlain(text, options) {
    const taskId = PLAIN_TASK_ID
    const wasActive = this.activeTaskId
    let task = this.tasks.get(taskId)
    if (!task) {
      task = emptyTask(taskId, TASK_KIND_PLAIN, { lastText: null, seenTexts: new Set() })
      this.tasks.set(taskId, task)
    }

    // 纯文本分片没有编号：同一张二维码会被摄像头连续多帧识别到，自动播放循环时
    // 还会再次出现已经接收过的分片，所以按「内容」去重——已接收过的内容一律忽略。
    // 代价：原文本里如果恰好存在内容完全相同的两个分片（例如整片重复字符），
    // 自动模式无法区分，会当作重复跳过；这是纯文本协议缺少编号的固有限制，README 有说明。
    const isRepeat = task.seenTexts.has(text)
    if (isRepeat && !options.force) {
      task.duplicates += 1
      task.updatedAt = Date.now()
      if (this.activeTaskId === null) this.activeTaskId = taskId
      return { status: ACCEPT_DUPLICATE, taskId, task, reason: '重复分片，已自动忽略' }
    }

    const bytes = encoder.encode(text).length
    task.chunks.push({ text, bytes, receivedAt: Date.now() })
    task.seenTexts.add(text)
    task.lastText = text
    task.updates += 1
    task.updatedAt = Date.now()
    task.recovery = null

    const switched = wasActive !== null && wasActive !== taskId
    if (this.activeTaskId === null) this.activeTaskId = taskId

    return {
      status: switched ? ACCEPT_OTHER_TASK : ACCEPT_ADDED,
      taskId,
      task,
      index: task.chunks.length,
      total: null,
    }
  }

  #acceptFrame(frame, error) {
    // 字段不合法 / 版本不支持：不污染任何任务，计入会话级无效统计（若字段里能拿到合法 id）。
    if (error) {
      const id = typeof frame.id === 'string' && frame.id ? frame.id : null
      let task = id ? this.tasks.get(id) : null
      if (task) {
        task.invalid += 1
        task.updatedAt = Date.now()
        return { status: ACCEPT_INVALID, taskId: id, task, reason: error }
      }
      return { status: ACCEPT_INVALID, reason: error }
    }

    const taskId = frame.id
    let task = this.tasks.get(taskId)
    if (!task) {
      task = emptyTask(taskId, TASK_KIND_FRAME, {
        total: frame.total,
        checksum: frame.checksum,
      })
      this.tasks.set(taskId, task)
    }

    // 同一任务内 total / checksum 必须一致，否则说明数据源串了或损坏。
    if (task.total !== frame.total) {
      task.invalid += 1
      task.updatedAt = Date.now()
      return {
        status: ACCEPT_CONFLICT,
        taskId,
        task,
        reason: `分片总数不一致：任务已记录 total=${task.total}，本帧 total=${frame.total}`,
      }
    }
    if (task.checksum.toLowerCase() !== frame.checksum.toLowerCase()) {
      task.invalid += 1
      task.updatedAt = Date.now()
      return {
        status: ACCEPT_CONFLICT,
        taskId,
        task,
        reason: '校验值 checksum 与其他分片不一致',
      }
    }

    const existing = task.parts.get(frame.index)
    if (existing !== undefined) {
      if (existing === frame.data) {
        task.duplicates += 1
        task.updatedAt = Date.now()
        if (this.activeTaskId === null) this.activeTaskId = taskId
        return {
          status: ACCEPT_DUPLICATE,
          taskId,
          task,
          reason: `第 ${frame.index} 片重复，已自动忽略`,
          index: frame.index,
          total: task.total,
        }
      }
      task.invalid += 1
      task.updatedAt = Date.now()
      return {
        status: ACCEPT_CONFLICT,
        taskId,
        task,
        reason: `第 ${frame.index} 片内容冲突：同一编号收到不同数据`,
        index: frame.index,
        total: task.total,
      }
    }

    const wasActive = this.activeTaskId
    task.parts.set(frame.index, frame.data)
    task.updates += 1
    task.updatedAt = Date.now()
    task.recovery = null

    if (this.activeTaskId === null) this.activeTaskId = taskId
    const isActive = this.activeTaskId === taskId

    let recovery = null
    if (task.parts.size === task.total) {
      recovery = this.#tryRecoverFrameTask(task)
    }

    let status = ACCEPT_ADDED
    if (wasActive !== null && wasActive !== taskId) status = ACCEPT_OTHER_TASK

    return {
      status,
      taskId,
      task,
      index: frame.index,
      total: task.total,
      recovery,
      isActiveTask: isActive || wasActive === null,
    }
  }

  #tryRecoverFrameTask(task) {
    if (task.recovery && task.recovery.status !== RECOVERY_PENDING) return task.recovery
    const pieces = []
    for (let i = 1; i <= task.total; i++) {
      pieces.push(task.parts.get(i))
    }
    const joinedBase64 = pieces.join('')
    const result = recoverFrameText(joinedBase64, task.checksum)
    task.recovery = {
      status: result.ok ? RECOVERY_OK : RECOVERY_FAILED,
      joinedBase64,
      text: result.text ?? null,
      bytes: result.bytes ?? null,
      checksumExpected: task.checksum,
      checksumActual: result.checksumActual,
      checksumVerified: result.checksumVerified,
      error: result.error ?? null,
    }
    return task.recovery
  }

  /**
   * 计算某个任务的进度与缺失分片。纯查询，不修改任务。
   * @param {string} [taskId] 默认活动任务
   */
  getProgress(taskId = this.activeTaskId) {
    const task = taskId ? this.tasks.get(taskId) : null
    if (!task) {
      return {
        taskId: null,
        kind: null,
        received: 0,
        total: null,
        remaining: null,
        percent: null,
        missing: [],
        missingText: '',
        duplicates: 0,
        invalid: 0,
        complete: false,
        recoveryStatus: RECOVERY_PENDING,
      }
    }

    if (task.kind === TASK_KIND_PLAIN) {
      return {
        taskId: task.id,
        kind: TASK_KIND_PLAIN,
        received: task.chunks.length,
        total: null,
        remaining: null,
        percent: null,
        missing: [],
        missingText: '',
        duplicates: task.duplicates,
        invalid: task.invalid,
        complete: task.chunks.length > 0,
        recoveryStatus: RECOVERY_PENDING,
        receivedBytes: task.chunks.reduce((sum, c) => sum + c.bytes, 0),
      }
    }

    const received = task.parts.size
    const total = task.total
    const missing = []
    for (let i = 1; i <= total; i++) {
      if (!task.parts.has(i)) missing.push(i)
    }
    const complete = received === total
    return {
      taskId: task.id,
      kind: TASK_KIND_FRAME,
      received,
      total,
      remaining: total - received,
      percent: total > 0 ? (received / total) * 100 : 0,
      missing,
      missingText: '',
      duplicates: task.duplicates,
      invalid: task.invalid,
      complete,
      recoveryStatus: task.recovery ? task.recovery.status : RECOVERY_PENDING,
      checksumExpected: task.checksum,
      checksumActual: task.recovery ? task.recovery.checksumActual : null,
      checksumVerified: task.recovery ? task.recovery.checksumVerified : null,
      error: task.recovery ? task.recovery.error : null,
    }
  }

  /**
   * 获取某个任务的恢复结果（原文）。plain 任务按扫描顺序直接拼接；frame 任务要求
   * 全部分片到齐且 MD5 校验通过。
   *
   * @returns {{ok: boolean, text?: string, bytes?: Uint8Array, error?: string,
   *            checksumVerified?: boolean|null, checksumExpected?: string|null,
   *            checksumActual?: string|null, kind: string}}
   */
  getResult(taskId = this.activeTaskId) {
    const task = taskId ? this.tasks.get(taskId) : null
    if (!task) return { ok: false, kind: null, error: '当前没有任务' }

    if (task.kind === TASK_KIND_PLAIN) {
      if (task.chunks.length === 0) {
        return { ok: false, kind: TASK_KIND_PLAIN, error: '还没有接收任何分片' }
      }
      const text = task.chunks.map((c) => c.text).join('')
      return {
        ok: true,
        kind: TASK_KIND_PLAIN,
        text,
        bytes: encoder.encode(text),
        checksumVerified: null,
        checksumExpected: null,
        checksumActual: null,
      }
    }

    if (task.parts.size !== task.total) {
      const p = this.getProgress(task.id)
      return {
        ok: false,
        kind: TASK_KIND_FRAME,
        error: `还缺少 ${p.remaining} 个分片`,
      }
    }

    const recovery = task.recovery || this.#tryRecoverFrameTask(task)
    if (recovery.status !== RECOVERY_OK) {
      return {
        ok: false,
        kind: TASK_KIND_FRAME,
        error: recovery.error || '校验失败',
        checksumVerified: recovery.checksumVerified,
        checksumExpected: recovery.checksumExpected,
        checksumActual: recovery.checksumActual,
      }
    }

    return {
      ok: true,
      kind: TASK_KIND_FRAME,
      text: recovery.text,
      bytes: recovery.bytes,
      checksumVerified: true,
      checksumExpected: recovery.checksumExpected,
      checksumActual: recovery.checksumActual,
    }
  }
}
