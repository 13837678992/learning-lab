'use strict';

const path = require('path');
const fs = require('fs');
const { loadTsconfigAliases } = require('./loaders/tsconfigLoader');
const { loadJsConfigAliases } = require('./loaders/jsConfigLoader');
const logger = require('../utils/logger');

/** @typedef {import('../types').AliasRule} AliasRule */

// 构建配置在前（运行时权威），ts/js 配置在后；同名前缀保留先出现者。
const JS_CONFIG_FILES = [
  'vite.config.js',
  'vite.config.ts',
  'vite.config.mjs',
  'vite.config.mts',
  'vite.config.cjs',
  'config/vite.config.js',
  'config/vite.config.ts',
  'config/vite.config.mjs',
  'config/vite.config.mts',
  'config/vite.config.cjs',
  'webpack.config.js',
  'webpack.config.ts',
  'webpack.common.js',
  'build/webpack.base.conf.js',
  'build/webpack.config.js',
  'config/webpack.common.js',
  'config/webpack.base.conf.js',
  'config/webpack.config.js',
  'vue.config.js',
];
const TS_CONFIG_FILES = ['tsconfig.json', 'jsconfig.json'];

/** @type {Map<string, AliasRule[]>} */
const cache = new Map();

/**
 * 汇总一个项目根下所有别名来源，产出「按前缀长度降序」的统一规则表（带缓存）。
 *
 * 优先级：用户显式配置（options.explicitAliases）> 构建配置 > ts/js 配置 > fallback @/~。
 *
 * @param {string} projectRoot
 * @param {{ explicit?: Record<string, string> }} [options]
 * @returns {AliasRule[]}
 */
function getAliasRules(projectRoot, options = {}) {
  const explicitKey = options.explicit ? JSON.stringify(options.explicit) : '';
  const cacheKey = `${projectRoot}##${explicitKey}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  /** @type {AliasRule[]} */
  const collected = [];

  // 用户显式配置最优先。
  if (options.explicit && typeof options.explicit === 'object') {
    for (const [prefixRaw, target] of Object.entries(options.explicit)) {
      if (typeof target !== 'string') continue;
      const prefix = String(prefixRaw).replace(/[\\/]\*$/, '').replace(/[\\/]$/, '');
      if (!prefix) continue;
      collected.push({
        prefix,
        targetDir: path.resolve(projectRoot, target),
        source: 'user-config',
      });
    }
  }

  for (const rel of JS_CONFIG_FILES) {
    const file = path.join(projectRoot, rel);
    if (fs.existsSync(file)) collected.push(...loadJsConfigAliases(file));
  }
  for (const rel of TS_CONFIG_FILES) {
    const file = path.join(projectRoot, rel);
    if (fs.existsSync(file)) collected.push(...loadTsconfigAliases(file));
  }

  // 兜底：@ / ~ -> src（仅当配置里没定义且 src 存在）。
  const srcDir = path.join(projectRoot, 'src');
  if (fs.existsSync(srcDir)) {
    for (const alias of ['@', '~']) {
      if (!collected.some((r) => r.prefix === alias)) {
        collected.push({ prefix: alias, targetDir: srcDir, source: 'fallback' });
      }
    }
  }

  // 同前缀去重（保留先出现者），再按前缀长度降序，保证长前缀先匹配。
  const seen = new Set();
  /** @type {AliasRule[]} */
  const rules = [];
  for (const rule of collected) {
    if (seen.has(rule.prefix)) continue;
    seen.add(rule.prefix);
    rules.push(rule);
  }
  rules.sort((a, b) => b.prefix.length - a.prefix.length);

  logger.debug(`别名规则(${projectRoot}): ${rules.map((r) => `${r.prefix}->${path.relative(projectRoot, r.targetDir) || '.'}(${r.source === 'fallback' ? 'fallback' : r.source === 'user-config' ? 'config' : path.basename(r.source)})`).join(', ')}`);
  cache.set(cacheKey, rules);
  return rules;
}

/**
 * 清理缓存（配置文件变更时由 watcher 调用）。
 * @param {string} [projectRoot] 不传则清全部
 */
function clearCache(projectRoot) {
  if (projectRoot) {
    for (const key of [...cache.keys()]) {
      if (key === projectRoot || key.startsWith(`${projectRoot}#`)) cache.delete(key);
    }
  } else {
    cache.clear();
  }
}

module.exports = { getAliasRules, clearCache, JS_CONFIG_FILES, TS_CONFIG_FILES };
