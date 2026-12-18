/**
 * 摄像头管理。
 *
 * 设计要点：
 * - 优先后置摄像头；分辨率优先请求 1920×1080（ideal，非 exact，设备不支持会自动降级）。
 * - 视频流的真实分辨率 = 解码分辨率（canvas 的 width/height 取自 videoWidth/videoHeight），
 *   绝不使用 CSS 显示尺寸。
 * - 不强行设 frameRate：让设备按能力出帧，避免为了帧率把单帧分辨率压低。
 * - 对焦 / 缩放 / 手电筒全部「能力探测后再显示」，不支持的参数绝不导致启动失败。
 * - 画面方向通过 videoWidth/videoHeight 与 video 元素的实际比例自动体现：
 *   手机竖屏时浏览器通常给出旋转后的流（如 1080×1920），代码按实际维度处理。
 */

export const PREFERRED_WIDTH = 1920
export const PREFERRED_HEIGHT = 1080

export const RESOLUTION_OPTIONS = {
  auto: { width: 1920, height: 1080, label: '自动（优先 1920×1080）' },
  '720p': { width: 1280, height: 720, label: '1280×720' },
  '1440p': { width: 1920, height: 1440, label: '1920×1440' },
  '2160p': { width: 3840, height: 2160, label: '3840×2160' },
}

/**
 * 按设备能力选择约束。高分辨率只作为 ideal 请求，浏览器会给出最接近的档位；
 * 设备不支持时自动降级，绝不会因为约束过严而让启动失败。
 */
export function buildVideoConstraints(deviceId, facingMode = 'environment', resolution = 'auto') {
  const target = RESOLUTION_OPTIONS[resolution] || RESOLUTION_OPTIONS.auto
  const video = {
    width: { ideal: target.width },
    height: { ideal: target.height },
    // 不指定 frameRate：让浏览器按摄像头能力选，避免帧率约束导致降分辨率。
  }
  if (deviceId) {
    video.deviceId = { exact: deviceId }
  } else {
    video.facingMode = { ideal: facingMode }
  }
  return { audio: false, video }
}

/** 列出可用摄像头设备（需要先获得权限，label 才有意义）。 */
export async function listCameras() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  const cams = devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, i) => ({
      deviceId: d.deviceId,
      label: d.label || `摄像头 ${i + 1}`,
      facing: /back|rear|environment|后置/i.test(d.label)
        ? 'environment'
        : /front|face|前置/i.test(d.label)
          ? 'user'
          : 'unknown',
    }))
  // 后置优先排前面，便于默认选中。
  cams.sort((a, b) => (a.facing === 'environment' ? -1 : 0) - (b.facing === 'environment' ? -1 : 0))
  return cams
}

/**
 * 摄像头控制器：持有 MediaStream，提供 start/stop/切换/缩放/手电筒/对焦能力。
 */
export class CameraController {
  /**
   * @param {HTMLVideoElement} video
   */
  constructor(video) {
    this.video = video
    this.stream = null
    this.track = null
    this.devices = []
    this.currentDeviceId = null
    this.zoomRange = null
    this.torchSupported = false
    this.torchOn = false
    this.focusMode = null
    this.usingFrontCamera = false
    this.stats = {
      width: 0,
      height: 0,
      frameRate: 0,
      trackLabel: '',
    }
  }

  get isRunning() {
    return !!this.stream && this.stream.getVideoTracks().some((t) => t.readyState === 'live')
  }

