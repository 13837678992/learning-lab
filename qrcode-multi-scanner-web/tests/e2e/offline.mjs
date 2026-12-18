// 完全断网验证（PWA）：
// 1. 通过 http://127.0.0.1 首次加载 dist（安全上下文），等待 Service Worker 完成预缓存；
// 2. 记录所有请求，确认没有任何外部（非本机）网络请求；
// 3. 浏览器上下文切到 offline 后刷新页面：页面必须能从 SW 缓存启动；
// 4. 断网状态下走「从图片识别」完整解码一条二维码并校验结果 —— 证明 WASM / Worker / 解码链路离线可用。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { ROOT, serveDir, launchBrowser, qrPngBuffer } from './helpers.mjs'

const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function main() {
  const pages = process.argv.includes('--pages')
  const mount = pages ? '/learning-lab/qrcode-multi-scanner-web/' : '/'
  const distDir = path.join(ROOT, pages ? 'site/qrcode-multi-scanner-web' : 'dist')
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    console.error('请先运行 npm run build')
    process.exit(1)
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-offline-'))
  const secretText = '离线测试😀' + crypto.randomBytes(600).toString('hex') + '\nEND'
  const pngPath = path.join(tmpDir, 'offline-qr.png')
  fs.writeFileSync(pngPath, await qrPngBuffer(secretText, 1000))

  const { server, origin } = await serveDir(distDir, { mount })
  const browser = await launchBrowser()

  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 900 } })
    let page = await context.newPage()
    const requests = []
    const pageErrors = []
    page.on('request', (req) => requests.push(req.url()))
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await page.goto(origin + mount, { waitUntil: 'load' })
    await page.waitForSelector('#app')

    // 等待 SW 安装完成并接管
    const swState = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 'unsupported'
      const reg = await navigator.serviceWorker.ready
      return reg.active ? 'active' : 'no-active'
    })
    record('Service Worker 注册并激活', swState === 'active', swState)
    await page.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('已就绪'))
    record('仅控制项目路径', await page.evaluate(async () => (await navigator.serviceWorker.ready).scope === location.href))

    const cacheInfo = await page.evaluate(async () => {
      const keys = await caches.keys()
      const out = {}
      for (const k of keys) {
        const c = await caches.open(k)
        out[k] = (await c.keys()).map((r) => new URL(r.url).pathname)
      }
      return out
    })
    const cacheNames = Object.keys(cacheInfo).filter((k) => k.startsWith('qms-web-'))
    const cachedPaths = cacheNames.length ? cacheInfo[cacheNames[0]] : []
    const hasJs = cachedPaths.some((p) => /\/assets\/.*\.js$/.test(p))
    const hasHtml = cachedPaths.includes(mount + 'index.html')
    const hasManifest = cachedPaths.includes(mount + 'manifest.webmanifest')
    record('预缓存包含 HTML / JS / manifest / 图标', hasJs && hasHtml && hasManifest, `${cachedPaths.length} 项`)
    const expected = fs.readdirSync(distDir, { recursive: true }).filter(f =>
      !['sw.js', 'single.html'].includes(f) && fs.statSync(path.join(distDir, f)).isFile())
    record('完整预缓存', expected.every(f => cachedPaths.includes(mount + f)))
    record('WASM 已内联进 JS 包（无需单独网络请求）', !cachedPaths.some((p) => p.endsWith('.wasm')))

    const external = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'))
    record('首次加载无任何外部网络请求', external.length === 0, external.slice(0, 3).join(', '))

    // 确认离线前页面的 manifest / icon 可访问（PWA 安装所需）
    const manifestOk = await page.evaluate(async () => {
      const res = await fetch('./manifest.webmanifest')
      const m = await res.json()
      return res.ok && m.name === '二维码扫描工具' && m.start_url === './' && m.scope === './' && m.icons && m.icons.length >= 2 && m.display === 'standalone'
    })
    record('manifest.webmanifest 可访问且字段完整', manifestOk)

    // ---- 断网 ----
    await context.setOffline(true)
    requests.length = 0

    const t0 = Date.now()
    await page.close()
    page = await context.newPage()
    page.on('request', req => requests.push(req.url()))
    page.on('pageerror', e => pageErrors.push(e.message))
    await page.goto(origin + mount, { waitUntil: 'load', timeout: 15000 })
    await page.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('已就绪'))
    await page.waitForSelector('#app', { timeout: 10000 })
    record('断网后重新打开页面：由 Service Worker 缓存启动成功', true, `${Date.now() - t0}ms`)
    record('断网加载无 JS 报错', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200))

    // 断网状态下解码一张真实二维码
    await page.setInputFiles('#image-input', pngPath)
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 60000 })
    const rowText = await page.locator('#image-results .image-result').first().textContent()
    record('断网状态下解码二维码成功（Worker + 内联 WASM）', rowText.includes('已识别'), rowText)

    // 单次模式也展示结果内容
    await page.click('#mode-continuous')
    await page.waitForSelector('#continuous-panel:not([hidden])')
    const resultText = await page.locator('#result-content').textContent()
    const hashA = crypto.createHash('sha256').update(Buffer.from(secretText, 'utf8')).digest('hex')
    const hashB = crypto.createHash('sha256').update(Buffer.from(resultText, 'utf8')).digest('hex')
    record('断网恢复文本与原文逐字节一致', resultText === secretText && hashA === hashB)

    // 断网下载保存 TXT
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.click('#btn-save-txt'),
    ])
    const savedPath = path.join(tmpDir, 'saved.txt')
    await download.saveAs(savedPath)
    record('断网保存 TXT 内容一致', fs.readFileSync(savedPath, 'utf8') === secretText, download.suggestedFilename())

    const offlineExternal = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'))
    record('断网全流程无外部请求', offlineExternal.length === 0, offlineExternal.slice(0, 3).join(', '))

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
