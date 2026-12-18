import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader'
import wasmBase64 from 'virtual:zxing-wasm-binary'

/**
 * 解码 Worker。
 *
 * 高密度二维码解码是 CPU 密集型任务，放在 Worker 里避免阻塞摄像头预览与界面。
 * WASM 二进制通过 Vite 虚拟模块以 base64 内联进包，这里解成 Uint8Array 后直接交给
 * zxing-wasm —— 必须传 wasmBinary 覆盖默认的 locateFile，否则 zxing-wasm 会去
 * jsDelivr CDN 拉 wasm（联网请求，违反完全离线约束）。
 */

let wasmReady = null

function base64ToBytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function ensureWasm() {
  if (!wasmReady) {
    const wasmBinary = base64ToBytes(wasmBase64)
    wasmReady = prepareZXingModule({
      overrides: {
        wasmBinary,
        // 永远不发起网络请求：无论如何都返回空路径，配合 wasmBinary 使用。
        locateFile: (path) => path,
      },
      fireImmediately: true,
    })
  }
  return wasmReady
}

const BASE_OPTIONS = {
  formats: ['QRCode'],
  maxNumberOfSymbols: 1,
  tryHarder: true,
  tryRotate: true,
  tryInvert: false,
  tryDownscale: false,
  tryDenoise: false,
  binarizer: 'LocalAverage',
  textMode: 'Plain',
  characterSet: 'UTF8',
  returnErrors: false,
}

async function handleDecode(msg) {
  await ensureWasm()
  const { data, width, height } = msg
  const imageDataLike = { width, height, data: new Uint8Array(data) }
  const options = { ...BASE_OPTIONS, ...(msg.options || {}) }
  // data 已经由主线程 transfer 过来；zxing-wasm 只读取它，不会修改。
  const results = await readBarcodes(imageDataLike, options)
  // 注意：zxing-wasm 的 ReadResult.error 在没有错误时是空字符串 ''（不是 undefined）。
  const hit = results.find((r) => typeof r.text === 'string' && r.text.length > 0 && !r.error)
  return {
    text: hit ? hit.text : null,
    format: hit ? hit.format : null,
    extraCount: results.length,
  }
}

let chain = Promise.resolve()

self.onmessage = (event) => {
  const msg = event.data
  if (!msg || !msg.type) return
  if (msg.type === 'init') {
    chain = chain
      .then(() => ensureWasm())
      .then(() => self.postMessage({ type: 'ready', id: msg.id }))
      .catch((err) => self.postMessage({ type: 'error', id: msg.id, message: String(err && err.message ? err.message : err) }))
    return
  }
  if (msg.type === 'decode') {
    const started = performance.now()
    chain = chain
      .then(() => handleDecode(msg))
      .then((res) => {
        self.postMessage(
          {
            type: 'result',
            id: msg.id,
            text: res.text,
            format: res.format,
            ms: performance.now() - started,
            width: msg.width,
            height: msg.height,
          },
          // 解码结果不需要回传 buffer，但 buffer 已经 transfer 进来了，不用再转回。
        )
      })
      .catch((err) => {
        self.postMessage({
          type: 'error',
          id: msg.id,
          message: String(err && err.message ? err.message : err),
          ms: performance.now() - started,
        })
      })
    return
  }
}
