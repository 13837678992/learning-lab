// 生成 PWA 图标（纯 Node，无第三方依赖）：深色圆角底 + 简化的二维码方块图案。
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url)) + '/..'
const outDir = path.join(root, 'public/icons')
fs.mkdirSync(outDir, { recursive: true })

function crc32(buf) {
  let c
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      t[n] = c >>> 0
    }
    return t
  })())
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])))
  return Buffer.concat([len, typeBuf, data, crc])
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function makeIcon(size) {
  const rgba = Buffer.alloc(size * size * 4)
  const bg = [15, 23, 42, 255]
  const fg = [59, 130, 246, 255]
  const white = [230, 237, 247, 255]
  // 9x9 的简化二维码图案（1 = 亮）
  const pattern = [
    '111111101',
    '100000101',
    '101110101',
    '101110101',
    '101110100',
    '100000011',
    '111111100',
    '000001010',
    '101010111',
  ]
  const margin = Math.round(size * 0.16)
  const cell = (size - margin * 2) / 9
  const radius = size * 0.18
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let color = bg
      // 圆角裁切
      const dx = Math.max(radius - x, x - (size - 1 - radius), 0)
      const dy = Math.max(radius - y, y - (size - 1 - radius), 0)
      const outside = dx * dx + dy * dy > radius * radius
      if (!outside) {
        const gx = Math.floor((x - margin) / cell)
        const gy = Math.floor((y - margin) / cell)
        if (gx >= 0 && gx < 9 && gy >= 0 && gy < 9) {
          const localX = (x - margin) / cell - gx
          const localY = (y - margin) / cell - gy
          if (localX > 0.08 && localX < 0.92 && localY > 0.08 && localY < 0.92 && pattern[gy][gx] === '1') {
            // 定位角用亮蓝色，其余用浅色
            const corner = (gx < 3 && gy < 3) || (gx >= 6 && gy < 3) || (gx < 3 && gy >= 6)
            color = corner ? fg : white
          }
        }
      }
      const i = (y * size + x) * 4
      rgba[i] = color[0]
      rgba[i + 1] = color[1]
      rgba[i + 2] = color[2]
      rgba[i + 3] = outside && size !== 180 ? 0 : 255
    }
  }
  return encodePng(size, size, rgba)
}

fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), makeIcon(180))
for (const size of [192, 512]) {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), makeIcon(size))
}
console.log('icons generated')
