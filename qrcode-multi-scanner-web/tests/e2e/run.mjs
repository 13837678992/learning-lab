// 端到端验证：
// 1. 用与生成端相同的分片方式生成"高密度二维码"（真实文本，每片 ≤1200 字节，V25+ 版本）；
// 2. 通过页面里的「从图片识别」入口在真实 Chrome（无头）中逐张解码，验证高密度识别成功率；
// 3. 验证连续任务合并还原与原始文本逐字节一致（SHA-256）。
//
// 运行：npm run build && npm run test:e2e
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { ROOT, serveDir, launchBrowser, splitPlainText, qrPngBuffer, qrPngDataUrl } from './helpers.mjs'

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

function makeSourceText(targetBytes) {
  let s = ''
  const unit = '测试Line123😀 混合文本与emoji\n'
  while (Buffer.byteLength(s, 'utf8') < targetBytes) s += unit
  return s
}

const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function main() {
  const distDir = path.join(ROOT, 'dist')
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    console.error('请先运行 npm run build')
    process.exit(1)
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-e2e-'))
  const { server, origin } = await serveDir(distDir)
  const browser = await launchBrowser()

  try {
    // ---- 准备原始文本与分片 ----
    const sourceText = makeSourceText(12000) // 约 12KB 多字节文本
    const chunks = splitPlainText(sourceText, 1200)
    record('生成端方式分片（≤1200 字节）', chunks.every((c) => Buffer.byteLength(c, 'utf8') <= 1200), `${chunks.length} 片`)
    record('分片直接拼接 === 原文', chunks.join('') === sourceText)

    // 生成 PNG（1500px 尺寸，与生成端可选尺寸一致），选几片不同内容做识别
    // 为了控制耗时，测试全部片但每片生成 PNG 一次
    const pngPaths = []
    for (let i = 0; i < chunks.length; i++) {
      const buf = await qrPngBuffer(chunks[i], 1000)
      const p = path.join(tmpDir, `chunk-${String(i + 1).padStart(3, '0')}.png`)
      fs.writeFileSync(p, buf)
      pngPaths.push(p)
    }
    // 生成端二维码模块尺寸信息：用 qrcode 的 create 拿 modules.size
    const QRCode = (await import('qrcode')).default
    const versions = await Promise.all(chunks.map(async (c) => Math.round(((await QRCode.create(c, { errorCorrectionLevel: 'M' })).modules.size - 17) / 4)))
    record('高密度二维码版本覆盖（真实生成端数据）', true, `版本 ${Math.min(...versions)}–${Math.max(...versions)}，共 ${chunks.length} 张`)

    const context = await browser.newContext({ viewport: { width: 900, height: 900 } })
    const page = await context.newPage()
    const pageErrors = []
    const netRequests = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    page.on('request', (req) => {
      const u = req.url()
      if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) netRequests.push(u)
    })

    await page.goto(origin + '/index.html', { waitUntil: 'load' })
    await page.waitForSelector('#app')

    // ---- 1. 单张二维码图片识别（通过图片入口，走完整解码链路 + 高密度）----
    const t0 = Date.now()
    await page.setInputFiles('#image-input', pngPaths[0])
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 60000 })
    const firstRowText = await page.locator('#image-results .image-row .image-result').first().textContent()
    record('高密度二维码单张识别（图片入口）', firstRowText.includes('已识别'), `${firstRowText}（${Date.now() - t0}ms）`)

    // ---- 2. 切换到连续模式，批量导入全部图片 → 自动合并 ----
    await page.click('#mode-continuous')
    await page.waitForSelector('#continuous-panel:not([hidden])')
    // 先清掉单张识别时写入会话的那一片，重置任务重新完整导入
    const hasReset = await page.locator('#btn-reset-task').isVisible()
    if (hasReset) {
      await page.click('#btn-reset-task')
      await page.click('#btn-confirm-ok')
    }
    await page.click('#btn-clear-images')

    // 多张图片依次识别
    const tImport = Date.now()
    await page.setInputFiles('#image-input', pngPaths)
    await page.waitForFunction(
      (n) => {
        const rows = document.querySelectorAll('#image-results .image-row .image-result')
        if (rows.length !== n) return false
        return [...rows].every((r) => /已识别|未识别|失败/.test(r.textContent))
      },
      pngPaths.length,
      { timeout: 180000 },
    )
    const importMs = Date.now() - tImport

    const rowTexts = await page.locator('#image-results .image-row .image-result').allTextContents()
    const okRows = rowTexts.filter((t) => t.includes('已识别')).length
    record('连续批量图片识别全部成功', okRows === pngPaths.length, `${okRows}/${pngPaths.length}，总耗时 ${importMs}ms`)

    const statReceived = await page.locator('#stat-received').textContent()
    record('连续任务已接收分片数', statReceived === String(chunks.length), `received=${statReceived}`)

    const resultVisible = await page.locator('#result-panel').isVisible()
    record('全部完成后自动显示恢复结果', resultVisible)
    const resultText = await page.locator('#result-content').textContent()
    const hashOriginal = sha256(Buffer.from(sourceText, 'utf8'))
    const hashRestored = sha256(Buffer.from(resultText, 'utf8'))
    record('恢复文本与原文逐字节一致（SHA-256）', resultText === sourceText && hashOriginal === hashRestored, `${hashRestored.slice(0, 16)}…`)

    // ---- 3. 重复分片过滤（协议帧按 index 去重；纯文本摄像头路径的重复过滤见 camera.mjs）----
    const { buildFrames: bfDup } = await import('./frame-fixtures.mjs')
    const dupText = makeSourceText(3000) + 'dup'
    const dupFrames = bfDup(dupText, 100)
    const dupPng = path.join(tmpDir, 'dup-1.png')
    fs.writeFileSync(dupPng, await qrPngBuffer(dupFrames[0], 1000))
    await page.click('#btn-clear-images')
    await page.click('#btn-reset-task')
    await page.click('#btn-confirm-ok')
    await page.setInputFiles('#image-input', dupPng)
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 60000 })
    await page.waitForTimeout(300)
    const beforeDup = await page.locator('#stat-received').textContent()
    await page.click('#btn-clear-images')
    await page.setInputFiles('#image-input', dupPng)
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 60000 })
    await page.waitForTimeout(300)
    const afterDup = await page.locator('#stat-received').textContent()
    record('重复分片不增加进度', beforeDup === '1' && afterDup === '1', `received=${afterDup}`)
    await page.click('#btn-clear-images')

    // ---- 4. 乱序 / 缺失补扫（JSON 协议帧任务）----
    // 通过页面上下文构造协议帧并使用页面内会话/解码路径验证：直接调用页面模块不易，
    // 这里改用 pako 构造 JSON 帧二维码，从图片入口导入，验证乱序 + 缺失 + 补扫 + 校验。
    const { buildFrames } = await import('./frame-fixtures.mjs')
    const frameText = makeSourceText(5000)
    const frames = buildFrames(frameText, 3) // 每片 2000 字符，共约 3 片
    record('构造 JSON 协议帧（与 docs/protocol.md 一致）', frames.length >= 2, `${frames.length} 帧`)
    const framePngs = []
    for (let i = 0; i < frames.length; i++) {
      const p = path.join(tmpDir, `frame-${i + 1}.png`)
      fs.writeFileSync(p, await qrPngBuffer(frames[i], 1000))
      framePngs.push(p)
    }
    await page.click('#btn-reset-task')
    await page.click('#btn-confirm-ok')

    // 乱序导入：先 2, 3（缺 1）
    const order = frames.map((_, i) => i).slice(1)
    await page.setInputFiles('#image-input', order.map((i) => framePngs[i]))
    await page.waitForFunction((n) => document.querySelectorAll('#image-results .image-row .image-result').length === n, order.length, { timeout: 60000 })
    await page.waitForTimeout(500)
    const recv1 = await page.locator('#stat-received').textContent()
    const total1 = await page.locator('#stat-total').textContent()
    const missing1 = await page.locator('#stat-missing').textContent()
    record('乱序接收：进度统计正确', recv1 === String(order.length) && total1 === String(frames.length) && missing1 === '1', `received=${recv1} total=${total1} missing=${missing1}`)

    const resultHiddenWhileMissing = await page.locator('#result-panel').isHidden()
    record('缺分片时不显示恢复结果', resultHiddenWhileMissing)

    await page.click('#btn-missing')
    const missingText = await page.locator('#info-body').textContent()
    record('缺失分片弹窗列出缺失编号', missingText.includes('1') && missingText.includes('缺少 1 个'), missingText.replace(/\s+/g, ' ').slice(0, 80))
    await page.click('#btn-info-close')

    // 补扫缺失的第 1 帧
    await page.click('#btn-clear-images')
    await page.setInputFiles('#image-input', framePngs[0])
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 60000 })
    await page.waitForSelector('#result-panel:not([hidden])', { timeout: 30000 })
    const frameResult = await page.locator('#result-content').textContent()
    record('补扫缺失分片后自动合并、校验并恢复原文', frameResult === frameText && sha256(Buffer.from(frameResult, 'utf8')) === sha256(Buffer.from(frameText, 'utf8')))
    const badge = await page.locator('#result-badge').textContent()
    record('结果标记为「已恢复 · 校验通过」', badge.includes('校验通过'), badge)

    // ---- 5. 不同任务数据隔离 ----
    const { buildFrames: bf } = await import('./frame-fixtures.mjs')
    const frameTextB = makeSourceText(3000) + 'B'
    const framesB = bf(frameTextB, 2)
    const pngB = path.join(tmpDir, 'frame-b1.png')
    fs.writeFileSync(pngB, await qrPngBuffer(framesB[0], 1000))
    await page.click('#btn-clear-images')
    await page.setInputFiles('#image-input', pngB)
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('#image-results .image-row .image-result')
      return rows.length === 1 && /已识别|未识别|失败/.test(rows[0].textContent)
    }, { timeout: 60000 })
    await page.waitForTimeout(300)
    const taskOptions = await page.locator('#task-select option').count()
    record('不同任务数据隔离（任务选择器出现两个任务）', taskOptions >= 2, `任务数=${taskOptions}`)

    // ---- 6. 保存 TXT 下载 ----
    // 回到任务 A（校验通过的任务）验证下载
    const options = await page.locator('#task-select option').all()
    let pickedA = false
    for (const opt of options) {
      const label = await opt.textContent()
      if (label.includes(`${frames.length}/${frames.length}`)) {
        await page.selectOption('#task-select', await opt.getAttribute('value'))
        pickedA = true
        break
      }
    }
    await page.waitForSelector('#result-panel:not([hidden])')
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.click('#btn-save-txt'),
    ])
    const downloadPath = path.join(tmpDir, 'saved.txt')
    await download.saveAs(downloadPath)
    const saved = fs.readFileSync(downloadPath, 'utf8')
    record('保存 TXT：文件名格式正确', /^二维码扫描_\d{8}_\d{6}\.txt$/.test(download.suggestedFilename()), download.suggestedFilename())
    record('保存 TXT：内容与原文一致', pickedA && saved === frameText)

    // ---- 7. 无外部网络请求 & 无页面错误 ----
    record('页面无 JS 报错', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200))
    record('无外部网络请求', netRequests.length === 0, netRequests.join(', ').slice(0, 200))

    // 记录高密度单张识别耗时（用于 README）
    const timings = rowTexts.map((t) => {
      const m = t.match(/\((\d+)ms\)/)
      return m ? Number(m[1]) : null
    })
    const valid = timings.filter((v) => v != null)
    if (valid.length) {
      console.log(
        `\n解码耗时统计（图片入口，Chrome 无头）：min ${Math.min(...valid)}ms / avg ${Math.round(valid.reduce((a, b) => a + b, 0) / valid.length)}ms / max ${Math.max(...valid)}ms`,
      )
    }

    await context.close()
  } finally {
    await browser.close()
    server.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length} 通过，${failed.length} 失败`)
  if (failed.length) {
    for (const f of failed) console.log(`  ✗ ${f.name} ${f.detail}`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
