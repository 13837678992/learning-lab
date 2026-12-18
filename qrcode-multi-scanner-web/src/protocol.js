import pako from 'pako'

/**
 * 二维码内容协议解析。
 *
 * 本文件只做「解析 / 校验 / 还原」，不涉及任何 UI 或 DOM，可直接在 Node 里单测。
 *
 * 兼容两种真实存在的数据格式：
 *
 * 1. 纯文本分片（当前 qrcode-transfer-web / large-qrcode-transfer 的实际输出）
 *    - 没有头部、没有编号、没有校验；
 *    - 生成端把原文按 Unicode 码点切成 ≤1200 UTF-8 字节的片段，每片直接生成二维码；
 *    - 接收端只能按「扫描顺序」直接拼接原文。
 *
 * 2. JSON 协议帧（large-qrcode-transfer 文档与 protocol.js / compress.js / checksum.js 中定义的格式）
 *    {"app":"large-qrcode-transfer","version":"1.0","id":"...","index":1,"total":30,
 *     "checksum":"<md5>","data":"<base64 gzip 分片>"}
 *    - 按 index 排序拼接 data → 对拼接后的 base64 字符串算 MD5 → 与 checksum 对比
 *      → base64 解码 → gzip 解压 → UTF-8 解码得到原文。
 *
 * 不认识的二维码内容一律当作纯文本原样处理，不做任何改写。
 */

export const FRAME_APP = 'large-qrcode-transfer'
export const FRAME_VERSION = '1.0'

export const KIND_PLAIN = 'plain'
export const KIND_FRAME = 'frame'

/** 生成端每片最大字节数（与 qrcode-transfer-web/src/main.js 的 MAX_BYTES 一致）。 */
export const PLAIN_CHUNK_MAX_BYTES = 1200

/**
 * 解析二维码原始文本。
 *
 * @returns {{kind: 'plain', text: string}
 *          | {kind: 'frame', frame: object, error: string | null}}
 *   frame.error 非空表示「看起来是协议帧但字段不合法 / 版本不支持」。
 */
export function parseQrPayload(raw) {
  const text = String(raw)
  const trimmed = text.trim()

  // 只有长得像 JSON 才尝试解析；普通文本（哪怕以 { 开头但不闭合）一律原样当纯文本。
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    let parsed = null
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      parsed = null
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.app === FRAME_APP) {
      return { kind: KIND_FRAME, frame: parsed, error: validateFrame(parsed) }
    }
  }

  return { kind: KIND_PLAIN, text }
}

/**
 * 校验协议帧字段。通过返回 null，否则返回可展示的中文错误原因。
 */
export function validateFrame(frame) {
  if (!frame || typeof frame !== 'object') return '协议帧不是对象'
  if (frame.app !== FRAME_APP) return '未知的应用标识'
  if (typeof frame.version !== 'string') return '缺少协议版本'
  if (frame.version !== FRAME_VERSION) return `不支持的协议版本：${frame.version}（仅支持 ${FRAME_VERSION}）`
  if (typeof frame.id !== 'string' || frame.id.length === 0) return '缺少传输任务标识 id'
  if (!Number.isInteger(frame.index) || frame.index < 1) return '分片编号 index 不合法'
  if (!Number.isInteger(frame.total) || frame.total < 1) return '分片总数 total 不合法'
  if (frame.index > frame.total) return '分片编号 index 超出 total 范围'
  if (typeof frame.checksum !== 'string' || frame.checksum.length === 0) return '缺少 checksum'
  if (typeof frame.data !== 'string') return '缺少 data 字段'
  return null
}

// ---------------------------------------------------------------------------
// MD5（纯 JS，同步实现）
//
// 不用 crypto.subtle：它是异步的，而且在部分非安全上下文里不可用；
// 校验只需要对分片拼接结果算一次，同步实现更简单，也方便单测。
// ---------------------------------------------------------------------------

const MD5_S = new Uint8Array([
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
])

const MD5_K = new Uint32Array(64)
for (let i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0

function md5FromBytes(input) {
  const len = input.length
  const bitLenLow = (len << 3) >>> 0
  const bitLenHigh = Math.floor(len / 0x20000000) >>> 0
  const paddedLen = (((len + 8) >> 6) + 1) << 6
  const buf = new Uint8Array(paddedLen)
  buf.set(input)
  buf[len] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(paddedLen - 8, bitLenLow, true)
  view.setUint32(paddedLen - 4, bitLenHigh, true)

  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476
  const M = new Uint32Array(16)

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = view.getUint32(off + i * 4, true)
    let A = a0
    let B = b0
    let C = c0
    let D = d0
    for (let i = 0; i < 64; i++) {
      let F
      let g
      if (i < 16) {
        F = (B & C) | (~B & D)
        g = i
      } else if (i < 32) {
        F = (D & B) | (~D & C)
        g = (5 * i + 1) % 16
      } else if (i < 48) {
        F = B ^ C ^ D
        g = (3 * i + 5) % 16
      } else {
        F = C ^ (B | ~D)
        g = (7 * i) % 16
      }
      const tmp = D
      D = C
      C = B
      const sum = (A + F + MD5_K[i] + M[g]) >>> 0
      const rot = (sum << MD5_S[i]) | (sum >>> (32 - MD5_S[i]))
      B = (B + rot) >>> 0
      A = tmp
    }
    a0 = (a0 + A) >>> 0
    b0 = (b0 + B) >>> 0
    c0 = (c0 + C) >>> 0
    d0 = (d0 + D) >>> 0
  }

  const out = new Uint8Array(16)
  const outView = new DataView(out.buffer)
  outView.setUint32(0, a0, true)
  outView.setUint32(4, b0, true)
  outView.setUint32(8, c0, true)
  outView.setUint32(12, d0, true)
  let hex = ''
  for (let i = 0; i < 16; i++) hex += out[i].toString(16).padStart(2, '0')
  return hex
}

