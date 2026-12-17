'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { buildRecordsForFile, isValidTitle } = require('../../src/index/IndexBuilder');
const { buildRecordsForFiles } = require('../../src/index/IndexBuilder');
const { mkStats } = require('../../src/index/ScanStats');
const { RouterIndex } = require('../../src/index/RouterIndex');
const { search } = require('../../src/search/SearchEngine');
const { clearCache: clearAlias } = require('../../src/resolver/AliasResolver');
const { clearCache: clearRoot } = require('../../src/resolver/ProjectRootResolver');

function mkProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtj-pipe-'));
  const w = (rel, c = '') => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c);
    return f;
  };
  return { root, w };
}

test('fallback: 组件不存在但有有效标题 → 保留记录，跳转路由定义文件', () => {
  const { root, w } = mkProject();
  w('package.json', '{}');
  const rf = w('src/router/index.js', `export default [{ path: '/x', meta: { title: '缺失组件' }, component: () => import('@/views/missing.vue') }];`);
  const stats = mkStats();
  const records = buildRecordsForFile(fs.readFileSync(rf, 'utf8'), rf, root, { stats });
  assert.equal(records.length, 1);
  assert.equal(records[0].jumpType, 'router');
  assert.equal(records[0].absoluteFile, rf);
  assert.equal(records[0].line, 1);
  assert.equal(stats.componentFailed, 1);
  assert.equal(stats.fallbackEntries, 1);
  assert.ok(stats.diagnostics.some((d) => d.reason === 'component-not-found'));
});

test('fallback: 无标题且无组件 → 过滤并记录原因', () => {
  const { root, w } = mkProject();
  w('package.json', '{}');
  const rf = w('src/router/index.js', `export default [{ path: '/x' }];`);
  const stats = mkStats();
  const records = buildRecordsForFile(fs.readFileSync(rf, 'utf8'), rf, root, { stats });
  assert.equal(records.length, 0);
  assert.equal(stats.filteredEntries, 1);
  assert.ok(stats.diagnostics.some((d) => d.reason === 'no-title-and-no-component'));
});

test('fallback: 标题无效但组件可解析 → 仍保留（回退到组件文件名搜索）', () => {
  const { root, w } = mkProject();
  w('package.json', '{}');
  w('src/views/login.vue', '<template/>');
  const rf = w('src/router/index.js', `export default [{ path: '/login', component: () => import('@/views/login.vue') }];`);
  const records = buildRecordsForFile(fs.readFileSync(rf, 'utf8'), rf, root);
  assert.equal(records.length, 1);
  assert.equal(records[0].jumpType, 'component');
  assert.equal(records[0].title, '');
});

test('isValidTitle: 空白 / 标点 / 字母数字 判定', () => {
  assert.equal(isValidTitle('用户管理'), true);
  assert.equal(isValidTitle('Login'), true);
  assert.equal(isValidTitle(''), false);
  assert.equal(isValidTitle('   '), false);
  assert.equal(isValidTitle('---'), false);
});

test('diagnostics: 语法错误文件不抛异常，统计 parseFailed', () => {
  const { root, w } = mkProject();
  w('package.json', '{}');
  const bad = w('src/router/bad.js', 'export default [{ path: "/a", title: "半');
  const stats = mkStats();
  const records = buildRecordsForFile(fs.readFileSync(bad, 'utf8'), bad, root, { stats });
  assert.ok(Array.isArray(records));
  assert.equal(stats.filesParseFailed, 1);
  assert.ok(stats.diagnostics.some((d) => d.stage === 'parse'));
});

test('diagnostics: 扫描到文件但 0 条路由时 failureSummary 有主要原因', () => {
  const { root, w } = mkProject();
  w('package.json', '{}');
  const rf = w('src/router/index.js', `export default [{ path: '/a', meta: { title: '甲' }, component: () => import('@/views/nope.vue') }, { path: '/b' }];`);
  const stats = mkStats();
  buildRecordsForFile(fs.readFileSync(rf, 'utf8'), rf, root, { stats, debugDiagnostics: true });
  // 标题有效 + 组件缺失 → 降级保留，不会为 0；但 component 失败原因应被统计
  assert.ok(stats.failureSummary['component:component-not-found'] >= 1);
  assert.ok(stats.failureSummary['filter:no-title-and-no-component'] >= 1);
});

test('diagnostics: buildRecordsForFiles 聚合多个文件的统计', () => {
  const { root, w } = mkProject();
  w('package.json', '{}');
  w('src/views/home.vue', '<template/>');
  const a = w('src/router/a.js', `export default [{ path: '/a', meta: { title: '首页' }, component: () => import('@/views/home.vue') }];`);
  const b = w('src/router/b.js', `export default [{ path: '/b', meta: { title: '缺失' }, component: () => import('@/views/none.vue') }];`);
  const files = [
    { routerFile: a, code: fs.readFileSync(a, 'utf8') },
    { routerFile: b, code: fs.readFileSync(b, 'utf8') },
  ];
  const { records, stats } = buildRecordsForFiles(files, { workspaceRoots: [root] });
  assert.equal(records.length, 2);
  assert.equal(stats.filesDiscovered, 2);
  assert.equal(stats.normalEntries, 1);
  assert.equal(stats.fallbackEntries, 1);
  assert.equal(stats.totalEntries, 2);
});

