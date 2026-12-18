import './styles.css'
import { CameraController, describeCameraError, listCameras } from './camera.js'
import { Scanner } from './scanner.js'
import {
  ScanSession,
  ACCEPT_ADDED,
  ACCEPT_DUPLICATE,
  ACCEPT_INVALID,
  ACCEPT_OTHER_TASK,
  ACCEPT_CONFLICT,
  TASK_KIND_FRAME,
  TASK_KIND_PLAIN,
  RECOVERY_OK,
  RECOVERY_FAILED,
} from './session.js'
import { parseQrPayload, formatIndexRanges, KIND_FRAME } from './protocol.js'
import {
  txtFileName,
  textBlob,
  downloadBlob,
  shareBlob,
  canShareFiles,
  copyText,
  imageFileToImageData,
  makeThumbnail,
} from './file.js'

// ---------------------------------------------------------------------------
// DOM 引用
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id)

const els = {
  modeSingle: $('mode-single'),
  modeContinuous: $('mode-continuous'),
  btnSettings: $('btn-settings'),
  video: $('video'),
  scanBox: $('scan-box'),
  stageFlash: $('stage-flash'),
  stageMessage: $('stage-message'),
  stageMessageTitle: $('stage-message-title'),
  stageMessageBody: $('stage-message-body'),
  btnStageRetry: $('btn-stage-retry'),
  btnStageStart: $('btn-stage-start'),
  btnPause: $('btn-pause'),
  btnSwitchCam: $('btn-switch-cam'),
  btnTorch: $('btn-torch'),
  zoomBar: $('zoom-bar'),
  debugBadge: $('debug-badge'),
  statusLine: $('status-line'),
  hintLine: $('hint-line'),

  singlePanel: $('single-panel'),
  btnSingleRescan: $('btn-single-rescan'),
  singleMeta: $('single-meta'),
  singleContent: $('single-content'),
  btnSingleCopy: $('btn-single-copy'),
  btnSingleToContinuous: $('btn-single-to-continuous'),
  singleExtra: $('single-extra'),

  continuousPanel: $('continuous-panel'),
  btnMissing: $('btn-missing'),
  btnResetTask: $('btn-reset-task'),
  taskBar: $('task-bar'),
  taskSelect: $('task-select'),
  statReceived: $('stat-received'),
  statTotal: $('stat-total'),
  statMissing: $('stat-missing'),
  statPercent: $('stat-percent'),
  progressFill: $('progress-fill'),
  progressNote: $('progress-note'),
  plainActions: $('plain-actions'),
  btnAppendDuplicate: $('btn-append-duplicate'),
  btnUndoChunk: $('btn-undo-chunk'),
  btnShowChunks: $('btn-show-chunks'),

  resultPanel: $('result-panel'),
  resultBadge: $('result-badge'),
  resultMeta: $('result-meta'),
  resultContent: $('result-content'),
  btnSaveTxt: $('btn-save-txt'),
  btnShareFile: $('btn-share-file'),
  btnCopyAll: $('btn-copy-all'),

  imageInput: $('image-input'),
  imageResults: $('image-results'),
  btnClearImages: $('btn-clear-images'),
  imagePanelNote: $('image-panel-note'),

  settingsBackdrop: $('settings-backdrop'),
  btnSettingsClose: $('btn-settings-close'),
  settingResolution: $('setting-resolution'),
  settingCropFirst: $('setting-crop-first'),
  settingVibrate: $('setting-vibrate'),
  settingBeep: $('setting-beep'),
  settingDebug: $('setting-debug'),

  infoBackdrop: $('info-backdrop'),
  infoTitle: $('info-title'),
  infoBody: $('info-body'),
  btnInfoClose: $('btn-info-close'),

  confirmBackdrop: $('confirm-backdrop'),
  confirmTitle: $('confirm-title'),
  confirmText: $('confirm-text'),
  btnConfirmCancel: $('btn-confirm-cancel'),
  btnConfirmOk: $('btn-confirm-ok'),

  toast: $('toast'),
}

// ---------------------------------------------------------------------------
// 状态
// ---------------------------------------------------------------------------

const SETTINGS_KEY = 'qms-web-settings-v1'

const defaultSettings = {
  resolution: 'auto',
  cropFirst: true,
  vibrate: true,
  beep: false,
  debug: false,
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...defaultSettings }
    return { ...defaultSettings, ...JSON.parse(raw) }
  } catch {
    return { ...defaultSettings }
  }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings))
  } catch {
    // 忽略：隐私模式下 localStorage 可能不可用。
  }
}

const state = {
  mode: 'single',
  settings: loadSettings(),
  camera: null,
  scanner: null,
  session: new ScanSession(),
  paused: false,
  cameraStarting: false,
  cameraReady: false,
  loopToken: 0,
  loopRunning: false,
  singleResult: null,
  cropNext: true,
  lastDecodeMs: 0,
  lastFrameAt: 0,
  decodeCount: 0,
  framesDecoded: 0,
  sessionVersion: 0,
  confirmResolve: null,
  toastTimer: null,
  captureCanvas: null,
  captureCtx: null,
  imageProcessing: false,
  // 纯文本协议下最近一次被判定为重复的摄像头内容；用户可手动「追加」它
  lastDuplicatePlain: null,
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function formatSize(bytes) {
  if (bytes == null) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function toast(message, duration = 1800) {
  els.toast.textContent = message
  els.toast.hidden = false
  clearTimeout(state.toastTimer)
  state.toastTimer = setTimeout(() => {
    els.toast.hidden = true
  }, duration)
}

function setStatus(text) {
  els.statusLine.textContent = text
}

function flashStage() {
  els.stageFlash.classList.add('flash')
  requestAnimationFrame(() => {
    requestAnimationFrame(() => els.stageFlash.classList.remove('flash'))
  })
}

function feedbackSuccess() {
  flashStage()
  if (state.settings.vibrate && navigator.vibrate) {
    try {
      navigator.vibrate(40)
    } catch {
      // 忽略
    }
  }
  if (state.settings.beep) playBeep()
}

let audioCtx = null
function playBeep() {
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      audioCtx = new Ctx()
    }
    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 880
    gain.gain.value = 0.06
    osc.connect(gain).connect(audioCtx.destination)
    osc.start()
    osc.stop(audioCtx.currentTime + 0.07)
  } catch {
    // 忽略
  }
}

