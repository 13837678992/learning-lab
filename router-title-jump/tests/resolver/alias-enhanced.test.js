'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { getAliasRules, clearCache } = require('../../src/resolver/AliasResolver');

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtj-alias-'));
  const w = (rel, c = '') => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c);
    return f;
  };
  w('package.json', '{}');
  for (const [rel, c] of Object.entries(files)) w(rel, c);
  return root;
}

function rule(root, prefix) {
  return getAliasRules(root).find((r) => r.prefix === prefix);
}

beforeEach(() => clearCache());

test('alias: vite.config.mts / vite.config.cjs / config/vite.config.ts', () => {
  const r1 = project({ 'vite.config.mts': `import path from 'path'; export default { resolve: { alias: { '@views': path.resolve(__dirname, 'src/views') } } };` });
  assert.equal(rule(r1, '@views').targetDir, path.join(r1, 'src/views'));

  const r2 = project({ 'vite.config.cjs': `const path = require('path'); module.exports = { resolve: { alias: { '@c': path.join(__dirname, 'src/c') } } };` });
  assert.equal(rule(r2, '@c').targetDir, path.join(r2, 'src/c'));

  const r3 = project({ 'config/vite.config.ts': `import path from 'path'; export default { resolve: { alias: { '@cfg': path.resolve(__dirname, '../src/views') } } };` });
  assert.equal(rule(r3, '@cfg').targetDir, path.join(r3, 'src/views'));
});

test('alias: webpack.config.ts 与 config/webpack.*.js', () => {
  const r1 = project({ 'webpack.config.ts': `import path from 'path'; export default { resolve: { alias: { '@w': path.resolve(__dirname, 'src/w') } } };` });
  assert.equal(rule(r1, '@w').targetDir, path.join(r1, 'src/w'));
  const r2 = project({ 'config/webpack.base.conf.js': `const path = require('path'); module.exports = { resolve: { alias: { '@wb': path.resolve(__dirname, '../src/wb') } } };` });
  assert.equal(rule(r2, '@wb').targetDir, path.join(r2, 'src/wb'));
});

test('alias: vue.config.js configureWebpack 与 chainWebpack alias.set 静态提取', () => {
  const r1 = project({ 'vue.config.js': `const path = require('path'); module.exports = { configureWebpack: { resolve: { alias: { '@v': path.resolve(__dirname, 'src/v') } } } };` });
  assert.equal(rule(r1, '@v').targetDir, path.join(r1, 'src/v'));
  const r2 = project({ 'vue.config.js': `const path = require('path'); module.exports = { chainWebpack(config) { config.resolve.alias.set('@chain', path.resolve(__dirname, 'src/chain')); } };` });
  assert.equal(rule(r2, '@chain').targetDir, path.join(r2, 'src/chain'));
});

test('alias: 顶层常量引用与字符串拼接可静态求值', () => {
  const r = project({ 'vite.config.js': `import path from 'path'; const srcDir = path.resolve(__dirname, 'src'); const VIEWS = srcDir + '/views'; export default { resolve: { alias: { '@': srcDir, '@views': VIEWS } } };` });
  assert.equal(rule(r, '@').targetDir, path.join(r, 'src'));
  assert.equal(rule(r, '@views').targetDir, path.join(r, 'src/views'));
});

test('alias: 用户显式配置优先级最高（覆盖配置文件）', () => {
  const r = project({ 'vite.config.js': `import path from 'path'; export default { resolve: { alias: { '@views': path.resolve(__dirname, 'src/real-views') } } };` });
  const rules = getAliasRules(r, { explicit: { '@views': 'src/explicit-views' } });
  const hit = rules.find((x) => x.prefix === '@views');
  assert.equal(hit.targetDir, path.join(r, 'src/explicit-views'));
  assert.equal(hit.source, 'user-config');
});
