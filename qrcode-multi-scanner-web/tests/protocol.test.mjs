import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import {
  parseQrPayload,
  validateFrame,
  md5Hex,
  recoverFrameText,
  encodeGzipBase64,
  splitPlainText,
  formatIndexRanges,
  base64ToBytes,
  bytesToBase64,
  KIND_PLAIN,
  KIND_FRAME,
  FRAME_APP,
  FRAME_VERSION,
} from '../src/protocol.js'

test('md5Hex 与 Node crypto 一致（多种输入）', () => {
  for (const input of ['', 'abc', '中文测试😀', 'a'.repeat(1000), 'x'.repeat(100000)]) {
    assert.equal(md5Hex(input), crypto.createHash('md5').update(input, 'utf8').digest('hex'))
  }
  const bytes = Buffer.from([0, 1, 2, 250, 255, 128, 127])
  assert.equal(md5Hex(bytes), crypto.createHash('md5').update(bytes).digest('hex'))
})

test('parseQrPayload：普通文本保持原样（不 trim）', () => {
  const raw = '  hello\nworld  '
  const r = parseQrPayload(raw)
  assert.equal(r.kind, KIND_PLAIN)
  assert.equal(r.text, raw)
})

test('parseQrPayload：形似 JSON 但非协议帧的内容按纯文本处理', () => {
  for (const raw of ['{"a":1}', '{not json}', '{"app":"other"}', '[1,2]']) {
    const r = parseQrPayload(raw)
    assert.equal(r.kind, KIND_PLAIN, raw)
    assert.equal(r.text, raw)
  }
})

test('parseQrPayload：合法协议帧', () => {
  const frame = {
    app: FRAME_APP,
    version: FRAME_VERSION,
    id: 'abc',
    index: 1,
    total: 2,
    checksum: 'd41d8cd98f00b204e9800998ecf8427e',
    data: 'AAAA',
  }
  const r = parseQrPayload(JSON.stringify(frame))
  assert.equal(r.kind, KIND_FRAME)
  assert.equal(r.error, null)
  assert.equal(r.frame.index, 1)
})

test('validateFrame：拒绝不支持的版本与非法字段', () => {
  const base = {
    app: FRAME_APP,
    version: FRAME_VERSION,
    id: 'abc',
    index: 1,
    total: 2,
    checksum: 'xx',
    data: 'AAAA',
  }
  assert.equal(validateFrame(base), null)
  assert.match(validateFrame({ ...base, version: '2.0' }), /版本/)
  assert.match(validateFrame({ ...base, index: 0 }), /index/)
  assert.match(validateFrame({ ...base, index: 3 }), /超出/)
  assert.match(validateFrame({ ...base, total: 0 }), /total/)
  assert.match(validateFrame({ ...base, checksum: '' }), /checksum/)
  assert.match(validateFrame({ ...base, data: 123 }), /data/)
  assert.match(validateFrame({ ...base, id: '' }), /id/)
})

test('recoverFrameText：生成端格式（gzip + base64 + MD5）往返', () => {
  const text = '中文测试😀 emoji\nline2'.repeat(200)
  const b64 = encodeGzipBase64(text)
  const checksum = md5Hex(b64)
  const res = recoverFrameText(b64, checksum)
  assert.equal(res.ok, true)
  assert.equal(res.text, text)
  assert.equal(res.checksumVerified, true)
  assert.deepEqual(Buffer.from(res.bytes), Buffer.from(text, 'utf8'))
})

test('recoverFrameText：checksum 不匹配时失败并给出原因', () => {
  const b64 = encodeGzipBase64('hello')
  const res = recoverFrameText(b64, 'deadbeef')
  assert.equal(res.ok, false)
  assert.equal(res.checksumVerified, false)
  assert.match(res.error, /校验失败/)
})

test('recoverFrameText：损坏数据在 checksum 正确但 gzip 无效时报错', () => {
  const bad = Buffer.from('not gzip data').toString('base64')
  const res = recoverFrameText(bad, md5Hex(bad))
  assert.equal(res.ok, false)
  assert.match(res.error, /gzip|UTF-8/)
})

test('recoverFrameText：非 UTF-8 内容报错而不是产生乱码', () => {
  // 构造一个合法 gzip，但内容是无效 UTF-8 字节
  const bytes = Buffer.from([0xff, 0xfe, 0xfd, 0x80])
  const gz = zlib.gzipSync(bytes)
  const b64bad = Buffer.from(gz).toString('base64')
  const res = recoverFrameText(b64bad, md5Hex(b64bad))
  assert.equal(res.ok, false)
  assert.match(res.error, /UTF-8/)
})

test('splitPlainText：码点安全且每片 ≤ maxBytes', () => {
  const text = '中文a😀b🎉'.repeat(500)
  const chunks = splitPlainText(text, 1200)
  assert.ok(chunks.length > 1)
  for (const c of chunks) {
    assert.ok(Buffer.byteLength(c, 'utf8') <= 1200)
    assert.ok(!c.includes('�'))
  }
  assert.equal(chunks.join(''), text)
})

test('splitPlainText：空字符串返回一个空分片（与生成端一致）', () => {
  assert.deepEqual(splitPlainText(''), [''])
})

test('base64 往返', () => {
  const bytes = new Uint8Array([0, 1, 2, 253, 254, 255])
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes)
})

test('formatIndexRanges：压缩为区间', () => {
  assert.equal(formatIndexRanges([1, 2, 3, 5, 7, 8]), '1-3, 5, 7-8')
  assert.equal(formatIndexRanges([4]), '4')
  assert.equal(formatIndexRanges([1, 3, 2]), '1-3')
  assert.equal(formatIndexRanges([]), '')
})