function confirmDialog(title, message, okLabel = '确认') {
  return new Promise((resolve) => {
    els.confirmTitle.textContent = title
    els.confirmText.textContent = message
    els.btnConfirmOk.textContent = okLabel
    els.confirmBackdrop.hidden = false
    state.confirmResolve = (v) => {
      els.confirmBackdrop.hidden = true
      state.confirmResolve = null
      resolve(v)
    }
  })
}

function openInfo(title, bodyBuilder) {
  els.infoTitle.textContent = title
  els.infoBody.innerHTML = ''
  bodyBuilder(els.infoBody)
  els.infoBackdrop.hidden = false
}

// ---------------------------------------------------------------------------
// 模式与面板显示
// ---------------------------------------------------------------------------

function setMode(mode) {
  if (mode !== 'single' && mode !== 'continuous') return
  state.mode = mode
  els.modeSingle.setAttribute('aria-selected', String(mode === 'single'))
  els.modeContinuous.setAttribute('aria-selected', String(mode === 'continuous'))
  els.continuousPanel.hidden = mode !== 'continuous'
  els.singlePanel.hidden = mode !== 'single' || !state.singleResult
  if (mode === 'single') {
    renderSinglePanel()
  } else {
    renderSession()
  }
  if (mode === 'continuous' && state.paused) {
    // 切换模式不强制恢复，保持当前暂停状态即可
  }
  setStatus(defaultStatusText())
}

function defaultStatusText() {
  if (!state.cameraReady) return '点击「开启摄像头」开始扫描'
  if (state.paused) return '已暂停扫描'
  if (state.mode === 'single') return '对准一个二维码，识别后自动停止'
  return '连续扫描中：请依次展示二维码，同一张可停留片刻'
}

// ---------------------------------------------------------------------------
// 摄像头控制
// ---------------------------------------------------------------------------

function showStageMessage(title, body, { retry = false, start = false } = {}) {
  els.stageMessageTitle.textContent = title
  els.stageMessageBody.textContent = body || ''
  els.btnStageRetry.hidden = !retry
  els.btnStageStart.hidden = !start
  els.stageMessage.hidden = false
}

function hideStageMessage() {
  els.stageMessage.hidden = true
}

async function startCamera() {
  if (state.cameraStarting) return
  state.cameraStarting = true
  showStageMessage('正在开启摄像头…', '请允许浏览器使用摄像头')
  try {
    if (!state.scanner) {
      state.scanner = new Scanner()
      // 预热解码器（加载内联 WASM），失败在 decode 时会再次抛出。
      state.scanner.init().catch((err) => console.error('[scanner] init failed', err))
    }
    if (!state.camera) state.camera = new CameraController(els.video)
    const stats = await state.camera.start({
      deviceId: state.camera.currentDeviceId || undefined,
      resolution: state.settings.resolution,
    })
    state.cameraReady = true
    state.cameraStarting = false
    state.paused = false
    hideStageMessage()
    updateCameraControls()
    updateDebugBadge()
    setStatus(defaultStatusText())
    // 摄像头被系统回收/拔掉时（移动端切后台常见），给出重试入口。
    const track = state.camera.track
    if (track && track.addEventListener) {
      track.addEventListener('ended', () => {
        if (state.camera && state.camera.track !== track) return
        state.cameraReady = false
        state.loopToken += 1
        state.loopRunning = false
        if (!document.hidden) {
          showStageMessage('摄像头已断开', '摄像头可能被系统回收或被其他应用占用，请点击重试。', { retry: true })
          setStatus('摄像头已断开')
        }
      })
    }
    startLoop()
  } catch (err) {
    state.cameraStarting = false
    state.cameraReady = false
    const message = describeCameraError(err)
    const insecure = typeof window !== 'undefined' && !window.isSecureContext
    showStageMessage('无法使用摄像头', insecure ? `${message}\n\n提示：file:// 打开静态页面时，多数浏览器不是安全上下文，无法调用摄像头。请改用 PWA 安装版或本地安全来源。` : message, {
      retry: !insecure,
    })
    setStatus('摄像头未开启')
  }
}

function stopCamera() {
  state.loopToken += 1
  state.loopRunning = false
  state.cameraReady = false
  if (state.camera) state.camera.stop()
}

function updateCameraControls() {
  const cam = state.camera
  if (!cam || !state.cameraReady) {
    els.btnSwitchCam.hidden = true
    els.btnTorch.hidden = true
    els.zoomBar.hidden = true
    els.btnPause.textContent = '暂停'
    return
  }
  els.btnSwitchCam.hidden = !(cam.devices && cam.devices.length > 1)
  els.btnTorch.hidden = !cam.torchSupported
  els.btnTorch.classList.toggle('active', !!cam.torchOn)
  els.btnTorch.textContent = cam.torchOn ? '关闭手电筒' : '手电筒'
  els.btnPause.textContent = state.paused ? '继续' : '暂停'

  const presets = cam.zoomPresets()
  if (presets.length === 0) {
    els.zoomBar.hidden = true
  } else {
    els.zoomBar.hidden = false
    els.zoomBar.innerHTML = ''
    const current = typeof cam.currentZoom === 'number' ? cam.currentZoom : presets[0]
    for (const preset of presets) {
      const btn = document.createElement('button')
      btn.className = 'zoom-btn'
      btn.textContent = `${Number(preset.toFixed(1))}x`
      btn.classList.toggle('selected', Math.abs(preset - current) < 0.05)
      btn.addEventListener('click', async () => {
        await cam.setZoom(preset)
        updateCameraControls()
      })
      els.zoomBar.appendChild(btn)
    }
  }
}

