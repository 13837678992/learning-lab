'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { buildMenuRecords } = require('../../src/menu/MenuBuilder');
const { normalizeMenuUrl } = require('../../src/menu/urlUtils');
const { parseMenuText } = require('../../src/menu/MenuIndexer');
const { mergeRecords } = require('../../src/index/IndexMerger');
const { buildRecord } = require('../../src/index/RecordBuilder');

function makeProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtj-menu-'));
  const mk = (rel, c) => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c);
    return f;
  };
  mk('package.json', '{"name":"demo"}');
  return { root, mk };
}

test('menu: 没有任何 router 文件，仅外部菜单也能建立中文索引', () => {
  const { root, mk } = makeProject();
  mk('src/views/system/user.vue', '<template/>');
  const menu = mk('.vscode/router-title-jump.menu.json', JSON.stringify([
    { name: '系统管理', children: [{ name: '用户管理', url: '/system/user' }] },
  ]));
  const res = buildMenuRecords(menu, root, {});
  assert.equal(res.error, undefined);
  assert.equal(res.records.length, 1);
  assert.equal(res.records[0].title, '用户管理');
  assert.equal(res.records[0].jumpType, 'component');
  assert.equal(res.records[0].source, 'menu');
});

test('menu: 标准 name + url + children，多层嵌套保留层级', () => {
  const { root, mk } = makeProject();
  mk('src/views/product/info.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([
    { name: '业务管理', children: [{ name: '产品管理', children: [{ name: '产品信息', url: '/product/info' }] }] },
  ]));
  const res = buildMenuRecords(menu, root, {});
  assert.equal(res.records.length, 1);
  assert.equal(res.records[0].menuTrail, '业务管理 > 产品管理 > 产品信息');
  assert.equal(res.stats.menuDirectories, 2);
});

test('menu: 自定义字段名称（menuName/menuUrl/childList）与 data.menus 包装', () => {
  const { root, mk } = makeProject();
  mk('src/views/system/user.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify({
    code: 200,
    data: { menus: [{ menuName: '用户管理', menuUrl: '/system/user', childList: [] }] },
  }));
  const res = buildMenuRecords(menu, root, {});
  assert.equal(res.records[0].title, '用户管理');
  assert.equal(res.records[0].routePath, '/system/user');
  assert.equal(res.root, 'data.menus');
});

test('menu: 显式配置 data root', () => {
  const { root, mk } = makeProject();
  const menu = mk('.vscode/m.json', JSON.stringify({ result: { list: [{ name: '甲', url: '/a' }] } }));
  const res = buildMenuRecords(menu, root, { root: 'result.list' });
  assert.equal(res.records.length, 1);
});

test('menu: 多个疑似菜单数组时不随意选择，报歧义', () => {
  const { root, mk } = makeProject();
  const menu = mk('.vscode/m.json', JSON.stringify({ listA: [{ name: 'A', url: '/a' }], listB: [{ name: 'B', url: '/b' }] }));
  const res = buildMenuRecords(menu, root, {});
  assert.ok(res.error && res.error.includes('ambiguous'));
  assert.equal(res.records.length, 0);
});

test('menu: 自定义字段映射（zh/link）', () => {
  const { root, mk } = makeProject();
  mk('src/views/system/role.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([{ zh: '角色管理', link: '/system/role' }]));
  const res = buildMenuRecords(menu, root, { fields: { title: ['zh'], url: ['link'] } });
  assert.equal(res.records[0].title, '角色管理');
  assert.equal(res.records[0].jumpType, 'component');
});

test('menu: 无 URL 的目录节点不索引但保留层级；父级同时有 URL 和 children 时也索引', () => {
  const { root, mk } = makeProject();
  mk('src/views/system/index.vue', '<template/>');
  mk('src/views/system/user.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([
    { name: '系统管理', url: '/system', children: [{ name: '用户管理', url: '/system/user' }] },
  ]));
  const res = buildMenuRecords(menu, root, {});
  assert.equal(res.records.length, 2);
  assert.ok(res.records.find((r) => r.title === '系统管理'));
  assert.ok(res.records.find((r) => r.title === '用户管理'));
});

