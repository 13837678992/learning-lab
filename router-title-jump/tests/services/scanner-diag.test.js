'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

const Module = require('module');
const origLoad = Module._load;

function makeProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtj-scan-'));
  const w = (rel, c = '') => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c);
    return f;
  };
  return { root, w };
}

function makeScanner(root, allFiles, configOverrides = {}) {
  const logs = [];
  const sink = { appendLine: (l) => logs.push(l) };

  const vscodeStub = {
    workspace: {
      workspaceFolders: [{ uri: { fsPath: root } }],
      findFiles: async (_glob, exclude) => {
        const glob = String(_glob);
        const wantRouter = glob.includes('router');
        return allFiles
          .filter((f) => /\.(js|ts)$/.test(f))
          .filter(() => wantRouter)
          .filter((f) => !exclude || !/[\\/](node_modules|dist|build|out|\.git)[\\/]/.test(f))
          .map((fsPath) => ({ fsPath, toString: () => fsPath }));
      },
    },
  };
  Module._load = function (request) {
    if (request === 'vscode') return vscodeStub;
    return origLoad.apply(this, arguments);
  };
  try {
    for (const key of Object.keys(require.cache)) {
      if (key.includes('/src/')) delete require.cache[key];
    }
    const logger = require('../../src/utils/logger');
    logger.setSink(sink);
    logger.setDebug(false);
    const { ConfigService } = require('../../src/config/ConfigService');
    const { RouterIndex } = require('../../src/index/RouterIndex');
    const { CacheManager } = require('../../src/cache/CacheManager');
    const { WorkspaceScanner } = require('../../src/services/WorkspaceScanner');
    const config = new ConfigService();
    const overrides = {
      routerGlobs: ['**/router/**/*.{js,ts,jsx,tsx}'],
      exclude: '**/{node_modules,dist,build,out,.git}/**',
      indexMode: 'hybrid',
      menuFiles: ['.vscode/router-title-jump.menu.json'],
      menuRoot: '',
      menuFields: {},
      menuUrlPrefixes: [],
      menuUrlMap: {},
      menuViewsDir: 'src/views',
      menuComponentDirs: ['src/views', 'src/pages'],
      menuExtensions: ['.vue', '.jsx', '.tsx', '.js', '.ts'],
      menuConvention: true,
      menuFallback: true,
      debug: false,
      titleFields: [],
      titleFallback: [],
      aliases: {},
      projectRoot: '',
      ...configOverrides,
    };
    for (const key of Object.keys(overrides)) {
      Object.defineProperty(config, key, { get: () => overrides[key], configurable: true });
    }
    const index = new RouterIndex();
    const cache = new CacheManager();
    const scanner = new WorkspaceScanner(index, cache, config);
    return { scanner, index, logs };
  } finally {
    Module._load = origLoad;
  }
}

test('scanner: 只有外部菜单、无 router 文件时仍建立索引', async () => {
  const { root, w } = makeProject();
  w('package.json', '{}');
  w('src/views/system/user.vue', '<template/>');
  w('.vscode/router-title-jump.menu.json', JSON.stringify([
    { name: '系统管理', children: [{ name: '用户管理', url: '/system/user' }] },
  ]));
  const { scanner, index } = makeScanner(root, []);
  const stats = await scanner.scanAll();
  assert.equal(index.size(), 1);
  assert.equal(stats.staticEntries, 0);
  assert.equal(stats.menuEntriesTotal, 1);
  assert.equal(index.all()[0].title, '用户管理');
});

test('scanner: 扫描日志包含 0 路由 WARN 诊断', async () => {
  const { root, w } = makeProject();
  w('package.json', '{}');
  const rf = w('src/router/index.js', `export default [{ path: '/a' }];`);
  const { scanner, logs } = makeScanner(root, [rf]);
  const stats = await scanner.scanAll();
  assert.equal(stats.totalEntries, 0);
  assert.ok(logs.some((l) => l.includes('[WARN]') && l.includes('有效路由为 0')));
  assert.ok(logs.some((l) => l.includes('扫描完成：0 条路由 / 1 个路由文件')));
});

