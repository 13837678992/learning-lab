import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import pako from 'pako'
import {
  ScanSession,
  ACCEPT_ADDED,
  ACCEPT_DUPLICATE,
  ACCEPT_INVALID,
  ACCEPT_OTHER_TASK,
  ACCEPT_CONFLICT,
  PLAIN_TASK_ID,
  TASK_KIND_FRAME,
  TASK_KIND_PLAIN,
  RECOVERY_OK,
  RECOVERY_FAILED,
} from '../src/session.js'
import { encodeGzipBase64, md5Hex, base64ToBytes } from '../src/protocol.js'

function frames(text, chunkChars = 500, id = 'task-' + crypto.randomBytes(4).toString('hex')) {
  const b64 = encodeGzipBase64(text)
  const checksum = md5Hex(b64)
  const total = Math.ceil(b64.length / chunkChars) || 1
  const out = []
  for (let i = 0; i < total; i++) {
    out.push(
      JSON.stringify({
        app: 'large-qrcode-transfer',
        version: '1.0',
        id,
        index: i + 1,
        total,
        checksum,
        data: b64.slice(i * chunkChars, (i + 1) * chunkChars),
      }),
    )
  }
  return { frames: out, total, checksum, b64 }
}

test('纯文本分片：按扫描顺序直接拼接', () => {
  const s = new ScanSession()
  assert.equal(s.accept('AAA').status, ACCEPT_ADDED)
  assert.equal(s.accept('BBB').status, ACCEPT_ADDED)
  assert.equal(s.accept('CCC').status, ACCEPT_ADDED)
  assert.equal(s.getResult().text, 'AAABBBCCC')
})

test('纯文本分片：内容原样保存，不 trim 不补换行', () => {
  const s = new ScanSession()
  s.accept('  Hello\n')
  s.accept('World  ')
  assert.equal(s.getResult().text, '  Hello\nWorld  ')
})

test('纯文本分片：相邻重复判定为重复并忽略，不增加进度', () => {
  const s = new ScanSession()
  s.accept('AAA')
  assert.equal(s.accept('AAA').status, ACCEPT_DUPLICATE)
  assert.equal(s.accept('AAA').status, ACCEPT_DUPLICATE)
  s.accept('BBB')
  assert.equal(s.accept('BBB').status, ACCEPT_DUPLICATE)
  assert.equal(s.getProgress().received, 2)
  assert.equal(s.getResult().text, 'AAABBB')
  assert.equal(s.getProgress().duplicates, 3)
})

test('纯文本分片：自动播放循环时重复出现的旧分片也按内容去重', () => {
  const s = new ScanSession()
  s.accept('AAA')
  s.accept('BBB')
  // 生成端自动播放循环回到第一张：内容已接收过 → 忽略，不追加
  assert.equal(s.accept('AAA').status, ACCEPT_DUPLICATE)
  assert.equal(s.getResult().text, 'AAABBB')
  assert.equal(s.getProgress().received, 2)
})

test('纯文本分片：force 选项可强制追加（「加入连续任务」按钮）', () => {
  const s = new ScanSession()
  s.accept('AAA')
  assert.equal(s.accept('AAA', { force: true }).status, ACCEPT_ADDED)
  assert.equal(s.getResult().text, 'AAAAAA')
})

test('纯文本分片：空内容也可保存（不丢分片）', () => {
  const s = new ScanSession()
  s.accept('')
  assert.equal(s.getProgress().received, 1)
  assert.equal(s.getResult().ok, true)
})

test('协议帧：乱序接收也能正确合并并校验恢复', () => {
  const text = '协议帧文本😀'.repeat(300)
  const { frames: fs, total } = frames(text, 300)
  const s = new ScanSession()
  const order = [...Array(total).keys()].reverse()
  for (const i of order) {
    const r = s.accept(fs[i])
    assert.ok([ACCEPT_ADDED].includes(r.status), `status=${r.status}`)
  }
  const p = s.getProgress()
  assert.equal(p.received, total)
  assert.equal(p.total, total)
  assert.equal(p.remaining, 0)
  assert.equal(p.percent, 100)
  assert.equal(p.complete, true)
  assert.equal(p.recoveryStatus, RECOVERY_OK)
  const res = s.getResult()
  assert.equal(res.ok, true)
  assert.equal(res.text, text)
  assert.equal(res.checksumVerified, true)
})

test('协议帧：重复分片不增加进度、不重置任务', () => {
  const { frames: fs, total } = frames('hello world', 8)
  const s = new ScanSession()
  s.accept(fs[0])
  s.accept(fs[0])
  assert.equal(s.accept(fs[0]).status, ACCEPT_DUPLICATE)
  assert.equal(s.getProgress().received, 1)
  assert.equal(s.getProgress().total, total)
  assert.equal(s.getProgress().duplicates, 2)
})

test('协议帧：同一编号收到不同内容判定冲突，不覆盖已有分片', () => {
  const { frames: fs, total } = frames('hello world'.repeat(20), 8)
  const s = new ScanSession()
  s.accept(fs[0])
  const f = JSON.parse(fs[0])
  f.data = f.data.split('').reverse().join('')
  const r = s.accept(JSON.stringify(f))
  assert.equal(r.status, ACCEPT_CONFLICT)
  assert.equal(s.getProgress().received, 1)
  assert.equal(s.getProgress().invalid, 1)
  // 之后补齐其余分片仍能恢复（第 1 片保持原值）
  for (let i = 1; i < total; i++) s.accept(fs[i])
  assert.equal(s.getResult().ok, true)
})

