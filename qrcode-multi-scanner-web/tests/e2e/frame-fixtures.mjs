// 用 docs/protocol.md 描述的 JSON 协议帧格式构造测试数据（模拟 Electron 发送端的格式）。
// 注意：这是仓库文档/protocol.js 中定义但当前生成端主流程未启用的格式；
// Web 接收端为兼容它而实现。测试独立构造，不修改生成端代码。
import pako from 'pako'
import crypto from 'node:crypto'

function md5Hex(str) {
  return crypto.createHash('md5').update(str, 'utf8').digest('hex')
}

function bytesToBase64(bytes) {
  return Buffer.from(bytes).toString('base64')
}

/**
 * @param {string} text 原文
 * @param {number} chunkChars 每片 data 字符数（docs: 2000）
 */
export function buildFrames(text, chunkChars = 2000, id = crypto.randomBytes(16).toString('hex')) {
  const gz = pako.gzip(Buffer.from(text, 'utf8'))
  const b64 = bytesToBase64(gz)
  const checksum = md5Hex(b64)
  const total = Math.ceil(b64.length / chunkChars) || 1
  const frames = []
  for (let i = 0; i < total; i++) {
    const data = b64.slice(i * chunkChars, (i + 1) * chunkChars)
    frames.push(
      JSON.stringify({
        app: 'large-qrcode-transfer',
        version: '1.0',
        id,
        index: i + 1,
        total,
        checksum,
        data,
      }),
    )
  }
  return frames
}
