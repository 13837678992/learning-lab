// 高密度二维码识别基准（Chrome 无头 + 真实生成端分片方式）：
// 对比 zxing-wasm（本项目采用的离线解码器）与浏览器原生 BarcodeDetector 在不同像素尺寸下的识别成功率与耗时。
// 仅用于生成 README 中的实测数据，不参与 npm test。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import QRCode from 'qrcode'
import { ROOT, serveDir, launchBrowser, splitPlainText, qrPngDataUrl, qrPngBuffer } from './helpers.mjs'

const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-bench-'))
  const { server, origin } = await serveDir(path.join(ROOT, 'dist'))
  const browser = await launchBrowser()

  // 构造几种真实场景的 1200 字节分片
  const cases = []
  {
    // 1. 混合中文+emoji（生成端测试常用内容）
    let s = ''
    const unit = '测试Test🎉\n'
    while (Buffer.byteLength(s + unit, 'utf8') <= 1200) s += unit
    cases.push({ name: '中文+emoji 1200B', text: s })
  }
  {
    // 2. 不可压缩随机 base64（最坏情况，QR 版本最高）
    cases.push({ name: '随机 ASCII 1200B', text: crypto.randomBytes(900).toString('base64') })
  }
  {
    // 3. 混合 JSON 协议帧（150 字符 data）
    const b64 = crypto.randomBytes(112).toString('base64')
    cases.push({
      name: '协议帧 JSON ~310B',
      text: JSON.stringify({
        app: 'large-qrcode-transfer',
        version: '1.0',
        id: crypto.randomBytes(16).toString('hex'),
        index: 2,
        total: 20,
        checksum: crypto.randomBytes(16).toString('hex'),
        data: b64,
      }),
    })
  }

  const sizes = [300, 400, 500, 750, 1000, 1500]

  const qrInfo = []
  for (const c of cases) {
    const bytes = Buffer.byteLength(c.text, 'utf8')
    const qr = QRCode.create(c.text, { errorCorrectionLevel: 'M' })
    const modules = qr.modules.size
    const version = (modules - 17) / 4
    qrInfo.push({ ...c, bytes, modules, version })
  }

  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 900 } })
    const page = await context.newPage()
    await page.goto(origin + '/index.html', { waitUntil: 'load' })
    // 用一张小图初始化 Worker 解码器
    const initPng = path.join(tmpDir, 'init.png')
    fs.writeFileSync(initPng, await qrPngBuffer('init', 300))
    await page.setInputFiles('#image-input', initPng)
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 30000 })
    await page.click('#btn-clear-images')

    console.log('\n=== 二维码版本信息（真实生成端分片规则，纠错 M）===')
    for (const q of qrInfo) {
      console.log(`${q.name}: ${q.bytes} 字节, ${q.modules}×${q.modules} modules, QR Version ${q.version}`)
    }

    console.log('\n=== 解码成功率对比（每格：成功次数/3 次，括号内为平均耗时）===')
    for (const q of qrInfo) {
      console.log(`\n[${q.name}] V${q.version} ${q.modules} modules`)
      for (const size of sizes) {
        const dataUrl = await qrPngDataUrl(q.text, size)
        const res = await page.evaluate(
          async ({ dataUrl, expected }) => {
            const img = new Image()
            img.src = dataUrl
            await img.decode()
            const canvas = document.createElement('canvas')
            canvas.width = img.naturalWidth
            canvas.height = img.naturalHeight
            const ctx = canvas.getContext('2d', { willReadFrequently: true })
            ctx.fillStyle = '#fff'
            ctx.fillRect(0, 0, canvas.width, canvas.height)
            ctx.drawImage(img, 0, 0)

            const scanner = window.__qms.state.scanner
            const out = { zxing: { ok: 0, ms: [] }, bd: { ok: 0, ms: [] } }
            for (let i = 0; i < 3; i++) {
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const t0 = performance.now()
              const r = await scanner.decode(imageData)
              out.zxing.ms.push(performance.now() - t0)
              if (r.text === expected) out.zxing.ok++
            }
            if ('BarcodeDetector' in window) {
              const detector = new BarcodeDetector({ formats: ['qr_code'] })
              for (let i = 0; i < 3; i++) {
                const t0 = performance.now()
                try {
                  const codes = await detector.detect(canvas)
                  out.bd.ms.push(performance.now() - t0)
                  if (codes[0] && codes[0].rawValue === expected) out.bd.ok++
                } catch {
                  out.bd.ms.push(performance.now() - t0)
                }
              }
            }
            return out
          },
          { dataUrl, expected: q.text },
        )
        const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : 0)
        const pxPerModule = (size / (q.modules + 4)).toFixed(2)
        console.log(
          `  ${String(size).padStart(4)}px (${pxPerModule} px/module) | zxing-wasm: ${res.zxing.ok}/3 ${avg(res.zxing.ms)}ms | BarcodeDetector: ${res.bd.ok}/3 ${avg(res.bd.ms)}ms`,
        )
      }
    }

    // 摄像头整帧场景（1920×1080，二维码居中，不同摆放尺寸），对比 ROI 裁剪与整帧识别
    console.log('\n=== 摄像头整帧场景（1920×1080，中文+emoji 1200B V' + qrInfo[0].version + '，二维码居中）===')
    const cameraText = qrInfo[0].text
    const cameraUrl = await qrPngDataUrl(cameraText, 1000)
    for (const qrSize of [400, 600, 800, 1000]) {
      const res = await page.evaluate(
        async ({ cameraUrl, qrSize, expected }) => {
          const img = new Image()
          img.src = cameraUrl
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = 1920
          canvas.height = 1080
          const ctx = canvas.getContext('2d', { willReadFrequently: true })
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, 1920, 1080)
          ctx.drawImage(img, (1920 - qrSize) / 2, (1080 - qrSize) / 2, qrSize, qrSize)
          const scanner = window.__qms.state.scanner
          const run = async (sx, sy, sw, sh) => {
            const c = document.createElement('canvas')
            c.width = sw
            c.height = sh
            const x = c.getContext('2d', { willReadFrequently: true })
            x.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh)
            const times = []
            let ok = 0
            for (let i = 0; i < 3; i++) {
              const t0 = performance.now()
              const r = await scanner.decode(x.getImageData(0, 0, sw, sh))
              times.push(performance.now() - t0)
              if (r.text === expected) ok++
            }
            return { ok, ms: Math.round((times.reduce((a, b) => a + b, 0) / 3) * 10) / 10, w: sw, h: sh }
          }
          const box = 918 // 1920×1080 画面中 85% 短边（与界面扫描框 0.85 比例一致）
          return {
            roi: await run((1920 - box) / 2, (1080 - box) / 2, box, box),
            full: await run(0, 0, 1920, 1080),
          }
        },
        { cameraUrl, qrSize, expected: cameraText },
      )
      console.log(
        `  二维码 ${qrSize}px | 扫描框裁剪 ${res.roi.w}×${res.roi.h}: ${res.roi.ok}/3 ${res.roi.ms}ms | 整帧 1920×1080: ${res.full.ok}/3 ${res.full.ms}ms`,
      )
    }

    await context.close()
  } finally {
    await browser.close()
    server.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }

  const failed = results.filter((r) => !r.ok)
  if (failed.length) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
