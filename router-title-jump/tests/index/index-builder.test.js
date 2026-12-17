'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const { buildRecordsForFile } = require('../../src/index/IndexBuilder');

const ROOT = path.join(__dirname, '..', 'fixtures', 'sample-project');
const ROUTER_FILE = path.join(ROOT, 'src', 'router', 'index.js');

test('IndexBuilder: 解析 fixture 路由并组装出可跳转记录', () => {
  const code = fs.readFileSync(ROUTER_FILE, 'utf8');
  const records = buildRecordsForFile(code, ROUTER_FILE, ROOT);

  assert.equal(records.length, 3);
  const byTitle = new Map(records.map((r) => [r.title, r]));

  assert.equal(
    byTitle.get('首页').absoluteFile,
    path.join(ROOT, 'src', 'views', 'home', 'index.vue')
  );
  assert.equal(
    byTitle.get('登录').absoluteFile,
    path.join(ROOT, 'src', 'pages', 'login.vue')
  );
  assert.equal(
    byTitle.get('按钮').absoluteFile,
    path.join(ROOT, 'src', 'components', 'Button.vue')
  );

  // 记录已带检索字段
  assert.equal(byTitle.get('首页').fullPinyin, 'shouye');
  assert.ok(byTitle.get('首页').keywords.length > 0);
});

test('IndexBuilder: 组件文件不存在时保留降级记录（跳转路由定义文件）', () => {
  const code = `export default [{ path: '/x', title: '缺失', component: () => import('@/nope/missing.vue') }];`;
  const records = buildRecordsForFile(code, ROUTER_FILE, ROOT);
  assert.equal(records.length, 1);
  assert.equal(records[0].jumpType, 'router');
  assert.equal(records[0].absoluteFile, ROUTER_FILE);
  assert.equal(records[0].title, '缺失');
});

test('IndexBuilder: 无标题且无组件时过滤', () => {
  const code = `export default [{ path: '/x' }, { path: '/y', meta: {} }];`;
  const records = buildRecordsForFile(code, ROUTER_FILE, ROOT);
  assert.equal(records.length, 0);
});
