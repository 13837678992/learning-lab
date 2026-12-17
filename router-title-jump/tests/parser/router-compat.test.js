'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { parseRoutes } = require('../../src/parser/RouterParser');
const { buildRecordsForFile } = require('../../src/index/IndexBuilder');
const { findExistingFile, resolveRequestPath } = require('../../src/resolver/FileResolver');
const { findProjectRoot } = require('../../src/resolver/ProjectRootResolver');
const { mkStats } = require('../../src/index/ScanStats');

function makeProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtj-compat-'));
  const mk = (rel, c) => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c);
    return f;
  };
  mk('package.json', '{"name":"demo"}');
  for (const v of ['user', 'order', 'home', 'role']) {
    mk(`src/views/${v}.vue`, '<template/>');
  }
  return { root, mk };
}

function crossOpts() {
  return {
    resolveImport: (source, fromFile) => {
      const root = findProjectRoot(fromFile);
      const cand = source.startsWith('.')
        ? path.resolve(path.dirname(fromFile), source)
        : resolveRequestPath(source, fromFile, root, []);
      return findExistingFile(cand) || null;
    },
    readFile: (f) => fs.readFileSync(f, 'utf8'),
  };
}

test('compat: 原有写法 createRouter / new Router / export default 仍可用', () => {
  const code = `
    import { createRouter, createWebHistory } from 'vue-router';
    const routes = [
      { path: '/', meta: { title: '首页' }, component: () => import('@/views/home.vue') },
    ];
    export default createRouter({ history: createWebHistory(), routes });
  `;
  assert.equal(parseRoutes(code, 'router.js').filter((r) => r.kind === 'route').length, 1);
  const v2 = `import Router from 'vue-router'; export default new Router({ routes: [{ path: '/a', title: '甲', component: () => import('@/views/user.vue') }] });`;
  assert.equal(parseRoutes(v2, 'router.js').filter((r) => r.kind === 'route').length, 1);
});

test('compat: 任意名称的导出路由数组（constantRoutes / asyncRoutes / businessRoutes）', () => {
  for (const name of ['routes', 'constantRoutes', 'asyncRoutes', 'businessRoutes']) {
    const code = `export const ${name} = [{ path: '/${name}', meta: { title: '${name}' }, component: () => import('@/views/home.vue') }];`;
    const routes = parseRoutes(code, 'router.js').filter((r) => r.kind === 'route');
    assert.equal(routes.length, 1, `${name} 应识别 1 条`);
    assert.equal(routes[0].title, name);
  }
});

test('compat: export { routeList } 与 export { routeList as default }', () => {
  const a = `const routeList = [{ path: '/a', meta: { title: '列表' }, component: () => import('@/views/home.vue') }]; export { routeList };`;
  const b = `const routeList = [{ path: '/a', meta: { title: '默认' }, component: () => import('@/views/home.vue') }]; export { routeList as default };`;
  assert.equal(parseRoutes(a, 'router.js').filter((r) => r.kind === 'route').length, 1);
  assert.equal(parseRoutes(b, 'router.js').filter((r) => r.kind === 'route').length, 1);
});

test('compat: SpreadElement 同文件展开', () => {
  const code = `
    const constantRoutes = [{ path: '/c', meta: { title: '常量' }, component: () => import('@/views/home.vue') }];
    const asyncRoutes = [{ path: '/a', meta: { title: '异步' }, component: () => import('@/views/user.vue') }];
    export default [...constantRoutes, ...asyncRoutes];
  `;
  const routes = parseRoutes(code, 'router.js').filter((r) => r.kind === 'route');
  assert.deepEqual(routes.map((r) => r.title).sort(), ['异步', '常量'].sort());
});

test('compat: 跨文件默认导入 / 命名导入 / 重命名导出 / 转发', () => {
  const { root, mk } = makeProject();
  mk('src/router/modules/user.js', `export default [{ path: '/user', meta: { title: '用户管理' }, component: () => import('@/views/user.vue') }];`);
  mk('src/router/modules/order.js', `export const orderRoutes = [{ path: '/order', meta: { title: '订单管理' }, component: () => import('@/views/order.vue') }];`);
  mk('src/router/modules/index.js', `export { orderRoutes } from './order';`);
  mk('src/router/modules/alias.js', `const r = [{ path: '/r', meta: { title: '角色管理' }, component: () => import('@/views/role.vue') }]; export { r as roleRoutes };`);
  const main = mk('src/router/router.js', `
    import userRoutes from './modules/user';
    import { orderRoutes as o } from './modules/index';
    import { roleRoutes } from './modules/alias';
    export default [...userRoutes, ...o, ...roleRoutes];
  `);
  const records = buildRecordsForFile(fs.readFileSync(main, 'utf8'), main, root, crossOpts());
  assert.deepEqual(records.map((r) => r.title).sort(), ['用户管理', '订单管理', '角色管理'].sort());
  assert.equal(records.every((r) => r.jumpType === 'component'), true);
});

test('compat: 跨文件 import 也支持非 spread 的 routes 变量', () => {
  const { root, mk } = makeProject();
  mk('src/router/modules/user.js', `export default [{ path: '/user', meta: { title: '用户管理' }, component: () => import('@/views/user.vue') }];`);
  const main = mk('src/router/router.js', `import userRoutes from './modules/user'; export default userRoutes;`);
  const records = buildRecordsForFile(fs.readFileSync(main, 'utf8'), main, root, crossOpts());
  assert.equal(records.length, 1);
  assert.equal(records[0].title, '用户管理');
});

