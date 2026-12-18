import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROOT, serveDir, launchBrowser } from './helpers.mjs'

const mount = '/learning-lab/qrcode-multi-scanner-web/'
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-update-'))
fs.cpSync(path.join(ROOT, 'site/qrcode-multi-scanner-web'), temp, { recursive: true })
const { server, origin } = await serveDir(temp, { mount })
const browser = await launchBrowser()
try {
  const icon = path.join(temp, 'icons/icon-512.png')
  const original = fs.readFileSync(icon)
  fs.unlinkSync(icon)
  const broken = await browser.newPage()
  await broken.goto(origin + mount)
  await broken.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('icon-512.png'))
  assert.match(await broken.textContent('#offline-status'), /失败/)
  await broken.close()
  console.log('PASS  图标缺失时显示失败及资源路径')

  fs.writeFileSync(icon, original)
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(origin + mount)
  await page.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('已就绪'))
  const worker = path.join(temp, 'sw.js')
  fs.writeFileSync(worker, fs.readFileSync(worker, 'utf8').replace("prefix + '", "prefix + 'updated-"))
  await page.evaluate(async () => {
    window.firstWorker = navigator.serviceWorker.controller
    window.registration = await navigator.serviceWorker.ready
    await window.registration.update()
  })
  await page.waitForFunction(() => window.registration?.waiting?.state === 'installed')
  assert.ok(await page.evaluate(() => window.firstWorker === navigator.serviceWorker.controller))
  await page.close()
  const next = await context.newPage()
  await next.goto(origin + mount)
  await next.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('已就绪'))
  assert.ok(await next.evaluate(async () => (await caches.keys()).some(key => key.includes('|updated-'))))
  console.log('PASS  新版本等待旧页面关闭后接管')
} finally {
  await browser.close()
  server.close()
  fs.rmSync(temp, { recursive: true, force: true })
}
