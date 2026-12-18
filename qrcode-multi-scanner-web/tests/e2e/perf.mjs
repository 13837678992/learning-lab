// 连续扫码性能与稳定性测量（Chrome 无头 + 模拟 1920×1080 摄像头流，约 12 秒）：
// 循环展示高密度二维码（1200 字节 / V29 / 133 modules），记录解码尝试次数、平均解码耗时、
// JS 堆占用变化，以及长时间运行是否出现错误。
// 注意：这是无头 Chrome + 模拟流的测量，不等同于真机摄像头与真机 CPU 表现（README 会如实标注）。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { ROOT, serveDir, launchBrowser, splitPlainText, qrPngDataUrl } from './helpers.mjs'

const FAKE_CAMERA_INIT = () => {
  const canvas = document.createElement('canvas')
  canvas.width = 1920
  canvas.height = 1080
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 1920, 1080)
  const stream = canvas.captureStream(0)
  const track = stream.getVideoTracks()[0]
  const orig = track.getSettings.bind(track)
  track.getSettings = () => ({ ...orig(), width: 1920, height: 1080, deviceId: 'fake', frameRate: 30 })
  track.getCapabilities = () => ({})
  track.applyConstraints = async () => {}
  const requestFrame = () => typeof track.requestFrame === 'function' && track.requestFrame()
  setInterval(() => requestFrame(), 33)
  window.__fake = {
    canvas,
    ctx,
    draw(img) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 1920, 1080)
      if (img) ctx.drawImage(img, 460, 40, 1000, 1000)
      requestFrame()
    },
  }
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async () => stream,
      enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'fake', label: 'Fake' }],
      addEventListener() {},
      removeEventListener() {},
    },
  })
  window.__showQr = async (dataUrl) => {
    if (!dataUrl) {
      window.__fake.draw(null)
      return
    }
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    window.__fake.draw(img)
  }
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-perf-'))
  const { server, origin } = await serveDir(path.join(ROOT, 'dist'))
  const browser = await launchBrowser()
  const pageErrors = []
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 1000 } })
    const page = await context.newPage()
    page.on('pageerror', (e) => pageErrors.push(e.message))
    await page.addInitScript(FAKE_CAMERA_INIT)
    await page.goto(origin + '/index.html', { waitUntil: 'load' })

    // 5 个不同的高密度分片循环播放
    const texts = []
    for (let i = 0; i < 5; i++) {
      let s = ''
      const unit = `性能测试-${i}-🎉abcXYZ\n`
      while (Buffer.byteLength(s + unit, 'utf8') <= 1200) s += unit
      texts.push(s)
    }
    const urls = []
    for (const t of texts) urls.push(await qrPngDataUrl(t, 1000))

    await page.click('#mode-continuous')
    await page.click('#btn-stage-start')
    await page.waitForFunction(() => document.getElementById('video').videoWidth > 0 && document.getElementById('stage-message').hidden, { timeout: 15000 })

    // 重置基线指标
    await page.evaluate(() => {
      window.__qms.state.decodeCount = 0
      window.__qms.state.framesDecoded = 0
    })
    const heap0 = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : null)
    const t0 = Date.now()
    let last = 0
    const DURATION = 12000
    const sample = async () => {
      while (Date.now() - t0 < DURATION) {
        await page.evaluate((u) => window.__showQr(u), urls[last % urls.length])
        last++
        await new Promise((r) => setTimeout(r, 900))
      }
    }
    await sample()
    const elapsed = Date.now() - t0
    const metrics = await page.evaluate(() => ({
      decodeCount: window.__qms.state.decodeCount,
      framesDecoded: window.__qms.state.framesDecoded,
      lastDecodeMs: window.__qms.state.lastDecodeMs,
      heap: performance.memory ? performance.memory.usedJSHeapSize : null,
      received: Number(document.getElementById('stat-received').textContent),
      total: window.__qms.session.getProgress().total,
    }))
    const fps = metrics.decodeCount / (elapsed / 1000)
    console.log('=== 连续扫码性能（无头 Chrome，模拟 1920×1080 摄像头，12s）===')
    console.log(`持续时间: ${(elapsed / 1000).toFixed(1)}s`)
    console.log(`解码尝试: ${metrics.decodeCount} 次（约 ${fps.toFixed(1)} 次/秒，单任务串行、不排队）`)
    console.log(`成功解码: ${metrics.framesDecoded} 次`)
    console.log(`最近一次解码耗时: ${metrics.lastDecodeMs.toFixed(1)} ms`)
    console.log(`JS 堆占用: 起始 ${(heap0 / 1024 / 1024).toFixed(1)} MB → 结束 ${(metrics.heap / 1024 / 1024).toFixed(1)} MB`)
    console.log(`已接收分片: ${metrics.received}/${metrics.total ?? '（纯文本协议无总数）'}（循环播放，重复分片被忽略）`)
    console.log(`页面错误: ${pageErrors.length ? pageErrors.join(' | ') : '无'}`)
    await context.close()
  } finally {
    await browser.close()
    server.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
  if (pageErrors?.length) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