test('compat: 多层 children（三级）', () => {
  const code = `export default [{ path: '/a', title: '一级', component: () => import('@/views/home.vue'), children: [
    { path: 'b', title: '二级', component: () => import('@/views/home.vue'), children: [
      { path: 'c', title: '三级', component: () => import('@/views/home.vue') },
    ] },
  ] }];`;
  const routes = parseRoutes(code, 'router.js').filter((r) => r.kind === 'route');
  assert.deepEqual(routes.map((r) => r.depth), [0, 1, 2]);
});

test('compat: 重复引用去重（同一路由模块被两处 import）', () => {
  const { root, mk } = makeProject();
  mk('src/router/modules/shared.js', `export default [{ path: '/s', meta: { title: '共享' }, component: () => import('@/views/home.vue') }];`);
  const main = mk('src/router/router.js', `
    import s1 from './modules/shared';
    import s2 from './modules/shared';
    export default [...s1, ...s2];
  `);
  const stats = mkStats();
  const records = buildRecordsForFile(fs.readFileSync(main, 'utf8'), main, root, { ...crossOpts(), stats });
  assert.equal(records.length, 1);
});

test('compat: 循环引用不死循环，解析不崩溃', () => {
  const { root, mk } = makeProject();
  mk('src/router/cycA.js', `import b from './cycB'; export default [{ path: '/a', meta: { title: '甲' }, component: () => import('@/views/home.vue') }, ...b];`);
  mk('src/router/cycB.js', `import a from './cycA'; export default [{ path: '/b', meta: { title: '乙' }, component: () => import('@/views/home.vue') }, ...a];`);
  const a = path.join(root, 'src/router/cycA.js');
  const stats = mkStats();
  const records = buildRecordsForFile(fs.readFileSync(a, 'utf8'), a, root, { ...crossOpts(), stats });
  assert.deepEqual(records.map((r) => r.title).sort(), ['乙', '甲'].sort());
  assert.ok(stats.diagnostics.some((d) => String(d.reason).includes('cyclic')));
});

test('compat: 导入不存在的文件不崩溃', () => {
  const { root, mk } = makeProject();
  const main = mk('src/router/router.js', `import gone from './modules/gone'; export default [...gone];`);
  const records = buildRecordsForFile(fs.readFileSync(main, 'utf8'), main, root, crossOpts());
  assert.equal(records.length, 0);
});

test('compat: 普通业务数组不会被误识别为路由', () => {
  const code = `
    export const users = [{ id: 1, name: 'Alice', role: 'admin' }, { id: 2, name: 'Bob', role: 'user' }];
    export const roles = [{ code: 'admin', label: '管理员' }];
    export default users;
  `;
  const routes = parseRoutes(code, 'router.js').filter((r) => r.kind === 'route');
  assert.equal(routes.length, 0);
});

test('compat: defineAsyncComponent 组件可解析', () => {
  const code = `
    import { defineAsyncComponent } from 'vue';
    export default [{ path: '/a', meta: { title: '异步组件' }, component: defineAsyncComponent(() => import('@/views/home.vue')) }];
  `;
  const { root, mk } = makeProject();
  const f = mk('src/router/router.js', code);
  const records = buildRecordsForFile(code, f, root);
  assert.equal(records.length, 1);
  assert.equal(records[0].jumpType, 'component');
});

test('compat: 静态标题常量 / 模板字符串 / 拼接', () => {
  const custom = makeProject();
  const code = `
    const TITLE = '用户管理';
    const PREFIX = '系统-';
    export default [
      { path: '/a', meta: { title: TITLE }, component: () => import('@/views/user.vue') },
      { path: '/b', meta: { title: \`角色管理\` }, component: () => import('@/views/role.vue') },
      { path: '/c', meta: { title: PREFIX + '订单' }, component: () => import('@/views/order.vue') },
    ];
  `;
  const f = custom.mk('src/router/r.js', code);
  const records = buildRecordsForFile(code, f, custom.root);
  assert.deepEqual(records.map((r) => r.title), ['用户管理', '角色管理', '系统-订单']);
});

test('compat: i18n key 不被当作中文标题', () => {
  const code = `export default [{ path: '/a', meta: { title: 'route.home' }, component: () => import('@/views/home.vue') }];`;
  const routes = parseRoutes(code, 'router.js').filter((r) => r.kind === 'route');
  assert.equal(routes[0].title, undefined);
  assert.ok(String(routes[0].titleIssue).includes('i18n'));
});

test('compat: 装饰器语法文件不再整文件解析失败', () => {
  const code = `@deco class X {}\nexport default [{ path: '/a', meta: { title: '甲' }, component: () => import('@/views/home.vue') }];`;
  const routes = parseRoutes(code, 'router.js').filter((r) => r.kind === 'route');
  assert.equal(routes.length, 1);
});

test('compat: 同名中文标题的不同路由同时保留', () => {
  const { root, mk } = makeProject();
  const code = `export default [
    { path: '/system/user', meta: { title: '用户管理' }, component: () => import('@/views/user.vue') },
    { path: '/admin/user', meta: { title: '用户管理' }, component: () => import('@/views/role.vue') },
  ];`;
  const f = mk('src/router/router.js', code);
  const stats = mkStats();
  const records = buildRecordsForFile(code, f, root, { stats });
  assert.equal(records.length, 2);
  assert.equal(stats.titleDuplicateEntries, 2);
});