test('协议帧：缺分片时统计缺失编号，补齐后自动恢复', () => {
  // 用不可压缩的随机内容，保证 base64 分片数 >= 4
  const text = Array.from({ length: 40 }, () => crypto.randomBytes(4).toString('hex')).join('')
  const { frames: fs, total } = frames(text, 20)
  assert.ok(total >= 4, `total=${total}`)
  const s = new ScanSession()
  const dropped = [1, 3]
  for (let i = 0; i < total; i++) {
    if (!dropped.includes(i + 1)) s.accept(fs[i])
  }
  const p = s.getProgress()
  assert.equal(p.remaining, dropped.length)
  assert.deepEqual(p.missing, dropped)
  assert.equal(p.complete, false)
  assert.equal(s.getResult().ok, false)

  for (const idx of dropped) {
    const r = s.accept(fs[idx - 1])
    assert.equal(r.status, ACCEPT_ADDED)
  }
  assert.equal(s.getResult().ok, true)
  assert.equal(s.getResult().text, text)
})

test('协议帧：chendsum 被篡改时恢复失败并标记 FAILED', () => {
  const { frames: fs } = frames('data integrity', 4)
  const tampered = fs.map((f) => {
    const o = JSON.parse(f)
    o.data = o.data.replace(/A/g, 'B')
    return JSON.stringify(o)
  })
  const s = new ScanSession()
  for (const f of tampered) s.accept(f)
  const p = s.getProgress()
  assert.equal(p.recoveryStatus, RECOVERY_FAILED)
  const res = s.getResult()
  assert.equal(res.ok, false)
  assert.equal(res.checksumVerified, false)
})

test('协议帧：版本不支持 / 字段非法 → invalid，且不创建任务', () => {
  const s = new ScanSession()
  const r = s.accept(JSON.stringify({ app: 'large-qrcode-transfer', version: '9.9', id: 'x', index: 1, total: 1, checksum: 'a', data: 'b' }))
  assert.equal(r.status, ACCEPT_INVALID)
  assert.equal(s.isEmpty(), true)
})

test('协议帧：同一任务 total/checksum 不一致 → conflict', () => {
  const a = frames('aaa', 2, 'same-id')
  const b = frames('bbbbbbbbbb', 2, 'same-id')
  const s = new ScanSession()
  s.accept(a.frames[0])
  const r = s.accept(b.frames[0])
  assert.ok(r.status === ACCEPT_CONFLICT || r.status === ACCEPT_INVALID, r.status)
})

test('多任务隔离：不同 id 分片归入各自任务，互不影响', () => {
  const A = frames('任务A内容 '.repeat(20), 50, 'id-A')
  const B = frames('任务B内容 '.repeat(20), 50, 'id-B')
  const s = new ScanSession()
  s.accept(A.frames[0])
  // 第 2 个任务的第一片：应返回 other-task，且不切换活动任务（活动任务仍为 A）
  const r = s.accept(B.frames[0])
  assert.equal(r.status, ACCEPT_OTHER_TASK)
  assert.equal(s.activeTaskId, 'id-A')
  assert.equal(s.getProgress().received, 1)
  assert.equal(s.getProgress('id-B').received, 1)
  // 任务列表有两个
  assert.equal(s.listTasks().length, 2)
  // 完成 A
  for (let i = 1; i < A.frames.length; i++) s.accept(A.frames[i])
  assert.equal(s.getProgress('id-A').complete, true)
  assert.equal(s.getResult('id-A').text, '任务A内容 '.repeat(20))
  // B 仍未完成
  assert.equal(s.getProgress('id-B').complete, false)
  // setActiveTask 切换
  s.setActiveTask('id-B')
  assert.equal(s.activeTaskId, 'id-B')
  assert.equal(s.getProgress().received, 1)
})

test('纯文本与协议帧可共存，纯文本任务不覆盖 frame 任务', () => {
  const A = frames('abc'.repeat(50), 10, 'id-X')
  const s = new ScanSession()
  s.accept(A.frames[0])
  assert.equal(s.activeTaskId, 'id-X')
  const r = s.accept('plain chunk')
  assert.equal(r.status, ACCEPT_OTHER_TASK)
  assert.equal(s.activeTaskId, 'id-X')
  assert.equal(s.getProgress(PLAIN_TASK_ID).kind, TASK_KIND_PLAIN)
  assert.equal(s.getProgress('id-X').kind, TASK_KIND_FRAME)
  assert.equal(s.listTasks().length, 2)
})

test('reset 清空全部任务', () => {
  const s = new ScanSession()
  s.accept('AAA')
  const A = frames('abc'.repeat(50), 10, 'id-Y')
  s.accept(A.frames[0])
  assert.equal(s.isEmpty(), false)
  s.reset()
  assert.equal(s.isEmpty(), true)
  assert.equal(s.activeTaskId, null)
  assert.equal(s.getProgress().received, 0)
})

test('结果与原文逐字节一致（SHA-256）', () => {
  const text = '字节一致性测试🎉\n'.repeat(500)
  const { frames: fs } = frames(text, 400)
  const s = new ScanSession()
  for (const f of fs) s.accept(f)
  const res = s.getResult()
  const h1 = crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')
  const h2 = crypto.createHash('sha256').update(Buffer.from(res.text, 'utf8')).digest('hex')
  assert.equal(h1, h2)
  assert.deepEqual(Buffer.from(res.bytes), Buffer.from(text, 'utf8'))
})