function updateDebugBadge() {
  if (!state.settings.debug) {
    els.debugBadge.hidden = true
    return
  }
  els.debugBadge.hidden = false
  const cam = state.camera
  const res = cam && cam.stats ? `${cam.stats.width}×${cam.stats.height}` : '—'
  els.debugBadge.textContent =
    `流 ${res} · 解码 ${Math.round(state.lastDecodeMs)}ms · 尝试 ${state.decodeCount} · 成功 ${state.framesDecoded}`
}

async function switchCamera() {
  const cam = state.camera
  if (!cam || !state.cameraReady) return
  let devices = cam.devices
  if (!devices || devices.length < 2) {
    devices = await listCameras()
    cam.devices = devices
  }
  if (devices.length < 2) return
  const idx = devices.findIndex((d) => d.deviceId === cam.currentDeviceId)
  const next = devices[(idx + 1) % devices.length]
  const keepPaused = state.paused
  state.paused = true
  try {
    await cam.start({ deviceId: next.deviceId, resolution: state.settings.resolution })
  } catch (err) {
    state.paused = keepPaused
    toast(`切换摄像头失败：${describeCameraError(err)}`)
    return
  }
  updateCameraControls()
  updateDebugBadge()
  state.paused = keepPaused
  setStatus(defaultStatusText())
}

function togglePause() {
  if (!state.cameraReady) return
  state.paused = !state.paused
  els.btnPause.textContent = state.paused ? '继续' : '暂停'
  if (!state.paused) startLoop()
  setStatus(defaultStatusText())
}

// ---------------------------------------------------------------------------
// 解码循环
// ---------------------------------------------------------------------------

/**
 * 把扫描框（CSS 像素）映射到视频原始像素坐标。
 *
 * 视频以 object-fit: cover 显示在舞台上，存在缩放与居中裁切；
 * 扫描框在显示层用 getBoundingClientRect 取位置，再反变换到视频坐标。
 *
 * @returns {{x:number,y:number,w:number,h:number}|null} 视频原始像素坐标
 */
export function mapScanBoxToVideo(video, scanBox) {
  if (!video || !scanBox) return null
  const vw = video.videoWidth
  const vh = video.videoHeight
  const rect = video.getBoundingClientRect()
  const box = scanBox.getBoundingClientRect()
  if (vw <= 0 || vh <= 0 || rect.width <= 0 || rect.height <= 0) return null

  const scale = Math.max(rect.width / vw, rect.height / vh)
  const displayedW = vw * scale
  const displayedH = vh * scale
  const offsetX = (rect.width - displayedW) / 2
  const offsetY = (rect.height - displayedH) / 2

  let x = (box.left - rect.left - offsetX) / scale
  let y = (box.top - rect.top - offsetY) / scale
  let w = box.width / scale
  let h = box.height / scale

  // 留一点余量，确保定位图案与静区不被切掉。
  const margin = Math.max(8, Math.round(Math.min(w, h) * 0.03))
  x -= margin
  y -= margin
  w += margin * 2
  h += margin * 2

  const x0 = Math.max(0, Math.floor(x))
  const y0 = Math.max(0, Math.floor(y))
  const x1 = Math.min(vw, Math.ceil(x + w))
  const y1 = Math.min(vh, Math.ceil(y + h))
  const cw = x1 - x0
  const ch = y1 - y0
  if (cw < 64 || ch < 64) return null
  return { x: x0, y: y0, w: cw, h: ch }
}

function ensureCaptureCanvas(width, height) {
  if (!state.captureCanvas) {
    state.captureCanvas = document.createElement('canvas')
    state.captureCtx = state.captureCanvas.getContext('2d', { willReadFrequently: true })
  }
  if (state.captureCanvas.width !== width) state.captureCanvas.width = width
  if (state.captureCanvas.height !== height) state.captureCanvas.height = height
  return state.captureCtx
}

function captureRegion(region) {
  const video = els.video
  const vw = video.videoWidth
  const vh = video.videoHeight
  if (vw <= 0 || vh <= 0) return null
  let sx = 0
  let sy = 0
  let sw = vw
  let sh = vh
  if (region) {
    sx = region.x
    sy = region.y
    sw = region.w
    sh = region.h
  }
  const ctx = ensureCaptureCanvas(sw, sh)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh)
  return ctx.getImageData(0, 0, sw, sh)
}

function startLoop() {
  if (!state.cameraReady) return
  if (state.loopRunning) return
  state.loopRunning = true
  const token = ++state.loopToken
  runLoop(token)
}

