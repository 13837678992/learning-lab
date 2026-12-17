'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { findProjectRoot, clearCache } = require('../../src/resolver/ProjectRootResolver');
const { buildRecordsForFile } = require('../../src/index/IndexBuilder');

function mk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtj-root-'));
  const w = (rel, c = '') => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c);
    return f;
  };
  return { root, w };
}

beforeEach(() => clearCache());

test('root: 无 package.json 时识别 vite.config.js 所在目录为项目根', () => {
  const { root, w } = mk();
  w('vite.config.js', `export default { resolve: { alias: { '@': require('path').resolve(__dirname, 'src') } } };`);
  w('src/views/home.vue', '<template/>');
  const rf = w('src/router/index.js', `export default [{ path: '/', meta: { title: '首页' }, component: () => import('@/views/home.vue') }];`);
  assert.equal(findProjectRoot(rf), root);
  const records = buildRecordsForFile(fs.readFileSync(rf, 'utf8'), rf);
  assert.equal(records.length, 1);
  assert.equal(records[0].jumpType, 'component');
});

test('root: 无任何项目标识时回退到 workspaceRoot；无 workspace 时退回起始目录', () => {
  const { root, w } = mk();
  const rf = w('src/router/index.js', 'export default [];');
  assert.equal(findProjectRoot(rf), path.join(root, 'src/router'));
  assert.equal(findProjectRoot(rf, { workspaceRoots: [root] }), root);
});

test('root: 多 workspace 时选包含该文件的最深 workspace，不使用 workspaceFolders[0]', () => {
  const { root, w } = mk();
  const appA = path.join(root, 'apps/a');
  const appB = path.join(root, 'apps/b');
  const rfB = w('apps/b/src/router/index.js', 'export default [];');
  assert.equal(findProjectRoot(rfB, { workspaceRoots: [appA, appB] }), appB);
});

test('root: 取最近的项目标识（monorepo 子包优先于根）', () => {
  const { root, w } = mk();
  w('package.json', '{"name":"mono"}');
  w('apps/web/package.json', '{"name":"web"}');
  const rf = w('apps/web/src/router/index.js', 'export default [];');
  assert.equal(findProjectRoot(rf), path.join(root, 'apps/web'));
});

test('root: 配置文件位于 config 子目录时仍识别项目根', () => {
  const { root, w } = mk();
  w('config/vite.config.ts', `export default { resolve: { alias: { '@': require('path').resolve(__dirname, '../src') } } };`);
  w('src/views/home.vue', '<template/>');
  const rf = w('src/router/index.js', `export default [{ path: '/', meta: { title: '首页' }, component: () => import('@/views/home.vue') }];`);
  assert.equal(findProjectRoot(rf), root);
  const records = buildRecordsForFile(fs.readFileSync(rf, 'utf8'), rf);
  assert.equal(records.length, 1);
  assert.equal(records[0].jumpType, 'component');
});
