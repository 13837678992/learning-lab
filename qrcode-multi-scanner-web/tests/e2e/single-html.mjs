// 单 HTML 自包含版本（file://）验证：
// - 本地 file:// 直接打开 dist/single.html
// - 无外部请求（只有 file:// 页面本身与 data:/blob:）
// - 内联 Worker + 内联 WASM 能否在 file:// 下完成解码
// - 记录 file:// 下摄像头 API 的真实可用性（安全上下文 / mediaDevices）
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { pathToFileURL } from 'node:url'
import { ROOT, launchBrowser, qrPngBuffer } from './helpers.mjs'

const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function main() {
  const singlePath = path.join(ROOT, 'dist', 'single.html')
  if (!fs.existsSync(singlePath)) {
    console.error('请先运行 npm run build')
    process.exit(1)
  }
  const html = fs.readFileSync(singlePath, 'utf8')
  record('单文件体积', true, `${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB`)
  record('单文件无外部 script/link 引用', !/<script[^>]+src=/i.test(html) && !/<link[^>]+href=["']https?:/i.test(html))
  record('单文件不含 manifest 外链', !/rel=["']manifest["']/.test(html))

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-single-'))
  const text = '单文件测试😀' + crypto.randomBytes(500).toString('hex')
  const pngPath = path.join(tmpDir, 'qr.png')
  fs.writeFileSync(pngPath, await qrPngBuffer(text, 1000))

  const browser = await launchBrowser()
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 900 } })
    const page = await context.newPage()
    const requests = []
    const pageErrors = []
    page.on('request', (req) => requests.push(req.url()))
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await page.goto(pathToFileURL(singlePath).href, { waitUntil: 'load' })
    await page.waitForSelector('#app')

    const env = await page.evaluate(() => ({
      secure: window.isSecureContext,
      protocol: location.protocol,
      mediaDevices: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
      sw: 'serviceWorker' in navigator,
    }))
    console.log('  [file:// 环境信息]', JSON.stringify(env))

    // 解码一张二维码（内联 Worker + 内联 WASM）
    await page.setInputFiles('#image-input', pngPath)
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 60000 })
    const rowText = await page.locator('#image-results .image-result').first().textContent()
    record('file:// 单文件：图片解码成功（内联 Worker + WASM）', rowText.includes('已识别'), rowText)

    await page.click('#mode-continuous')
    await page.waitForSelector('#continuous-panel:not([hidden])')
    const resultText = await page.locator('#result-content').textContent()
    record('file:// 单文件：恢复内容一致', resultText === text)

    // 尝试启动摄像头（file:// 下 Chrome 可能允许也可能禁止，如实记录）
    const cameraResult = await page.evaluate(async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'mediaDevices 不可用'
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true })
        stream.getTracks().forEach((t) => t.stop())
        return '可用'
      } catch (err) {
        return `不可用：${err.name} ${err.message}`
      }
    })
    console.log('  [file:// 摄像头实测]', cameraResult)
    record('file:// 单文件：页面无 JS 报错', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200))

    const external = requests.filter((u) => !u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:'))
    record('file:// 单文件：无任何外部/网络请求', external.length === 0, external.slice(0, 3).join(', '))

    // 断网模拟（file:// 本来就不需要网络）
    await context.setOffline(true)
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('#app')
    await page.click('#mode-continuous')
    await page.setInputFiles('#image-input', pngPath)
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 60000 })
    record('file:// 单文件：断网刷新后仍可解码', (await page.locator('#image-results .image-result').first().textContent()).includes('已识别'))

    await context.close()
  } finally {
    await browser.close()
  }

  // 额外验证：桌面 Chrome 在 file:// 下配合真实/模拟摄像头设备时能否走通实时扫码。
  // （无头环境没有物理摄像头，用 Chrome 的 fake media device 模拟一个设备）
  const { chromium } = await import('playwright-core')
  const { chromePath } = await import('./helpers.mjs')
  const camBrowser = await chromium.launch({
    headless: true,
    executablePath: chromePath(),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  try {
    const ctx = await camBrowser.newContext({ viewport: { width: 900, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(pathToFileURL(singlePath).href, { waitUntil: 'load' })
    await page.click('#btn-stage-start')
    const camOk = await page
      .waitForFunction(() => {
        const v = document.getElementById('video')
        return v && v.videoWidth > 0 && document.getElementById('stage-message').hidden
      }, { timeout: 12000 })
      .then(() => true)
      .catch(() => false)
    let info = ''
    if (camOk) {
      info = await page.evaluate(() => `${document.getElementById('video').videoWidth}×${document.getElementById('video').videoHeight}`)
    } else {
      info = await page.locator('#stage-message-body').textContent().catch(() => '')
    }
    record('file:// 单文件：桌面 Chrome + 模拟摄像头可启动（实测）', camOk, info)
    await ctx.close()
  } finally {
    await camBrowser.close()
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
