import DecodeWorker from './decode.worker.js?worker&inline'

/**
 * 解码器前端（主线程侧）：与解码 Worker 通信，保证同一时间只有一个解码任务在执行。
 *
 * 队列策略：只保留「最新一帧」。上一帧还在解码时，新的帧直接丢弃——摄像头扫描
 * 要的是当前画面，积压旧帧只会增加延迟和内存占用。
 */
export class Scanner {
  constructor() {
    this.worker = new DecodeWorker()
    this.seq = 0
    this.pending = new Map()
    this.ready = null
    this.busy = false
    this.worker.addEventListener('message', (event) => this.#onMessage(event.data))
    this.worker.addEventListener('error', (event) => {
      for (const { reject } of this.pending.values()) reject(new Error(event.message || '解码 Worker 出错'))
      this.pending.clear()
    })
  }

  #onMessage(msg) {
    if (!msg || !msg.id) return
    const entry = this.pending.get(msg.id)
    if (!entry) return
    this.pending.delete(msg.id)
    if (msg.type === 'error') {
      entry.reject(new Error(msg.message || '解码失败'))
    } else if (msg.type === 'ready') {
      entry.resolve(true)
    } else if (msg.type === 'result') {
      entry.resolve({ text: msg.text, format: msg.format, ms: msg.ms })
    }
  }

  /** 预加载并初始化 WASM，返回 Promise。 */
  init() {
    if (this.ready) return this.ready
    this.ready = new Promise((resolve, reject) => {
      const id = ++this.seq
      this.pending.set(id, { resolve, reject })
      this.worker.postMessage({ type: 'init', id })
    })
    return this.ready
  }

  get isBusy() {
    return this.busy
  }

  /**
   * 解码一帧 RGBA 像素数据（ImageData 或同结构对象）。
   * @param {{width:number, height:number, data:Uint8ClampedArray}} imageData
   * @param {object} [options] zxing-wasm ReaderOptions 覆盖项
   * @returns {Promise<{text: string|null, format: string|null, ms: number}>}
   */
  decode(imageData, options) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq
      this.pending.set(id, { resolve, reject })
      this.busy = true
      const buffer = imageData.data.buffer
      this.worker.postMessage(
        {
          type: 'decode',
          id,
          width: imageData.width,
          height: imageData.height,
          data: buffer,
          options,
        },
        [buffer],
      )
    }).finally(() => {
      this.busy = false
    })
  }

  destroy() {
    this.worker.terminate()
    this.pending.clear()
  }
}
