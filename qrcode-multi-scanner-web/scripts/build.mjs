import { build as viteBuild } from 'vite'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs/promises'
import crypto from 'node:crypto'

const root = path.dirname(fileURLToPath(import.meta.url)) + '/..'
const distDir = path.join(root, 'dist')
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
  await viteBuild({ root, configFile: path.join(root, 'vite.config.js'), mode: 'production' })

  // 注入预缓存列表与构建 ID 到 sw.js
  const files = await listFiles(distDir)
  const urls = files
    .filter((f) => f !== 'sw.js')
    .map((f) => './' + f)
  // 导航时会请求 index.html 与 ./，都对应预缓存的 index.html
  if (!urls.includes('./index.html')) urls.push('./index.html')

  const swPath = path.join(distDir, 'sw.js')
  let sw = await fs.readFile(swPath, 'utf8')
  const buildId = crypto
    .createHash('sha256')
    .update(urls.join('|'))
    .update(await fs.readFile(path.join(distDir, 'index.html')))
    .digest('hex')
    .slice(0, 10)
  sw = sw.replaceAll('__PRECACHE__', JSON.stringify(urls)).replaceAll('__BUILD_ID__', buildId)
  await fs.writeFile(swPath, sw)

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
