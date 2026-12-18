import { test } from 'node:test'
import assert from 'node:assert/strict'
import { txtFileName } from '../src/file.js'
import { buildVideoConstraints, RESOLUTION_OPTIONS } from '../src/camera.js'

test('txtFileName：沿用 Android 端格式 二维码扫描_YYYYMMDD_HHmmss.txt', () => {
  const d = new Date(2026, 8, 23, 9, 45, 30)
  assert.equal(txtFileName(d), '二维码扫描_20260923_094530.txt')
})

test('txtFileName：个位数补零', () => {
  const d = new Date(2026, 0, 2, 3, 4, 5)
  assert.equal(txtFileName(d), '二维码扫描_20260102_030405.txt')
})

test('buildVideoConstraints：默认请求 1920×1080 + 后置摄像头（ideal，非 exact）', () => {
  const c = buildVideoConstraints(null, 'environment', 'auto')
  assert.equal(c.audio, false)
  assert.deepEqual(c.video.width, { ideal: 1920 })
  assert.deepEqual(c.video.height, { ideal: 1080 })
  assert.deepEqual(c.video.facingMode, { ideal: 'environment' })
  assert.equal(c.video.frameRate, undefined)
})

test('buildVideoConstraints：指定设备时用 deviceId exact；分辨率档位生效', () => {
  const c = buildVideoConstraints('dev-1', 'environment', '1440p')
  assert.deepEqual(c.video.deviceId, { exact: 'dev-1' })
  assert.equal(c.video.facingMode, undefined)
  assert.deepEqual(c.video.width, { ideal: 1920 })
  assert.deepEqual(c.video.height, { ideal: 1440 })
  for (const key of Object.keys(RESOLUTION_OPTIONS)) {
    const cc = buildVideoConstraints(null, 'environment', key)
    assert.ok(cc.video.width.ideal >= 1280)
  }
})