  /**
   * 启动摄像头。
   * @param {{deviceId?: string, facingMode?: string}} [opts]
   */
  async start(opts = {}) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const err = new Error('当前浏览器不支持摄像头 API')
      err.name = 'NotSupportedError'
      throw err
    }
    await this.stop()

    let constraints = buildVideoConstraints(opts.deviceId, opts.facingMode || 'environment', opts.resolution || 'auto')
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints)
    } catch (firstError) {
      // 用户选择的设备不可用时回退到任意后置摄像头；权限类错误直接抛出。
      if (opts.deviceId && firstError && /NotReadable|Overconstrained|NotFound/i.test(firstError.name)) {
        constraints = buildVideoConstraints(null, opts.facingMode || 'environment', opts.resolution || 'auto')
        stream = await navigator.mediaDevices.getUserMedia(constraints)
      } else if (firstError && /OverconstrainedError/i.test(firstError.name)) {
        // 极端情况：浏览器不接受 width/height ideal 参数？降级为最基本约束。
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true })
      } else {
        throw firstError
      }
    }

    this.stream = stream
    this.track = stream.getVideoTracks()[0] || null
    this.lastResolution = opts.resolution || 'auto'
    this.video.srcObject = stream
    this.video.muted = true
    this.video.playsInline = true
    this.video.setAttribute('playsinline', '')
    this.video.setAttribute('muted', '')

    await this.#waitForVideoFrame()

    const settings = this.track && this.track.getSettings ? this.track.getSettings() : {}
    this.currentDeviceId = settings.deviceId || opts.deviceId || null
    this.stats = {
      width: this.video.videoWidth || settings.width || 0,
      height: this.video.videoHeight || settings.height || 0,
      frameRate: settings.frameRate || 0,
      trackLabel: (this.track && this.track.label) || '',
    }
    const facing = this.track && this.track.getSettings ? this.track.getSettings().facingMode : ''
    this.usingFrontCamera = facing === 'user'

    this.#detectCapabilities()
    this.devices = await listCameras()
    return this.stats
  }

  async #waitForVideoFrame() {
    const video = this.video
    try {
      await video.play()
    } catch {
      // 某些浏览器 play() 可能因自动播放策略被拒，但 srcObject 仍会出帧；
      // 继续等 loadedmetadata 即可。
    }
    if (video.readyState >= 2 && video.videoWidth > 0) return
    await new Promise((resolve, reject) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        cleanup()
        resolve()
      }
      const fail = (err) => {
        if (settled) return
        settled = true
        cleanup()
        reject(err)
      }
      const timer = setTimeout(() => {
        if (video.videoWidth > 0) done()
        else fail(new Error('摄像头已连接但迟迟没有画面，请检查权限或摄像头是否被其他应用占用'))
      }, 8000)
      const cleanup = () => {
        clearTimeout(timer)
        video.removeEventListener('loadedmetadata', check)
        video.removeEventListener('resize', check)
      }
      const check = () => {
        if (video.videoWidth > 0) done()
      }
      video.addEventListener('loadedmetadata', check)
      video.addEventListener('resize', check)
      check()
    })
  }

  #detectCapabilities() {
    const track = this.track
    if (!track || !track.getCapabilities) {
      this.zoomRange = null
      this.torchSupported = false
      this.focusMode = null
      return
    }
    const caps = track.getCapabilities()
    if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number' && caps.zoom.max > caps.zoom.min) {
      this.zoomRange = { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1 }
    } else {
      this.zoomRange = null
    }
    this.torchSupported = caps.torch === true
    this.torchOn = false
    this.focusMode = caps.focusMode ? caps.focusMode.slice() : null
    this.supportsFocusMode = !!(this.focusMode && this.focusMode.includes('continuous'))
    if (this.track.getSettings) {
      const s = this.track.getSettings()
      if (typeof s.zoom === 'number') this.currentZoom = s.zoom
      if (typeof s.torch === 'boolean') this.torchOn = s.torch
    }
  }

  /** 从设备能力推导缩放档位（逻辑与 Android 端 ZoomPresets 一致）。 */
  zoomPresets() {
    if (!this.zoomRange) return []
    const { min, max } = this.zoomRange
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return []
    const base = Math.min(Math.max(1, min), max)
    const candidates = [2, 3, 5].filter((c) => c >= base * 1.4 && c <= max)
    const result = [base, ...candidates]
    const top = result[result.length - 1]
    if (max > top && max >= base * 1.4 && max <= base * 8) result.push(max)
    const distinct = [...new Set(result.map((v) => Math.round(v * 100) / 100))].sort((a, b) => a - b)
    return distinct.length >= 2 ? distinct : []
  }

  async setZoom(value) {
    if (!this.track || !this.zoomRange) return
    const clamped = Math.min(this.zoomRange.max, Math.max(this.zoomRange.min, value))
    try {
      await this.track.applyConstraints({ advanced: [{ zoom: clamped }] })
      this.currentZoom = clamped
    } catch {
      // 设备拒绝参数时忽略，不影响扫描。
    }
  }

  async setTorch(on) {
    if (!this.track || !this.torchSupported) return
    try {
      await this.track.applyConstraints({ advanced: [{ torch: !!on }] })
      this.torchOn = !!on
    } catch {
      this.torchOn = false
    }
  }

  async toggleTorch() {
    await this.setTorch(!this.torchOn)
    return this.torchOn
  }

  /** 重新请求连续自动对焦（如果设备支持）。 */
  async requestContinuousFocus() {
    if (!this.track || !this.supportsFocusMode) return
    try {
      await this.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] })
    } catch {
      // 忽略：部分设备对 focusMode 约束会报错。
    }
  }

  /** 停止摄像头并释放轨道。 */
  async stop() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop()
    }
    this.stream = null
    this.track = null
    this.zoomRange = null
    this.torchSupported = false
    this.torchOn = false
    this.focusMode = null
    this.supportsFocusMode = false
    if (this.video) {
      this.video.srcObject = null
    }
  }

  /** 请求「下一次」摄像头在后台后回到前台时重新启动。 */
  async restart() {
    if (this.isRunning) return this.stats
    return this.start({ deviceId: this.currentDeviceId, resolution: this.lastResolution })
  }
}

/**
 * 将 getUserMedia 的错误映射成用户可读的中文说明。
 */
export function describeCameraError(err) {
  const name = err && err.name ? err.name : ''
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return '摄像头权限被拒绝。请在浏览器地址栏的站点设置中允许摄像头，然后重新尝试。'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return '没有找到可用的摄像头设备。'
    case 'NotReadableError':
    case 'TrackStartError':
      return '摄像头无法访问，可能被其他应用占用。请关闭占用摄像头的应用后重试。'
    case 'OverconstrainedError':
      return '摄像头不支持当前分辨率参数。'
    case 'SecurityError':
      return '当前页面不是安全上下文，浏览器禁止调用摄像头。请通过 HTTPS 或 localhost 打开。'
    case 'NotSupportedError':
      return '当前浏览器不支持摄像头 API。请使用新版 Chrome / Safari / Edge。'
    case 'AbortError':
      return '摄像头启动被中断，请重试。'
    default:
      return `摄像头启动失败：${err && err.message ? err.message : '未知错误'}`
  }
}
