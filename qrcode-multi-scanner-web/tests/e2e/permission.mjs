// 摄像头权限异常处理验证：模拟用户拒绝摄像头权限，页面应给出清晰提示并保持图片识别可用。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { ROOT, serveDir, launchBrowser, qrPngBuffer } from './helpers.mjs'

const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-perm-'))
  const text = '权限异常回退测试😀' + crypto.randomBytes(300).toString('hex')
  const pngPath = path.join(tmpDir, 'qr.png')
  fs.writeFileSync(pngPath, await qrPngBuffer(text, 800))

  const { server, origin } = await serveDir(path.join(ROOT, 'dist'))
  const browser = await launchBrowser()
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 900 } })
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    await page.addInitScript(() => {
      const md = navigator.mediaDevices || {}
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          ...md,
          getUserMedia: async () => {
            const err = new Error('Permission denied')
            err.name = 'NotAllowedError'
            throw err
          },
          enumerateDevices: async () => [],
        },
      })
    })
    await page.goto(origin + '/index.html', { waitUntil: 'load' })
    await page.click('#btn-stage-start')
    await page.waitForSelector('#stage-message:not([hidden])')
    await page.waitForFunction(() => /无法使用摄像头/.test(document.getElementById('stage-message-title').textContent), { timeout: 10000 })
    const msg = await page.locator('#stage-message-body').textContent()
    record('权限被拒时显示明确中文提示', /权限被拒绝/.test(msg), msg.slice(0, 60))
    const retryVisible = await page.locator('#btn-stage-retry').isVisible()
    record('权限被拒时提供重试按钮', retryVisible)
    const status = await page.locator('#status-line').textContent()
    record('状态栏提示摄像头未开启', /未开启/.test(status), status)

    // 摄像头不可用时，图片识别仍可用
    await page.click('#mode-continuous')
    await page.setInputFiles('#image-input', pngPath)
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 30000 })
    const row = await page.locator('#image-results .image-result').first().textContent()
    record('摄像头被拒后图片扫码备用入口可用', row.includes('已识别'), row)
    record('页面无 JS 报错', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200))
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

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