test('scanner: hybrid 合并静态与菜单同 URL 同组件', async () => {
  const { root, w } = makeProject();
  w('package.json', '{}');
  w('vite.config.js', `import path from 'path'; export default { resolve: { alias: { '@': path.resolve(__dirname, 'src') } } };`);
  w('src/views/system/user.vue', '<template/>');
  const rf = w('src/router/index.js', `export default [{ path: '/system/user', meta: { title: '用户管理' }, component: () => import('@/views/system/user.vue') }];`);
  w('.vscode/router-title-jump.menu.json', JSON.stringify([{ name: '用户信息管理', url: '/system/user' }]));
  const { scanner, index } = makeScanner(root, [rf]);
  const stats = await scanner.scanAll();
  assert.equal(index.size(), 1);
  const rec = index.all()[0];
  assert.equal(rec.source, 'merged');
  assert.ok((rec.altTitles || []).includes('用户信息管理'));
  assert.equal(stats.mergedCount, 1);
});

test('scanner: mode=static 忽略菜单；mode=menu 忽略 router', async () => {
  const { root, w } = makeProject();
  w('package.json', '{}');
  w('src/views/a.vue', '<template/>');
  const rf = w('src/router/index.js', `export default [{ path: '/a', meta: { title: '静态' }, component: () => import('@/views/a.vue') }];`);
  w('.vscode/router-title-jump.menu.json', JSON.stringify([{ name: '菜单页', url: '/a' }]));
  const s1 = makeScanner(root, [rf], { indexMode: 'static' });
  await s1.scanner.scanAll();
  assert.deepEqual(s1.index.all().map((r) => r.title), ['静态']);
  const s2 = makeScanner(root, [rf], { indexMode: 'menu' });
  await s2.scanner.scanAll();
  assert.deepEqual(s2.index.all().map((r) => r.title), ['菜单页']);
});

test('scanner: 菜单 JSON 损坏保留上次结果并标记 stale；修复后恢复', async () => {
  const { root, w } = makeProject();
  w('package.json', '{}');
  w('src/views/a.vue', '<template/>');
  const menu = w('.vscode/router-title-jump.menu.json', JSON.stringify([{ name: '菜单页', url: '/a' }]));
  const { scanner, index, logs } = makeScanner(root, []);
  await scanner.scanAll();
  assert.equal(index.size(), 1);
  fs.writeFileSync(menu, '{bad');
  await scanner.scanAll();
  assert.equal(index.size(), 1, '保留上次成功索引');
  assert.equal(index.all()[0].menuStale, true, '标记 stale');
  assert.ok(logs.some((l) => l.includes('[WARN]') && l.includes('菜单文件解析失败')));
  fs.writeFileSync(menu, JSON.stringify([{ name: '菜单页2', url: '/a' }]));
  await scanner.scanAll();
  assert.equal(index.all()[0].title, '菜单页2');
  assert.equal(scanner.menuStale, false);
});

test('scanner: scanFile 增量更新、removeFile 移除', async () => {
  const { root, w } = makeProject();
  w('package.json', '{}');
  w('src/views/a.vue', '<template/>');
  w('src/views/b.vue', '<template/>');
  const rf = w('src/router/a.js', `export default [{ path: '/a', meta: { title: '甲' }, component: () => import('@/views/a.vue') }];`);
  const rf2 = w('src/router/b.js', `export default [{ path: '/b', meta: { title: '乙' }, component: () => import('@/views/b.vue') }];`);
  const { scanner, index } = makeScanner(root, [rf, rf2]);
  await scanner.scanAll();
  assert.equal(index.size(), 2);
  fs.writeFileSync(rf, `export default [{ path: '/a', meta: { title: '甲改' }, component: () => import('@/views/a.vue') }];`);
  scanner.scanFile(rf);
  assert.ok(index.all().some((r) => r.title === '甲改'));
  scanner.removeFile(rf2);
  assert.equal(index.size(), 1);
});
