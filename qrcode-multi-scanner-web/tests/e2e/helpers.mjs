// 共享构建/测试工具：启动本地静态服务器、生成测试用二维码（按真实生成端的分片方式）。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import QRCode from 'qrcode'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** 兼容 large-qrcode-transfer 的 splitPlainText 行为（码点安全，≤1200 UTF-8 字节）。 */
export function splitPlainText(text, maxBytes = 1200) {
  const encoder = new TextEncoder()
  const codePoints = Array.from(text)
  const total = codePoints.length
  const chunks = []
  let start = 0
  while (start < total) {
    const slice = codePoints.slice(start)
    if (encoder.encode(slice.join('')).length <= maxBytes) {
      chunks.push(slice.join(''))
      break
    }
    let lo = 1
    let hi = slice.length
    let bestLen = 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (encoder.encode(slice.slice(0, mid).join('')).length <= maxBytes) {
        bestLen = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    chunks.push(slice.slice(0, bestLen).join(''))
    start += bestLen
  }
  if (chunks.length === 0) chunks.push(text)
  return chunks
}

/** 与生成端一致的二维码参数：错误纠正 M、margin 2、黑色前景白色背景。 */
export async function qrPngBuffer(text, size = 500) {
  return QRCode.toBuffer(text, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: size,
    color: { dark: '#000000ff', light: '#ffffffff' },
  })
}

export async function qrPngDataUrl(text, size = 500) {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: size,
    color: { dark: '#000000ff', light: '#ffffffff' },
  })
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

/** 本地静态服务器，用于以安全上下文（http://127.0.0.1）加载 dist 产物。 */
export function serveDir(dir, { port = 0, log = false, mount = "/" } = {}) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (!urlPath.startsWith(mount)) return res.writeHead(404).end()
      const rel = urlPath.slice(mount.length) || 'index.html'
      const full = path.join(dir, rel)
      if (!full.startsWith(dir)) {
        res.writeHead(403)
        res.end('forbidden')
        return
      }
      if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      const data = fs.readFileSync(full)
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(full)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      })
      if (log) console.log('served', rel)
      res.end(data)
    })
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: addr.port, origin: `http://127.0.0.1:${addr.port}` })
    })
  })
}

export function chromePath() {
  if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  return undefined
}

export async function launchBrowser() {
  const { chromium } = await import('playwright-core')
  return chromium.launch({ headless: true, executablePath: chromePath() })
}
