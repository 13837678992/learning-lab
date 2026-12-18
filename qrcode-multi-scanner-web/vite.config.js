import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const root = path.dirname(fileURLToPath(import.meta.url))
const wasmPath = path.resolve(root, 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm')

/**
 * 把 zxing-wasm 的 wasm 二进制以 base64 字符串的形式内联进主包。
 *
 * 这样运行时不需要任何 fetch：
 * - 标准版 dist：wasm 在 JS 包里，PWA 缓存 JS 即可离线；
 * - 单文件 HTML：wasm 随 JS 一起内联，file:// 下也能解码；
 * - Worker 通过 postMessage 收到 ArrayBuffer（transfer 零拷贝）。
 *
 * 必须配合 worker 里的 prepareZXingModule({ overrides: { wasmBinary } }) 使用，
 * 否则 zxing-wasm 默认的 locateFile 会指向 jsDelivr CDN（联网请求，违反离线约束）。
 */
function zxingWasmInline() {
  const virtualId = 'virtual:zxing-wasm-binary'
  const resolvedId = '\0' + virtualId
  return {
    name: 'zxing-wasm-inline',
    enforce: 'pre',
    resolveId(source) {
      if (source === virtualId) return resolvedId
    },
    load(id) {
      if (id === resolvedId) {
        const base64 = fs.readFileSync(wasmPath).toString('base64')
        return `export default ${JSON.stringify(base64)}`
      }
    },
    // zxing-wasm 默认的 locateFile 指向 jsDelivr CDN。运行时我们用 wasmBinary 覆盖，
    // 永远不会走这个地址；这里再把它改写成本地相对路径，保证构建产物里不残留外部 CDN 地址。
    transform(code, id) {
      if (id.includes('zxing-wasm') && code.includes('fastly.jsdelivr.net')) {
        return {
          code: code.replace(/https:\/\/fastly\.jsdelivr\.net\/npm\/zxing-wasm@[^/]+\/dist\//g, './'),
          map: null,
        }
      }
      return null
    },
  }
}

export { zxingWasmInline }

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version) },
  plugins: [zxingWasmInline()],
  worker: {
    // Worker 是独立的子构建，虚拟的 wasm 内联模块需要在这里再登记一次。
    plugins: () => [zxingWasmInline()],
    format: 'iife',
  },
  server: {
    port: 5175,
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
  },
})
