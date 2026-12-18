// 摄像头路径端到端验证（Chrome 无头 + 模拟摄像头流）：
// 用 canvas.captureStream 伪造一个 1920×1080 的摄像头，通过覆盖 getUserMedia 注入；
// 页面走完整链路：getUserMedia → video → 扫描框坐标映射 → 裁剪/整帧交替 → Worker 解码 → 会话合并。
//
// 验证：高密度二维码经摄像头路径识别、连续模式自动接收/去重、暂停保留数据、重置确认、
// 缺失补扫、恢复结果与原文逐字节一致。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { ROOT, serveDir, launchBrowser, splitPlainText, qrPngDataUrl } from './helpers.mjs'

const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

const FAKE_CAMERA_INIT = () => {
  const canvas = document.createElement('canvas')
  canvas.width = 1920
  canvas.height = 1080
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const stream = canvas.captureStream(0) // 手动 requestFrame，避免自动采样与测试节奏产生竞态
  const track = stream.getVideoTracks()[0]
  const origGetSettings = track.getSettings.bind(track)
  track.getSettings = () => ({ ...origGetSettings(), width: 1920, height: 1080, deviceId: 'fake-back', facingMode: 'environment', frameRate: 15 })
  track.getCapabilities = () => ({ zoom: { min: 1, max: 4, step: 0.1 }, torch: true, focusMode: ['continuous', 'manual'] })
  track.applyConstraints = async () => {}
  const requestFrame = () => {
    if (typeof track.requestFrame === 'function') track.requestFrame()
  }
  window.__fake = {
    canvas,
    ctx,
    stream,
    currentImage: null,
    torch: false,
    zoom: 1,
    drawImage(img) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      if (img) {
        const size = 1000
        ctx.drawImage(img, (canvas.width - size) / 2, (canvas.height - size) / 2, size, size)
      }
      requestFrame()
    },
    drawBlank() {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      requestFrame()
    },
  }
  // 模拟摄像头持续出帧：每 66ms 重发当前画面（15fps）
  setInterval(() => requestFrame(), 66)
  const devices = [
    { kind: 'videoinput', deviceId: 'fake-back', label: 'Fake Back Camera', groupId: 'g1' },
    { kind: 'videoinput', deviceId: 'fake-front', label: 'Fake Front Camera', groupId: 'g1' },
  ]
  const md = navigator.mediaDevices || {}
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async (constraints) => {
        const id = constraints && constraints.video && constraints.video.deviceId && constraints.video.deviceId.exact
        if (id && id !== 'fake-back' && id !== 'fake-front') {
          const err = new Error('device not found')
          err.name = 'NotFoundError'
          throw err
        }
        return stream
      },
      enumerateDevices: async () => devices,
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  })
  window.__showQr = async (dataUrl) => {
    if (!dataUrl) {
      window.__fake.drawBlank()
      return
    }
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    window.__fake.drawImage(img)
  }
}

