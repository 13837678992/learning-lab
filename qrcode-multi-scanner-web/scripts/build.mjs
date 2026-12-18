import { build as viteBuild } from 'vite'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs/promises'
import crypto from 'node:crypto'

const root = path.dirname(fileURLToPath(import.meta.url)) + '/..'
const pages = process.argv.includes('--pages')
const project = 'qrcode-multi-scanner-web'
const distDir = path.join(root, pages ? 'site/' + project : 'dist')
const singleDir = path.join(root, 'dist-single')

async function listFiles(dir, base = dir) {
  const out = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)))
    else out.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return out
}

async function buildStandard() {
  await viteBuild({
    root, configFile: path.join(root, 'vite.config.js'), mode: 'production',
    base: pages ? '/learning-lab/' + project + '/' : './',
    build: { outDir: distDir },
  })

  const swPath = path.join(distDir, 'sw.js')
  const template = await fs.readFile(swPath, 'utf8')
  const hash = crypto.createHash('sha256').update(template)
  const files = (await listFiles(distDir)).filter(f => f !== 'sw.js').sort()
  const wasm = await fs.readFile(path.join(root, 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'))
  const resources = {}
  let embedded = false
  for (const file of files) {
    const data = await fs.readFile(path.join(distDir, file))
    if (file.endsWith('.js') && data.includes(wasm.toString('base64'))) embedded = true
    resources['./' + file] = 'sha256-' + crypto.createHash('sha256').update(data).digest('base64')
  }
  for (const name of ['index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']) {
    if (!resources['./' + name]) throw new Error('缺少预缓存文件 ' + name)
  }
  if (!embedded || !files.some(f => f.endsWith('.css'))) throw new Error('缺少内联 WASM 或样式')
  const manifest = JSON.stringify(resources)
  const buildId = hash.update(manifest).digest('hex').slice(0, 16)
  const sw = template.replace('__PRECACHE__', manifest).replace('__BUILD_ID__', buildId)
  if (!sw.includes(manifest) || !sw.includes(buildId)) throw new Error('预缓存注入失败')
  await fs.writeFile(swPath, sw)
  console.log('预缓存', files.length, '项，含内联 WASM', wasm.length, 'bytes', buildId)
  if (pages) {
    await fs.writeFile(path.join(root, 'site/index.html'), `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>learning-lab</title><h1>learning-lab</h1><a href="./${project}/">二维码扫描工具</a></html>`)
    return
  }

  // 单 HTML 自包含版本
  await viteBuild({ root, configFile: path.join(root, 'vite.config.single.js'), mode: 'production' })
  await fs.mkdir(distDir, { recursive: true })
  await fs.copyFile(path.join(singleDir, 'index.html'), path.join(distDir, 'single.html'))
  await fs.copyFile(path.join(singleDir, 'index.html'), path.join(root, '二维码接收工具-单文件版.html'))
  await fs.rm(singleDir, { recursive: true, force: true })

  console.log('\n构建完成：')
  console.log('  标准版 dist/            →', (await listFiles(distDir)).join(', '))
  console.log('  单文件 dist/single.html →', (await fs.stat(path.join(distDir, 'single.html'))).size, 'bytes')
  console.log('  单文件副本               → 二维码接收工具-单文件版.html')
}

buildStandard().catch((err) => {
  console.error(err)
  process.exit(1)
})
