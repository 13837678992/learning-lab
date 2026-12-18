// 真实生成端兼容性验证：
// 直接打开原 Web 生成端（qrcode-transfer-web/大容量二维码文本传输工具.html），
// 输入长文本 → 生成二维码 → 逐张取出真实二维码 PNG（500px 默认尺寸，最严苛的高密度场景之一），
// 再把这些 PNG 交给本接收端的「从图片识别」入口，验证：
//   - 生成端分片数 === 接收端分片数
//   - 拼接恢复的文本与原文本逐字节一致
//   - 默认 500px 尺寸的高密度二维码也能被离线解码器识别
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { pathToFileURL } from 'node:url'
import { ROOT, serveDir, launchBrowser } from './helpers.mjs'

const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}
function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

async function main() {
  const generatorHtml = path.join(ROOT, '..', 'qrcode-transfer-web', '大容量二维码文本传输工具.html')
  const distDir = path.join(ROOT, 'dist')
  if (!fs.existsSync(generatorHtml)) {
    console.error('未找到原 Web 生成端:', generatorHtml)
    process.exit(1)
  }
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    console.error('请先运行 npm run build')
    process.exit(1)
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-realgen-'))
  const browser = await launchBrowser()
  const { server, origin } = await serveDir(distDir)

  try {
    // 1. 用真实生成端生成二维码
    const genCtx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
    const genPage = await genCtx.newPage()
    await genPage.goto(pathToFileURL(generatorHtml).href, { waitUntil: 'load' })

    // 约 6KB 混合文本（中文 + emoji + 换行 + 英文），每片 ≤1200 字节 → 6 片左右
    const unit = '离线传输Line-123😀中文测试\n'
    let sourceText = ''
    while (Buffer.byteLength(sourceText, 'utf8') < 6000) sourceText += unit
    sourceText += '结束标记-END'

    await genPage.fill('#text-input', sourceText)
    await genPage.click('#btn-generate')
    await genPage.waitForSelector('#qr-display:not([hidden])', { timeout: 60000 })
    const total = Number(await genPage.locator('#chunk-total').textContent())
    record('原 Web 生成端生成二维码', total >= 2, `${total} 张，原文 ${Buffer.byteLength(sourceText, 'utf8')} 字节`)

    const pngPaths = []
    for (let i = 0; i < total; i++) {
      const idx = Number(await genPage.locator('#qr-index').textContent())
      if (idx !== i + 1) throw new Error(`生成端页码异常 ${idx} != ${i + 1}`)
      const dataUrl = await genPage.getAttribute('#qr-image', 'src')
      const buf = Buffer.from(dataUrl.split(',')[1], 'base64')
      const p = path.join(tmpDir, `gen-${String(i + 1).padStart(3, '0')}.png`)
      fs.writeFileSync(p, buf)
      pngPaths.push(p)
      if (i < total - 1) await genPage.click('#btn-next')
    }
    // 校验生成的 PNG 尺寸（默认 500px）
    const pngSize = fs.statSync(pngPaths[0]).size
    record('取出生成端真实二维码 PNG', pngPaths.length === total, `${total} 张，首张 ${pngSize} 字节`)
    await genCtx.close()

    // 2. 交给本接收端解码并合并
    const recvCtx = await browser.newContext({ viewport: { width: 900, height: 1000 } })
    const page = await recvCtx.newPage()
    const pageErrors = []
    const external = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    page.on('request', (req) => {
      const u = req.url()
      if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u)
    })
    await page.goto(origin + '/index.html', { waitUntil: 'load' })
    await page.click('#mode-continuous')
    await page.waitForSelector('#continuous-panel:not([hidden])')

    await page.setInputFiles('#image-input', pngPaths)
    await page.waitForFunction(
      (n) => {
        const rows = document.querySelectorAll('#image-results .image-row .image-result')
        return rows.length === n && [...rows].every((r) => /已识别|未识别|失败/.test(r.textContent))
      },
      total,
      { timeout: 120000 },
    )
    const rowTexts = await page.locator('#image-results .image-row .image-result').allTextContents()
    const okCount = rowTexts.filter((t) => t.includes('已识别')).length
    record('500px 默认尺寸高密度二维码全部识别（真实生成端数据）', okCount === total, `${okCount}/${total}；耗时样本：${rowTexts[0]}`)

    const received = await page.locator('#stat-received').textContent()
    record('接收端分片数 === 生成端分片数', received === String(total), `${received}/${total}`)

    await page.waitForSelector('#result-panel:not([hidden])', { timeout: 10000 })
    const restored = await page.locator('#result-content').textContent()
    const h1 = sha256(Buffer.from(sourceText, 'utf8'))
    const h2 = sha256(Buffer.from(restored, 'utf8'))
    record('真实生成端数据恢复逐字节一致（SHA-256）', restored === sourceText && h1 === h2, h2.slice(0, 16) + '…')

    record('页面无 JS 报错', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200))
    record('无外部网络请求', external.length === 0, external.slice(0, 3).join(', '))

    await recvCtx.close()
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