test('menu: URL 规范化（query / hash / 尾斜杠 / 无前导斜杠 / 微前端前缀）', () => {
  assert.equal(normalizeMenuUrl('/a/b?x=1').normalized, '/a/b');
  assert.equal(normalizeMenuUrl('#/a/b').normalized, '/a/b');
  assert.equal(normalizeMenuUrl('/a/b/').normalized, '/a/b');
  assert.equal(normalizeMenuUrl('a/b').normalized, '/a/b');
  assert.equal(normalizeMenuUrl('/front-ocr/form/extract', ['/front-ocr']).normalized, '/form/extract');
  assert.equal(normalizeMenuUrl('/x/front-ocr/form', ['/front-ocr']).normalized, '/x/front-ocr/form');
  assert.equal(normalizeMenuUrl('https://example.com/a').isExternal, true);
  assert.equal(normalizeMenuUrl('#/a/b').raw, '#/a/b');
});

test('menu: 精确组件路径映射（menuUrlMap）优先于约定式查找', () => {
  const { root, mk } = makeProject();
  mk('src/views/custom/User.vue', '<template/>');
  mk('src/views/system/user.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([{ name: '用户管理', url: '/system/user' }]));
  const res = buildMenuRecords(menu, root, { urlMap: { '/system/user': 'src/views/custom/User.vue' } });
  assert.equal(res.records[0].absoluteFile, path.join(root, 'src/views/custom/User.vue'));
  assert.equal(res.records[0].componentResolveVia, 'map');
});

test('menu: 显式组件字段优先（componentPath）', () => {
  const { root, mk } = makeProject();
  mk('src/views/custom/User.vue', '<template/>');
  mk('src/views/system/user.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([{ name: '用户管理', url: '/system/user', componentPath: '@/views/custom/User.vue' }]));
  const res = buildMenuRecords(menu, root, {});
  assert.equal(res.records[0].componentResolveVia, 'explicit');
  assert.equal(res.records[0].absoluteFile, path.join(root, 'src/views/custom/User.vue'));
});

test('menu: 约定式路径解析命中 views/pages 下真实文件', () => {
  const { root, mk } = makeProject();
  mk('src/pages/order/list.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([{ name: '订单列表', url: '/order/list' }]));
  const res = buildMenuRecords(menu, root, {});
  assert.equal(res.records[0].componentResolveVia, 'convention');
  assert.ok(res.records[0].absoluteFile.endsWith(path.join('src', 'pages', 'order', 'list.vue')));
});

test('menu: 多个候选组件冲突时不随意选择，记为 conflict 并保留降级记录', () => {
  const { root, mk } = makeProject();
  mk('src/views/system/user.vue', '<template/>');
  mk('src/views/system/user/index.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([{ name: '用户管理', url: '/system/user' }]));
  const res = buildMenuRecords(menu, root, {});
  assert.equal(res.records[0].componentStatus, 'conflict');
  assert.equal(res.records[0].jumpType, 'router');
  assert.ok(res.stats.menuConflicts >= 1);
});

test('menu: views/pages 同时存在候选时约定式查找报冲突', () => {
  const { root, mk } = makeProject();
  mk('src/views/system/user.vue', '<template/>');
  mk('src/pages/system/user.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([{ name: '用户管理', url: '/system/user' }]));
  const res = buildMenuRecords(menu, root, { viewsDir: 'src/custom-views' });
  assert.equal(res.records[0].componentStatus, 'conflict');
});

test('menu: 组件文件不存在 → 保留菜单索引，降级到菜单 JSON 节点行', () => {
  const { root, mk } = makeProject();
  const menu = mk('.vscode/m.json', JSON.stringify([
    { name: '系统管理', children: [
      { name: '角色管理', url: '/system/role' },
      { name: '产品信息管理', url: '/product/info' },
    ] },
  ], null, 2));
  const res = buildMenuRecords(menu, root, {});
  const target = res.records.find((r) => r.title === '产品信息管理');
  assert.equal(target.jumpType, 'router');
  assert.equal(target.componentStatus, 'missing');
  assert.equal(target.absoluteFile, menu);
  assert.ok(target.line > 1, '行号应定位到节点而非第一行');
  const lines = fs.readFileSync(menu, 'utf8').split('\n');
  assert.ok(lines[target.line - 1].includes('产品信息管理'));
});

test('menu: 外部 HTTP URL 标记为 external，不当作本地路径', () => {
  const { root, mk } = makeProject();
  const menu = mk('.vscode/m.json', JSON.stringify([{ name: '外部链接', url: 'https://example.com/x' }]));
  const res = buildMenuRecords(menu, root, {});
  assert.equal(res.records[0].componentStatus, 'external');
  assert.equal(res.records[0].absoluteFile, menu);
});

test('menu: JSON 格式错误返回明确错误，不抛出', () => {
  const { root, mk } = makeProject();
  const menu = mk('.vscode/m.json', '{bad json');
  const res = buildMenuRecords(menu, root, {});
  assert.ok(res.error && res.error.includes('json-parse-error'));
  assert.equal(res.records.length, 0);
});

test('menu: 同名不同 URL 菜单都保留；同 URL 重复菜单去重并合并标题', () => {
  const { root, mk } = makeProject();
  mk('src/views/system/user.vue', '<template/>');
  mk('src/views/admin/user.vue', '<template/>');
  const menu = mk('.vscode/m.json', JSON.stringify([
    { name: '用户管理', url: '/system/user' },
    { name: '用户管理', url: '/admin/user' },
    { name: '用户信息管理', url: '/system/user' },
  ]));
  const res = buildMenuRecords(menu, root, {});
  const titles = res.records.map((r) => r.title);
  assert.ok(titles.includes('用户管理'));
  assert.equal(res.records.filter((r) => r.routePath === '/system/user').length, 1);
  const merged = res.records.find((r) => r.routePath === '/system/user');
  assert.ok((merged.altTitles || []).includes('用户信息管理'));
});

test('menu: 不同项目相同 URL 各自保留（索引不串项目）', () => {
  const a = makeProject();
  const b = makeProject();
  a.mk('src/views/system/user.vue', '<template/>');
  b.mk('src/views/system/user.vue', '<template/>');
  const ma = a.mk('.vscode/m.json', JSON.stringify([{ name: '用户管理', url: '/system/user' }]));
  const mb = b.mk('.vscode/m.json', JSON.stringify([{ name: '用户管理', url: '/system/user' }]));
  const ra = buildMenuRecords(ma, a.root, {});
  const rb = buildMenuRecords(mb, b.root, {});
  assert.equal(ra.records.length, 1);
  assert.equal(rb.records.length, 1);
  assert.notEqual(ra.records[0].absoluteFile, rb.records[0].absoluteFile);
  assert.notEqual(ra.records[0].id, rb.records[0].id);
});

test('merge: hybrid 合并静态路由与外部菜单（同 URL 同组件）', () => {
  const root = '/proj';
  const comp = '/proj/src/views/system/user.vue';
  const stat = buildRecord({
    title: '用户管理', routePath: '/system/user', component: '@/views/system/user.vue',
    absoluteFile: comp, routerFile: '/proj/src/router/index.js', projectRoot: root,
    sourceFile: '/proj/src/router/index.js', line: 3, jumpType: 'component', source: 'static',
  });
  const menu = buildRecord({
    title: '用户信息管理', routePath: '/system/user', component: '',
    absoluteFile: comp, routerFile: '/proj/.vscode/router-title-jump.menu.json', projectRoot: root,
    sourceFile: '/proj/.vscode/router-title-jump.menu.json', line: 5, jumpType: 'component', source: 'menu',
    menuTrail: '系统管理 > 用户信息管理', menuUrl: '/system/user',
  });
  const { records, stats } = mergeRecords([stat], [menu]);
  assert.equal(records.length, 1);
  assert.equal(records[0].source, 'merged');
  assert.ok((records[0].altTitles || []).includes('用户信息管理'));
  assert.equal(stats.mergedCount, 1);

  const menu2 = buildRecord({
    title: '用户信息管理', routePath: '/admin/user', component: '',
    absoluteFile: '/proj/src/views/admin/user.vue', routerFile: '/proj/.vscode/router-title-jump.menu.json', projectRoot: root,
    sourceFile: '/proj/.vscode/router-title-jump.menu.json', line: 5, jumpType: 'component', source: 'menu',
  });
  assert.equal(mergeRecords([stat], [menu2]).records.length, 2);
});

test('menu: parseMenuText 空数组 / 非菜单对象不报错', () => {
  const r1 = parseMenuText('m.json', '[]', {});
  assert.equal(r1.entries.length, 0);
  const r2 = parseMenuText('m.json', '{"foo":1}', {});
  assert.equal(r2.entries.length, 0);
});

test('menu: menuFallback=false 时组件未定位的菜单被过滤并记录原因', () => {
  const { root, mk } = makeProject();
  const menu = mk('.vscode/m.json', JSON.stringify([
    { name: '已定位', url: '/system/user' },
    { name: '未定位', url: '/product/info' },
  ]));
  mk('src/views/system/user.vue', '<template/>');
  const res = buildMenuRecords(menu, root, { fallback: false });
  assert.equal(res.records.length, 1);
  assert.equal(res.records[0].title, '已定位');
  assert.ok(res.stats.failureSummary['menu:component-not-located-filtered'] >= 1);
});