/** 对字符串（UTF-8）或字节数组计算小写 MD5 hex。 */
export function md5Hex(input) {
  if (typeof input === 'string') return md5FromBytes(new TextEncoder().encode(input))
  return md5FromBytes(input instanceof Uint8Array ? input : new Uint8Array(input))
}

// ---------------------------------------------------------------------------
// Base64 / gzip
// ---------------------------------------------------------------------------

export function base64ToBytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function bytesToBase64(bytes) {
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/**
 * 还原协议帧对应的原始文本。
 *
 * @param {string} joinedBase64 按 index 升序拼接后的 data 字段
 * @param {string} expectedChecksum 帧中的 checksum
 * @returns {{ok: boolean, text?: string, bytes?: Uint8Array, checksumActual: string,
 *            checksumVerified: boolean, error?: string}}
 */
export function recoverFrameText(joinedBase64, expectedChecksum) {
  const checksumActual = md5Hex(joinedBase64)
  const expected = String(expectedChecksum || '').trim().toLowerCase()
  const checksumVerified = checksumActual === expected
  if (!checksumVerified) {
    return {
      ok: false,
      checksumActual,
      checksumVerified: false,
      error: `校验失败：期望 ${expected}，实际 ${checksumActual}。数据可能损坏或缺失，请重新接收。`,
    }
  }

  let compressed
  try {
    compressed = base64ToBytes(joinedBase64)
  } catch {
    return {
      ok: false,
      checksumActual,
      checksumVerified: true,
      error: 'Base64 解码失败：分片数据不是合法的 Base64',
    }
  }

  let decompressed
  try {
    decompressed = pako.ungzip(compressed)
  } catch (err) {
    return {
      ok: false,
      checksumActual,
      checksumVerified: true,
      error: `gzip 解压失败：${err && err.message ? err.message : '未知错误'}`,
    }
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(decompressed)
    return { ok: true, text, bytes: decompressed, checksumActual, checksumVerified: true }
  } catch {
    return {
      ok: false,
      checksumActual,
      checksumVerified: true,
      error: 'UTF-8 解码失败：解压后的数据不是合法的 UTF-8 文本',
    }
  }
}

/** 用生成端同样的方式构造一个协议帧（仅测试 / 验证用）。 */
export function buildFrameExample({ id, index, total, checksum, data }) {
  return { app: FRAME_APP, version: FRAME_VERSION, id, index, total, checksum, data }
}

/** 生成端方式：文本 → UTF-8 → gzip → base64。仅测试 / 自检用。 */
export function encodeGzipBase64(text) {
  const utf8 = new TextEncoder().encode(text)
  const gz = pako.gzip(utf8)
  return bytesToBase64(gz)
}

/** 生成端方式：把文本切成 ≤maxBytes 字节的码点安全分片。仅测试 / 自检用。 */
export function splitPlainText(text, maxBytes = PLAIN_CHUNK_MAX_BYTES) {
  const encoder = new TextEncoder()
  const codePoints = Array.from(text)
  const chunks = []
  let current = ''
  let currentBytes = 0
  for (const ch of codePoints) {
    const b = encoder.encode(ch).length
    if (currentBytes + b > maxBytes && current.length > 0) {
      chunks.push(current)
      current = ''
      currentBytes = 0
    }
    current += ch
    currentBytes += b
  }
  if (current.length > 0 || chunks.length === 0) chunks.push(current)
  return chunks
}

/** 把缺失分片编号压缩成区间文本，例如 [2,3,4,7,9,10] → "2-4, 7, 9-10"。 */
export function formatIndexRanges(numbers) {
  if (!numbers || numbers.length === 0) return ''
  const sorted = [...new Set(numbers)].sort((a, b) => a - b)
  const parts = []
  let start = sorted[0]
  let prev = sorted[0]
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i]
    if (cur === prev + 1) {
      prev = cur
      continue
    }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`)
    start = cur
    prev = cur
  }
  return parts.join(', ')
}