async function main() {
  const pages = process.argv.includes('--pages')
  const mount = pages ? '/learning-lab/qrcode-multi-scanner-web/' : '/'
  const distDir = path.join(ROOT, pages ? 'site/qrcode-multi-scanner-web' : 'dist')
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    console.error('请先运行 npm run build')
    process.exit(1)
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-cam-'))
  const { server, origin } = await serveDir(distDir, { mount })
  const browser = await launchBrowser()

  // 构造一段文本：几片不同内容 + 一个"缺失再补扫"的协议帧任务
  const sourceText = Array.from({ length: 400 }, (_, i) => `摄像头路径测试Camera-${i}-😀\n`).join('').slice(0, 6000)
  const chunks = splitPlainText(sourceText, 1200)
  const dataUrls = []
  for (const c of chunks) dataUrls.push(await qrPngDataUrl(c, 1000))

  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 1000 } })
    const page = await context.newPage()
    const pageErrors = []
    const external = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    page.on('request', (req) => {
      const u = req.url()
      if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u)
    })
    await page.addInitScript(FAKE_CAMERA_INIT)
    await page.goto(origin + mount, { waitUntil: 'load' })
    await page.waitForSelector('#app')

    await page.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('已就绪'))
    await context.setOffline(true)
    await page.reload()
    // 开启摄像头
    await page.click('#btn-stage-start')
    await page.waitForFunction(() => {
      const v = document.getElementById('video')
      return v && v.videoWidth > 0 && document.getElementById('stage-message').hidden
    }, { timeout: 15000 })
    record('模拟摄像头启动（1920×1080 流）', true)

    // 打开调试徽标以读取实际分辨率
    await page.click('#btn-settings')
    await page.click('#setting-debug')
    await page.click('#btn-settings-close')
    await page.waitForTimeout(200)
    const badge = await page.locator('#debug-badge').textContent()
    record('实际视频分辨率 1920×1080（非 CSS 尺寸）', badge.includes('1920×1080'), badge)

    // 摄像头控制：缩放档位、手电筒
    const zoomButtons = await page.locator('#zoom-bar .zoom-btn').count()
    record('缩放控件按设备能力显示', zoomButtons >= 2, `${zoomButtons} 个档位`)
    const torchVisible = await page.locator('#btn-torch').isVisible()
    record('手电筒控件按设备能力显示', torchVisible)

    // ---- 单次扫码：显示第一个分片 ----
    await page.evaluate((u) => window.__showQr(u), dataUrls[0])
    await page.waitForFunction(() => {
      const p = document.getElementById('single-panel')
      return !p.hidden && document.getElementById('single-content').textContent.length > 0
    }, { timeout: 15000 })
    const singleText = await page.locator('#single-content').textContent()
    record('单次扫码：摄像头识别高密度二维码', singleText === chunks[0], `${singleText.length} 字符`)
    const pausedText = await page.locator('#btn-pause').textContent()
    record('单次扫码命中后自动暂停扫描', pausedText === '继续', pausedText)

    // ---- 连续扫码：切到连续模式并重置已有任务 ----
    await page.click('#mode-continuous')
    await page.waitForSelector('#continuous-panel:not([hidden])')
    // 单次结果不会写入会话；直接开始连续输入
    const before = Number(await page.locator('#stat-received').textContent())
    record('单次结果不污染连续任务', before === 0)

    // 清掉画面并恢复继续
    await page.evaluate(() => window.__showQr(null))
    if ((await page.locator('#btn-pause').textContent()) === '继续') await page.click('#btn-pause')

    // 依次展示每一片，每片停留 ~600ms（约 9 帧），验证同一张码不会重复计数
    for (let i = 0; i < chunks.length; i++) {
      await page.evaluate((u) => window.__showQr(u), dataUrls[i])
      await page.waitForFunction((n) => Number(document.getElementById('stat-received').textContent) >= n, i + 1, { timeout: 15000 })
      await page.waitForTimeout(600) // 停留在同一张码上，测试重复过滤
    }
    await page.evaluate(() => window.__showQr(null))
    await sleep(400)
    const received = await page.locator('#stat-received').textContent()
    record('连续扫码：逐片接收且重复帧不增加进度', received === String(chunks.length), `received=${received} / ${chunks.length}`)

    // 结果面板
    await page.waitForSelector('#result-panel:not([hidden])', { timeout: 10000 })
    const restored = await page.locator('#result-content').textContent()
    record(
      '连续扫码合并结果与原文逐字节一致（SHA-256）',
      restored === sourceText && sha256(Buffer.from(restored, 'utf8')) === sha256(Buffer.from(sourceText, 'utf8')),
    )

    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btn-save-txt')])
    record('离线连续扫码 TXT 与原文件一致', fs.readFileSync(await download.path()).equals(Buffer.from(sourceText)))

    // 暂停保留数据
    await page.click('#btn-pause')
    await sleep(300)
    const receivedWhilePaused = await page.locator('#stat-received').textContent()
    record('暂停摄像头时保留已接收数据', receivedWhilePaused === String(chunks.length), receivedWhilePaused)

    // 暂停期间展示（重复内容）不接收
    await page.evaluate((u) => window.__showQr(u), dataUrls[chunks.length - 1])
    await sleep(500)
    const stillSame = await page.locator('#stat-received').textContent()
    record('暂停期间不进行识别', stillSame === String(chunks.length))

    // 继续扫描
    await page.click('#btn-pause')
    await page.evaluate(() => window.__showQr(null))

    // 重置任务：需二次确认
    await page.click('#btn-reset-task')
    const confirmVisible = await page.locator('#confirm-backdrop').isVisible()
    record('重置任务弹出二次确认', confirmVisible)
    await page.click('#btn-confirm-cancel')
    const afterCancel = await page.locator('#stat-received').textContent()
    record('取消重置保留数据', afterCancel === String(chunks.length))
    await page.click('#btn-reset-task')
    await page.click('#btn-confirm-ok')
    const afterReset = await page.locator('#stat-received').textContent()
    record('确认重置清空任务', afterReset === '0')

    // ---- 协议帧任务的摄像头路径：乱序 + 缺失 + 补扫 ----
    const { buildFrames } = await import('./frame-fixtures.mjs')
    // 随机内容不可压缩，保证 base64 足够长、分成多帧
    const frameText = Array.from({ length: 900 }, () => crypto.randomBytes(8).toString('hex')).join('')
    const frames = buildFrames(frameText, 150)
    const frameUrls = []
    for (const f of frames) frameUrls.push(await qrPngDataUrl(f, 1000))
    record('协议帧数量', frames.length >= 3, `${frames.length} 帧`)

    // 先扫 2..N（缺第 1 帧）
    for (let i = 1; i < frames.length; i++) {
      await page.evaluate((u) => window.__showQr(u), frameUrls[i])
      await page.waitForFunction((n) => Number(document.getElementById('stat-received').textContent) >= n, i, { timeout: 15000 })
    }
    await page.evaluate(() => window.__showQr(null))
    await sleep(400)
    const missingCount = await page.locator('#stat-missing').textContent()
    const totalCount = await page.locator('#stat-total').textContent()
    record('乱序接收：缺失 1 片', missingCount === '1' && totalCount === String(frames.length), `missing=${missingCount} total=${totalCount}`)
    const resultHidden = await page.locator('#result-panel').isHidden()
    record('缺分片时不展示恢复结果', resultHidden)

    // 补扫第 1 帧
    await page.evaluate((u) => window.__showQr(u), frameUrls[0])
    await page.waitForSelector('#result-panel:not([hidden])', { timeout: 15000 })
    const frameRestored = await page.locator('#result-content').textContent()
    const badgeText = await page.locator('#result-badge').textContent()
    record('补扫缺失分片后自动合并并校验通过', frameRestored === frameText && badgeText.includes('校验通过'), badgeText)

    // ---- 切换到前置摄像头（保留数据）----
    await page.click('#btn-switch-cam')
    await sleep(800)
    const afterSwitch = await page.locator('#stat-received').textContent()
    record('切换摄像头保留已接收数据', afterSwitch === String(frames.length))

    // ---- 页面后台/前台切换 ----
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await sleep(300)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await sleep(500)
    record('后台/前台切换后页面无错误', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200))

    record('摄像头路径无外部网络请求', external.length === 0, external.join(', ').slice(0, 200))

    await context.close()
  } finally {
    await browser.close()
    server.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length} 通过，${failed.length} 失败`)
  if (failed.length) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