async function runLoop(token) {
  while (state.loopRunning && token === state.loopToken) {
    if (state.paused || document.hidden) {
      await sleep(120)
      continue
    }
    if (!state.cameraReady || !state.scanner) {
      await sleep(120)
      continue
    }
    if (state.scanner.isBusy) {
      await sleep(16)
      continue
    }

    const started = performance.now()
    let imageData = null
    let usedCrop = false
    if (state.settings.cropFirst && state.cropNext) {
      const region = mapScanBoxToVideo(els.video, els.scanBox)
      imageData = region ? captureRegion(region) : null
      usedCrop = !!imageData
    }
    if (!imageData) {
      imageData = captureRegion(null)
      usedCrop = false
    }
    if (!imageData) {
      await sleep(100)
      continue
    }
    // 优先识别扫描框 → 下一帧整帧 → 再优先扫描框，交替进行。
    state.cropNext = !usedCrop

    try {
      const result = await state.scanner.decode(imageData)
      state.decodeCount += 1
      state.lastDecodeMs = result.ms != null ? result.ms : performance.now() - started
      if (result.text) {
        state.framesDecoded += 1
        handleDecoded(result.text, 'camera')
      }
    } catch (err) {
      console.error('[decode] failed', err)
      if (state.settings.debug) {
        setStatus(`解码出错：${err.message || err}`)
      }
      await sleep(200)
    }

    updateDebugBadge()

    if (token !== state.loopToken) break

    // 动态节流：解码越慢，间隔越短（不要再额外等待）；解码很快时留出一点间隔，
    // 让界面和下一张二维码切换有喘息时间。
    if (state.mode === 'single') {
      // 单次模式命中后会暂停，这里只处理未命中的等待。
      await sleep(Math.max(30, Math.min(150, state.lastDecodeMs * 0.5)))
    } else {
      await sleep(Math.max(20, Math.min(100, state.lastDecodeMs * 0.5)))
    }
  }
  state.loopRunning = false
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ---------------------------------------------------------------------------
// 解码结果处理
// ---------------------------------------------------------------------------

function handleDecoded(rawText, source) {
  if (state.mode === 'single' && source === 'camera') {
    setSingleResult(rawText)
    state.paused = true
    els.btnPause.textContent = '继续'
    setStatus('识别成功，已自动停止扫描')
    feedbackSuccess()
    return
  }

  // 连续模式（或来自图片的结果）进入会话。
  // 图片是用户明确逐张选择的，等同 Android 端手动「扫描下一张」，因此纯文本分片强制追加，
  // 不做内容去重（否则原文中内容相同的多张分片会被误丢）；协议帧仍按 index 去重。
  const result = state.session.accept(rawText, source === 'image' ? { force: true } : {})
  reactToAcceptResult(result, rawText, source)
}

function reactToAcceptResult(result, rawText, source = 'camera') {
  if (result.status === ACCEPT_ADDED || result.status === ACCEPT_OTHER_TASK) {
    state.lastDuplicatePlain = null
    feedbackSuccess()
    if (result.status === ACCEPT_OTHER_TASK) {
      toast(`收到其他任务的分片（${result.total ? `${result.index}/${result.total}` : '纯文本'}）`)
    }
  } else if (result.status === ACCEPT_DUPLICATE) {
    // 快速判定并跳过后续合并：不触发 flash / 震动，只更新状态文字。
    // 纯文本协议没有编号，内容相同也可能确实是一片新分片（例如原文有重复内容）——
    // 这时用户可以在下方点「追加刚识别的重复分片」手动追加（仅摄像头来源需要）。
    if (source === 'camera' && result.taskId === '__plain__') {
      state.lastDuplicatePlain = rawText
    }
    setStatus(result.reason || '重复分片，已自动忽略')
  } else if (result.status === ACCEPT_INVALID) {
    setStatus(`无效二维码：${result.reason || '无法识别'}`)
  } else if (result.status === ACCEPT_CONFLICT) {
    setStatus(result.reason || '分片冲突')
    toast(result.reason || '分片冲突')
  }

  renderSession()

  if (result.recovery && result.recovery.status === RECOVERY_OK) {
    setStatus('所有分片已接收，校验通过，数据已恢复')
    if (state.mode === 'continuous') {
      // 不弹阻塞式提示，只滚动到结果区
      els.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  } else if (result.recovery && result.recovery.status === RECOVERY_FAILED) {
    setStatus(`数据恢复失败：${result.recovery.error || '校验不通过'}`)
  }
}

// ---------------------------------------------------------------------------
// 单次结果
// ---------------------------------------------------------------------------

function setSingleResult(rawText) {
  const parsed = parseQrPayload(rawText)
  const bytes = new TextEncoder().encode(rawText).length
  state.singleResult = {
    rawText,
    parsed,
    bytes,
    at: new Date(),
  }
  renderSinglePanel()
  els.singlePanel.hidden = false
  els.singlePanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

function renderSinglePanel() {
  const sr = state.singleResult
  if (!sr) {
    els.singlePanel.hidden = true
    return
  }
  els.singleContent.textContent = sr.rawText
  els.singleMeta.innerHTML = ''
  addMeta(els.singleMeta, '内容长度', `${sr.rawText.length} 字符 / ${formatSize(sr.bytes)}`)
  addMeta(els.singleMeta, '接收时间', sr.at.toLocaleTimeString())

  els.singleExtra.textContent = ''
  if (sr.parsed.kind === KIND_FRAME) {
    const frame = sr.parsed.frame
    const err = sr.parsed.error
    if (err) {
      els.singleMeta.innerHTML = ''
      addMeta(els.singleMeta, '协议帧', '字段不合法', 'bad')
      addMeta(els.singleMeta, '原因', err, 'bad')
    } else {
      addMeta(els.singleMeta, '协议', 'JSON 帧 v' + frame.version)
      addMeta(els.singleMeta, '分片', `${frame.index} / ${frame.total}`)
      if (frame.total === 1) {
        // 单片即可恢复
        const tmp = new ScanSession()
        const res = tmp.accept(sr.rawText)
        const out = tmp.getResult(res.taskId)
        if (out.ok) {
          els.singleExtra.textContent = `单帧完整数据，已校验并恢复原文：\n\n${out.text}`
          els.singleExtra.style.whiteSpace = 'pre-wrap'
        } else {
          els.singleExtra.textContent = `恢复失败：${out.error || '未知原因'}`
        }
      } else {
        els.singleExtra.textContent =
          '这是一个多分片协议帧。请切换到「连续扫码」模式收集全部分片，或在连续任务的图片识别中批量导入。'
      }
    }
  } else {
    addMeta(els.singleMeta, '协议', '纯文本分片（无头部）')
    els.singleExtra.textContent =
      '当前生成端输出的二维码是纯文本分片，没有编号和校验。要合并多张，请使用「连续扫码」模式按顺序扫描。'
  }
}

function addMeta(container, key, value, cls = '') {
  const div = document.createElement('div')
  div.className = `meta-item ${cls}`.trim()
  const k = document.createElement('span')
  k.className = 'k'
  k.textContent = key
  const v = document.createElement('span')
  v.className = 'v'
  v.textContent = value
  v.title = value
  div.append(k, v)
  container.appendChild(div)
}

// ---------------------------------------------------------------------------
// 连续任务渲染
// ---------------------------------------------------------------------------

function renderSession() {
  const session = state.session
  const active = session.activeTask
  const progress = session.getProgress()

  // 任务选择器
  const tasks = session.listTasks()
  if (tasks.length > 1) {
    els.taskBar.hidden = false
    els.taskSelect.innerHTML = ''
    for (const t of tasks) {
      const opt = document.createElement('option')
      opt.value = t.id
      const p = session.getProgress(t.id)
      const label =
        t.kind === TASK_KIND_FRAME
          ? `任务 ${t.id.slice(0, 8)}… · ${p.received}/${p.total}`
          : `纯文本分片 · ${p.received} 片`
      opt.textContent = label + (t.id === session.activeTaskId ? '（当前）' : '')
      els.taskSelect.appendChild(opt)
    }
    els.taskSelect.value = session.activeTaskId || ''
  } else {
    els.taskBar.hidden = true
  }

  // 统计
  els.statReceived.textContent = String(progress.received)
  els.statTotal.textContent = progress.total != null ? String(progress.total) : '—'
  els.statMissing.textContent = progress.total != null ? String(progress.remaining) : '—'
  els.statPercent.textContent = progress.percent != null ? `${Math.round(progress.percent)}%` : '—'

  if (progress.kind === TASK_KIND_PLAIN) {
    // 纯文本协议没有总数：进度条只能表示「已接收」，不显示百分比。
    els.progressFill.style.width = progress.received > 0 ? '100%' : '0%'
    els.progressFill.classList.remove('complete')
    els.progressNote.textContent =
      progress.received > 0
        ? `已接收 ${progress.received} 个纯文本分片，累计 ${formatSize(progress.receivedBytes || 0)}。当前生成端协议没有分片编号，只能按扫描顺序拼接；确认全部扫完后可直接保存结果。`
        : '尚未接收任何分片。请对准生成端屏幕上的第一个二维码。'
    els.plainActions.hidden = progress.received === 0
    els.btnAppendDuplicate.hidden = !state.lastDuplicatePlain
    els.btnMissing.disabled = true
    els.btnUndoChunk.disabled = progress.received === 0
  } else if (progress.kind === TASK_KIND_FRAME) {
    const pct = progress.percent || 0
    els.progressFill.style.width = `${pct}%`
    els.progressFill.classList.toggle('complete', progress.complete && progress.recoveryStatus === RECOVERY_OK)
    els.plainActions.hidden = true
    els.btnMissing.disabled = progress.remaining === 0
    if (progress.complete) {
      if (progress.recoveryStatus === RECOVERY_OK) {
        els.progressNote.textContent = `全部 ${progress.total} 个分片已接收，MD5 校验通过，数据已恢复。`
      } else if (progress.recoveryStatus === RECOVERY_FAILED) {
        els.progressNote.textContent = `全部分片已接收，但数据恢复失败：${progress.error || '校验未通过'}`
      } else {
        els.progressNote.textContent = '全部分片已接收，正在校验…'
      }
    } else {
      const missingText = formatIndexRanges(progress.missing.slice(0, 12))
      const more = progress.missing.length > 12 ? ' …' : ''
      els.progressNote.textContent = `还差 ${progress.remaining} 个分片：${missingText}${more}。请继续扫描缺失的二维码。`
    }
  } else {
    els.progressFill.style.width = '0%'
    els.progressFill.classList.remove('complete')
    els.progressNote.textContent = '尚未接收任何分片。请对准生成端屏幕上的第一个二维码。'
    els.plainActions.hidden = true
    els.btnMissing.disabled = true
  }

  renderResultPanel()
}

function renderResultPanel() {
  const session = state.session
  const task = session.activeTask
  if (!task) {
    els.resultPanel.hidden = true
    return
  }

  const progress = session.getProgress()
  const result = session.getResult()

  if (task.kind === TASK_KIND_FRAME) {
    if (!progress.complete) {
      els.resultPanel.hidden = true
      return
    }
    els.resultPanel.hidden = false
    els.resultMeta.innerHTML = ''
    els.resultBadge.className = 'badge ' + (result.ok ? 'badge-ok' : 'badge-bad')
    els.resultBadge.textContent = result.ok ? '已恢复 · 校验通过' : '恢复失败'
    if (result.ok) {
      els.resultContent.textContent = result.text
      addMeta(els.resultMeta, '分片', `${progress.received} / ${progress.total}`)
      addMeta(els.resultMeta, '文件类型', 'text/plain (UTF-8)')
      addMeta(els.resultMeta, '文件大小', formatSize(result.bytes ? result.bytes.length : new TextEncoder().encode(result.text).length))
      addMeta(els.resultMeta, 'MD5 校验', '通过', 'ok')
      addMeta(els.resultMeta, '期望校验值', result.checksumExpected || '—')
      addMeta(els.resultMeta, '实际校验值', result.checksumActual || '—')
      els.resultContent.dataset.ok = '1'
      els.btnSaveTxt.disabled = false
      els.btnCopyAll.disabled = false
    } else {
      els.resultContent.textContent = result.error || '数据恢复失败'
      els.resultContent.dataset.ok = '0'
      addMeta(els.resultMeta, '分片', `${progress.received} / ${progress.total}`)
      addMeta(els.resultMeta, 'MD5 校验', result.checksumVerified === false ? '不匹配' : '—', 'bad')
      addMeta(els.resultMeta, '期望校验值', result.checksumExpected || '—')
      addMeta(els.resultMeta, '实际校验值', result.checksumActual || '—')
      els.btnSaveTxt.disabled = true
      els.btnCopyAll.disabled = true
    }
    els.btnShareFile.hidden = !canShareFiles()
    return
  }

  // plain 任务：有分片即可合并保存
  if (task.chunks.length === 0 || !result.ok) {
    els.resultPanel.hidden = true
    return
  }
  els.resultPanel.hidden = false
  els.resultBadge.className = 'badge badge-warn'
  els.resultBadge.textContent = '已拼接（无校验）'
  els.resultContent.textContent = result.text
  els.resultContent.dataset.ok = '1'
  els.resultMeta.innerHTML = ''
  addMeta(els.resultMeta, '分片', `${task.chunks.length} 个纯文本分片`)
  addMeta(els.resultMeta, '文件类型', 'text/plain (UTF-8)')
  addMeta(els.resultMeta, '字符数', String(result.text.length))
  addMeta(els.resultMeta, '文件大小', formatSize(result.bytes.length))
  addMeta(els.resultMeta, '完整性校验', '协议无校验字段', '')
  addMeta(els.resultMeta, '拼接方式', '按扫描顺序直接拼接')
  els.btnSaveTxt.disabled = false
  els.btnCopyAll.disabled = false
  els.btnShareFile.hidden = !canShareFiles()
}

// ---------------------------------------------------------------------------
// 会话操作
// ---------------------------------------------------------------------------

async function resetTask() {
  if (state.session.isEmpty()) {
    toast('当前没有可重置的任务')
    return
  }
  const ok = await confirmDialog(
    '重置当前任务？',
    `将清空当前任务已接收的 ${state.session.getProgress().received} 个分片。此操作不可恢复，请先确认已保存结果。`,
    '重置任务',
  )
  if (!ok) return
  state.session.reset()
  renderSession()
  setStatus(defaultStatusText())
  toast('任务已重置')
}

function showMissing() {
  const progress = state.session.getProgress()
  if (progress.kind !== TASK_KIND_FRAME) {
    toast('纯文本分片协议没有分片编号，无法计算缺失分片')
    return
  }
  openInfo('缺失分片', (body) => {
    if (progress.remaining === 0) {
      const p = document.createElement('p')
      p.textContent = '所有分片均已接收，没有缺失。'
      body.appendChild(p)
      return
    }
    const summary = document.createElement('p')
    summary.textContent = `共缺少 ${progress.remaining} 个分片，总 ${progress.total}，已接收 ${progress.received}：`
    body.appendChild(summary)
    const ranges = document.createElement('div')
    ranges.className = 'missing-ranges'
    ranges.textContent = formatIndexRanges(progress.missing)
    body.appendChild(ranges)
    const hint = document.createElement('p')
    hint.className = 'muted'
    hint.textContent = '请回到生成端翻到对应编号的二维码补扫。缺失分片补齐后会自动合并并校验。'
    body.appendChild(hint)
  })
}

function showChunks() {
  const task = state.session.activeTask
  if (!task) return
  openInfo('已接收分片', (body) => {
    const list = document.createElement('div')
    list.className = 'chunk-list'
    if (task.kind === TASK_KIND_PLAIN) {
      task.chunks.forEach((c, i) => {
        const row = document.createElement('div')
        row.className = 'chunk-row'
        row.innerHTML = `<span class="idx">#${i + 1}</span><span class="preview"></span><span class="len">${c.bytes} B</span>`
        row.querySelector('.preview').textContent = c.text.replace(/\s+/g, ' ').slice(0, 80)
        list.appendChild(row)
      })
    } else {
      const sorted = [...task.parts.keys()].sort((a, b) => a - b)
      for (const idx of sorted) {
        const data = task.parts.get(idx)
        const row = document.createElement('div')
        row.className = 'chunk-row'
        row.innerHTML = `<span class="idx">#${idx}</span><span class="preview"></span><span class="len">${data.length} 字符</span>`
        row.querySelector('.preview').textContent = data.slice(0, 60)
        list.appendChild(row)
      }
    }
    body.appendChild(list)
  })
}

function undoLastChunk() {
  const task = state.session.activeTask
  if (!task || task.kind !== TASK_KIND_PLAIN || task.chunks.length === 0) return
  const removed = task.chunks.pop()
  if (task.seenTexts) task.seenTexts.delete(removed.text)
  task.lastText = task.chunks.length ? task.chunks[task.chunks.length - 1].text : null
  task.updates += 1
  task.updatedAt = Date.now()
  renderSession()
  toast('已撤销最后一片')
}

// ---------------------------------------------------------------------------
// 保存
// ---------------------------------------------------------------------------

function currentResultText() {
  const result = state.session.getResult()
  return result.ok ? result.text : null
}

async function saveTxt() {
  const text = currentResultText()
  if (text == null) {
    toast('还没有可保存的结果')
    return
  }
  const blob = textBlob(text)
  const name = txtFileName(new Date())
  await downloadBlob(blob, name)
  toast(`已保存：${name}`)
}

async function shareFile() {
  const text = currentResultText()
  if (text == null) return
  const blob = textBlob(text)
  const name = txtFileName(new Date())
  const ok = await shareBlob(blob, name)
  if (!ok) {
    await downloadBlob(blob, name)
    toast('当前环境不支持系统分享，已改为下载')
  }
}

async function copyAll() {
  const text = currentResultText()
  if (text == null) return
  const ok = await copyText(text)
  toast(ok ? '已复制全部内容' : '复制失败，请长按内容区手动复制')
}

// ---------------------------------------------------------------------------
// 图片扫码
// ---------------------------------------------------------------------------

function setImageNote(text) {
  els.imagePanelNote.textContent = text
}

async function handleImageFiles(fileList) {
  if (state.imageProcessing) {
    toast('正在处理上一批图片，请稍候')
    return
  }
  const files = [...fileList].filter((f) => f.type.startsWith('image/'))
  if (files.length === 0) {
    if (fileList.length > 0) toast('请选择图片文件')
    return
  }
  if (!state.scanner) {
    state.scanner = new Scanner()
  }
  state.imageProcessing = true
  setImageNote(`正在处理 0 / ${files.length}（本地识别中）`)
  els.imageInput.disabled = true

  let okCount = 0
  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    setImageNote(`正在处理 ${i + 1} / ${files.length}：${file.name}`)
    const row = createImageRow(file)
    els.imageResults.appendChild(row.el)
    els.btnClearImages.hidden = false

    try {
      const thumb = await makeThumbnail(file)
      if (thumb) row.thumb.src = thumb
      await state.scanner.init()
      const imageData = await imageFileToImageData(file)
      row.setStatus('识别中…')
      const decoded = await state.scanner.decode(imageData, { tryHarder: true, tryDownscale: false })
      if (decoded.text) {
        okCount += 1
        row.setStatus(`已识别：${decoded.text.length} 字符 (${Math.round(decoded.ms)}ms)`, 'ok')
        // 图片识别结果加入当前连续任务；单次模式下同时展示单次结果。
        // 图片是用户明确选择的，纯文本分片强制追加（协议帧仍按 index 去重）。
        const acceptResult = state.session.accept(decoded.text, { force: true })
        reactToAcceptResult(acceptResult, decoded.text, 'image')
        if (state.mode === 'single') {
          setSingleResult(decoded.text)
        }
      } else {
        row.setStatus('未识别到二维码', 'bad')
      }
    } catch (err) {
      row.setStatus(`识别失败：${err.message || err}`, 'bad')
    }
    // 让出主线程，保证界面在连续处理多张图片时仍可响应
    await sleep(0)
  }

  state.imageProcessing = false
  els.imageInput.disabled = false
  els.imageInput.value = ''
  setImageNote(`本地处理完成：成功 ${okCount} / ${files.length}`)
  if (state.mode === 'continuous') renderSession()
}

function createImageRow(file) {
  const el = document.createElement('div')
  el.className = 'image-row'
  const img = document.createElement('img')
  img.alt = ''
  const info = document.createElement('div')
  info.className = 'image-info'
  const name = document.createElement('div')
  name.className = 'image-name'
  name.textContent = file.name
  const result = document.createElement('div')
  result.className = 'image-result'
  result.textContent = '等待识别'
  info.append(name, result)
  el.append(img, info)
  return {
    el,
    thumb: img,
    setStatus(text, cls = '') {
      result.textContent = text
      result.className = `image-result ${cls}`.trim()
    },
  }
}

function clearImageResults() {
  els.imageResults.innerHTML = ''
  els.btnClearImages.hidden = true
  setImageNote('本地处理，不联网')
}

// ---------------------------------------------------------------------------
// 设置面板
// ---------------------------------------------------------------------------

function openSettings() {
  els.settingResolution.value = state.settings.resolution
  els.settingCropFirst.checked = state.settings.cropFirst
  els.settingVibrate.checked = state.settings.vibrate
  els.settingBeep.checked = state.settings.beep
  els.settingDebug.checked = state.settings.debug
  els.settingsBackdrop.hidden = false
}

function closeSettings() {
  els.settingsBackdrop.hidden = true
}

function applySettingsFromForm() {
  const prevResolution = state.settings.resolution
  state.settings = {
    resolution: els.settingResolution.value,
    cropFirst: els.settingCropFirst.checked,
    vibrate: els.settingVibrate.checked,
    beep: els.settingBeep.checked,
    debug: els.settingDebug.checked,
  }
  saveSettings()
  updateDebugBadge()
  if (state.cameraReady && state.settings.resolution !== prevResolution) {
    // 分辨率需要重新协商：保留已接收数据，只重启视频流。
    const keepPaused = state.paused
    state.camera
      .start({ deviceId: state.camera.currentDeviceId || undefined, resolution: state.settings.resolution })
      .then(() => {
        state.paused = keepPaused
        updateCameraControls()
        updateDebugBadge()
        if (!keepPaused) startLoop()
      })
      .catch((err) => toast(`切换分辨率失败：${describeCameraError(err)}`))
  }
}

// ---------------------------------------------------------------------------
// 事件绑定
// ---------------------------------------------------------------------------

function bindEvents() {
  els.modeSingle.addEventListener('click', () => setMode('single'))
  els.modeContinuous.addEventListener('click', () => setMode('continuous'))

  els.btnSettings.addEventListener('click', openSettings)
  els.btnSettingsClose.addEventListener('click', closeSettings)
  els.settingsBackdrop.addEventListener('click', (e) => {
    if (e.target === els.settingsBackdrop) closeSettings()
  })
  for (const el of [
    els.settingResolution,
    els.settingCropFirst,
    els.settingVibrate,
    els.settingBeep,
    els.settingDebug,
  ]) {
    el.addEventListener('change', applySettingsFromForm)
  }

  els.btnStageStart.addEventListener('click', startCamera)
  els.btnStageRetry.addEventListener('click', startCamera)
  els.btnPause.addEventListener('click', togglePause)
  els.btnSwitchCam.addEventListener('click', switchCamera)
  els.btnTorch.addEventListener('click', async () => {
    if (!state.camera) return
    await state.camera.toggleTorch()
    updateCameraControls()
  })

  // 点击视频画面重新请求连续对焦（设备支持时）
  els.video.addEventListener('click', () => {
    if (state.camera) state.camera.requestContinuousFocus()
  })

  // 单次结果
  els.btnSingleRescan.addEventListener('click', () => {
    state.singleResult = null
    els.singlePanel.hidden = true
    state.paused = false
    els.btnPause.textContent = '暂停'
    setStatus(defaultStatusText())
    if (state.cameraReady) startLoop()
  })
  els.btnSingleCopy.addEventListener('click', async () => {
    if (!state.singleResult) return
    const ok = await copyText(state.singleResult.rawText)
    toast(ok ? '已复制到剪贴板' : '复制失败，请手动选中复制')
  })
  els.btnSingleToContinuous.addEventListener('click', () => {
    if (!state.singleResult) return
    state.session.accept(state.singleResult.rawText, { force: true })
    setMode('continuous')
    renderSession()
    toast('已加入连续扫码任务')
  })

  // 连续任务
  els.btnResetTask.addEventListener('click', resetTask)
  els.btnMissing.addEventListener('click', showMissing)
  els.btnShowChunks.addEventListener('click', showChunks)
  els.btnUndoChunk.addEventListener('click', undoLastChunk)
  els.btnAppendDuplicate.addEventListener('click', () => {
    if (!state.lastDuplicatePlain) return
    const result = state.session.accept(state.lastDuplicatePlain, { force: true })
    state.lastDuplicatePlain = null
    reactToAcceptResult(result, '', 'image')
    toast('已追加为一片')
  })
  els.taskSelect.addEventListener('change', () => {
    state.session.setActiveTask(els.taskSelect.value)
    renderSession()
  })

  // 结果操作
  els.btnSaveTxt.addEventListener('click', saveTxt)
  els.btnShareFile.addEventListener('click', shareFile)
  els.btnCopyAll.addEventListener('click', copyAll)

  // 图片
  els.imageInput.addEventListener('change', (e) => handleImageFiles(e.target.files))
  els.btnClearImages.addEventListener('click', clearImageResults)

  // 弹层关闭
  els.btnInfoClose.addEventListener('click', () => {
    els.infoBackdrop.hidden = true
  })
  els.infoBackdrop.addEventListener('click', (e) => {
    if (e.target === els.infoBackdrop) els.infoBackdrop.hidden = true
  })
  els.btnConfirmCancel.addEventListener('click', () => state.confirmResolve && state.confirmResolve(false))
  els.btnConfirmOk.addEventListener('click', () => state.confirmResolve && state.confirmResolve(true))
  els.confirmBackdrop.addEventListener('click', (e) => {
    if (e.target === els.confirmBackdrop && state.confirmResolve) state.confirmResolve(false)
  })

  document.addEventListener('visibilitychange', () => {
    // 后台时循环会自行休眠（runLoop 检查 document.hidden）；回到前台时：
    // - 若摄像头轨道已被系统回收，重新申请同一个摄像头（保留任务数据）；
    // - 否则直接恢复扫描循环。
    if (document.hidden) return
    if (!state.cameraReady) return
    if (state.camera && !state.camera.isRunning) {
      const keepPaused = state.paused
      state.camera
        .start({ deviceId: state.camera.currentDeviceId || undefined, resolution: state.settings.resolution })
        .then(() => {
          state.paused = keepPaused
          updateCameraControls()
          updateDebugBadge()
          if (!keepPaused) startLoop()
        })
        .catch((err) => {
          state.cameraReady = false
          showStageMessage('无法恢复摄像头', describeCameraError(err), { retry: true })
        })
      return
    }
    if (!state.paused) startLoop()
  })

  window.addEventListener('pagehide', () => {
    stopCamera()
  })
}

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

function registerServiceWorker() {
  // 仅在生产构建的 http(s) 安全来源下注册；file:// 单文件版没有 SW。
  if (import.meta.env && import.meta.env.DEV) return
  if (!('serviceWorker' in navigator)) return
  if (!window.isSecureContext || location.protocol === 'file:') return
  navigator.serviceWorker.register('./sw.js').catch((err) => {
    console.warn('[sw] 注册失败（不影响本次使用）', err && err.message ? err.message : err)
  })
}

function init() {
  bindEvents()
  setMode('single')
  renderSession()
  updateCameraControls()
  updateDebugBadge()
  setStatus(defaultStatusText())

  // file:// 下不是安全上下文：提前给出提示，但不阻止图片识别功能。
  const isLocalFile = location.protocol === 'file:'
  if (isLocalFile || !window.isSecureContext) {
    els.hintLine.textContent =
      '当前不是安全上下文（file:// 或 HTTP）：浏览器可能禁止摄像头。离线使用请用 PWA（HTTPS）或 localhost。图片识别仍可用。'
  }

  showStageMessage('准备就绪', '点击下方按钮开启摄像头开始扫码。所有处理均在本机完成。', {
    start: true,
  })
  registerServiceWorker()
}

if (typeof document !== 'undefined' && document.getElementById('app')) {
  init()
  // 供端到端验证脚本读取内部状态（不涉及任何网络能力）。
  window.__qms = { state, session: state.session }
}

// 供测试脚本导入
export { state, handleDecoded, handleImageFiles, renderSession }