test('专项: 项目 A/B 使用相同 router 文件，根目录/别名/组件位置不同', () => {
  clearAlias();
  clearRoot();
  const routerCode = `
    export default [
      { path: '/user', meta: { title: '用户管理' }, component: () => import('@/views/user.vue') },
    ];
  `;
  // 项目 A：有 package.json + vite.config.js alias @ -> src，组件存在
  const a = mkProject();
  a.w('package.json', '{}');
  a.w('vite.config.js', `import path from 'path'; export default { resolve: { alias: { '@': path.resolve(__dirname, 'src') } } };`);
  a.w('src/views/user.vue', '<template/>');
  const rfA = a.w('src/router/index.js', routerCode);

  // 项目 B：无 package.json，无别名配置，组件在 src/views 存在（靠 fallback 或路径）
  const b = mkProject();
  const rfB = b.w('src/router/index.js', routerCode);

  // 项目 C：router 文件在子目录，alias 在子包，但子包没有 package.json，alias 在父目录
  const c = mkProject();
  c.w('package.json', '{}');
  c.w('apps/web/vite.config.js', `import path from 'path'; export default { resolve: { alias: { '@': path.resolve(__dirname, 'src') } } };`);
  c.w('apps/web/src/views/user.vue', '<template/>');
  const rfC = c.w('apps/web/src/router/index.js', routerCode);

  const stA = mkStats();
  const recA = buildRecordsForFile(fs.readFileSync(rfA, 'utf8'), rfA, a.root, { stats: stA });
  assert.equal(recA.length, 1);
  assert.equal(recA[0].jumpType, 'component', 'A: 组件应解析成功');

  const stB = mkStats();
  const recB = buildRecordsForFile(fs.readFileSync(rfB, 'utf8'), rfB, undefined, { workspaceRoots: [b.root] });
  assert.equal(recB.length, 1, 'B: 不应整体为空——标题有效，应降级保留');
  assert.equal(recB[0].title, '用户管理');
  assert.equal(recB[0].jumpType, 'router', 'B: 组件不存在，降级到路由定义文件');
  assert.ok(stB !== null);
  assert.ok(recB[0].absoluteFile === rfB);

  // B 补上组件文件后，同一 router 文件可解析为组件
  b.w('src/views/user.vue', '<template/>');
  clearAlias();
  clearRoot();
  const recB2 = buildRecordsForFile(fs.readFileSync(rfB, 'utf8'), rfB, undefined, { workspaceRoots: [b.root] });
  assert.equal(recB2[0].jumpType, 'component', 'B: 补齐组件后恢复组件跳转');

  // C: 子包无 package.json → 项目根落在仓库根；子包 vite.config 读不到；@ 兜底到仓库根 src（不存在）→ 降级
  clearAlias();
  clearRoot();
  const stC = mkStats();
  const recC = buildRecordsForFile(fs.readFileSync(rfC, 'utf8'), rfC, undefined, { stats: stC, workspaceRoots: [c.root] });
  assert.equal(recC.length, 1, 'C: 至少保留降级记录，不整体为空');
  assert.equal(recC[0].title, '用户管理');
  // 若 C 的子包有 package.json，则项目根正确、组件可解析
  c.w('apps/web/package.json', '{}');
  clearAlias();
  clearRoot();
  const recC2 = buildRecordsForFile(fs.readFileSync(rfC, 'utf8'), rfC, undefined, { workspaceRoots: [c.root] });
  assert.equal(recC2[0].jumpType, 'component', 'C: 补 package.json 后恢复正常');
});

test('fallback 记录可被搜索并区分（jumpType 保留在记录上）', () => {
  const index = new RouterIndex();
  const { root, w } = mkProject();
  w('package.json', '{}');
  const rf = w('src/router/index.js', `export default [{ path: '/product/info', meta: { title: '产品信息管理' }, component: () => import('@/views/missing.vue') }];`);
  const records = buildRecordsForFile(fs.readFileSync(rf, 'utf8'), rf, root);
  index.replaceRouterFile(rf, records);
  const results = search(index, '产品信息');
  assert.equal(results.length, 1);
  assert.equal(results[0].jumpType, 'router');
  assert.equal(results[0].routePath, '/product/info');
});

test('路径处理: 中文目录与含空格目录', () => {
  const { root, w } = mkProject();
  w('package.json', '{}');
  w('项目 源码/视图/用户.vue', '<template/>');
  const rf = w('src/router/index.js', `export default [{ path: '/u', meta: { title: '用户' }, component: () => import('../../项目 源码/视图/用户.vue') }];`);
  const records = buildRecordsForFile(fs.readFileSync(rf, 'utf8'), rf, root);
  assert.equal(records.length, 1);
  assert.equal(records[0].jumpType, 'component');
  assert.ok(records[0].absoluteFile.endsWith(path.join('项目 源码', '视图', '用户.vue')));
});
