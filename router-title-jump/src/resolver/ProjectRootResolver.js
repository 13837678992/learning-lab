'use strict';

const path = require('path');
const fs = require('fs');

/**
 * 项目根解析：从某文件向上找最近的「项目标识」，带缓存。
 *
 * 标识优先级（同一目录内）：
 *   1. package.json
 *   2. vue.config.js / vite.config.* / webpack.config.* / webpack.common.js / tsconfig.json / jsconfig.json
 *   3. config/ 子目录下的 vite.config.* / webpack.*.js（返回 config 的父目录）
 * 向上逐级查找，返回最近命中目录；都没有时退回 workspaceFolder（若有），
 * 最后退回起始目录。
 */

const ROOT_MARKERS = [
  'package.json',
  'vue.config.js',
  'vite.config.js',
  'vite.config.ts',
  'vite.config.mjs',
  'vite.config.mts',
  'vite.config.cjs',
  'webpack.config.js',
  'webpack.config.ts',
  'webpack.common.js',
  'tsconfig.json',
  'jsconfig.json',
];

const CONFIG_DIR_MARKERS = [
  'config/vite.config.js',
  'config/vite.config.ts',
  'config/vite.config.mjs',
  'config/vite.config.mts',
  'config/vite.config.cjs',
  'config/webpack.common.js',
  'config/webpack.base.conf.js',
  'config/webpack.config.js',
  'build/webpack.base.conf.js',
];

/** @type {Map<string, string>} */
const cache = new Map();

/**
 * @param {string} dir
 * @returns {boolean}
 */
function hasMarker(dir) {
  for (const marker of ROOT_MARKERS) {
    try {
      if (fs.existsSync(path.join(dir, marker))) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

/**
 * @param {string} dir
 * @returns {boolean}
 */
function hasConfigDirMarker(dir) {
  for (const marker of CONFIG_DIR_MARKERS) {
    try {
      if (fs.existsSync(path.join(dir, marker))) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

/**
 * 判断某文件路径是否在给定目录内（跨平台，按路径边界）。
 * @param {string} filePath
 * @param {string} dir
 * @returns {boolean}
 */
function isInside(filePath, dir) {
  const rel = path.relative(dir, filePath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * 从候选 workspace root 里挑选包含该文件的最深目录。
 * @param {string} startPath
 * @param {string[]} [workspaceRoots]
 * @returns {string | null}
 */
function deepestWorkspaceRoot(startPath, workspaceRoots) {
  if (!Array.isArray(workspaceRoots) || workspaceRoots.length === 0) return null;
  let best = null;
  for (const root of workspaceRoots) {
    if (!root) continue;
    const normalized = path.resolve(root);
    if (isInside(startPath, normalized) || path.resolve(startPath) === normalized) {
      if (!best || normalized.length > best.length) best = normalized;
    }
  }
  return best;
}

/**
 * @param {string} startPath 起始文件绝对路径
 * @param {{ workspaceRoots?: string[] }} [options]
 * @returns {string} 项目根目录
 */
function findProjectRoot(startPath, options = {}) {
  const absStart = path.resolve(startPath);
  const workspacesKey = (options.workspaceRoots || []).map((r) => path.resolve(r)).join('|');
  const cacheKey = `${path.dirname(absStart)}##${workspacesKey}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const startDir = path.dirname(absStart);
  const fsRoot = path.parse(startDir).root;
  let dir = startDir;
  while (true) {
    if (hasMarker(dir) || hasConfigDirMarker(dir)) {
      cache.set(cacheKey, dir);
      return dir;
    }
    if (dir === fsRoot) break;
    dir = path.dirname(dir);
  }

  const ws = deepestWorkspaceRoot(absStart, options.workspaceRoots);
  const result = ws || startDir;
  cache.set(cacheKey, result);
  return result;
}

function clearCache() {
  cache.clear();
}

module.exports = { findProjectRoot, clearCache, ROOT_MARKERS };
