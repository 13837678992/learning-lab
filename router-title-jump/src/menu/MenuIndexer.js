'use strict';

const path = require('path');
const fs = require('fs');
const { normalizeMenuUrl } = require('./urlUtils');
const { mkStats } = require('../index/ScanStats');

/** @typedef {import('../types').RouteRecord} RouteRecord */

// 默认字段候选（用户配置显式优先）。
const DEFAULT_FIELDS = {
  title: ['name', 'title', 'menuName', 'label', 'text', 'meta.title'],
  url: ['url', 'path', 'menuUrl', 'routePath', 'href'],
  children: ['children', 'childList', 'menus', 'subMenus', 'items'],
  component: ['component', 'componentPath', 'viewPath'],
  id: ['id', 'menuId', 'code'],
};

const DEFAULT_COMPONENT_DIRS = ['src/views', 'src/pages'];
const DEFAULT_EXTENSIONS = ['.vue', '.jsx', '.tsx', '.js', '.ts'];

/**
 * 按点路径读取字段（支持 meta.title）。
 * @param {any} obj
 * @param {string} fieldPath
 * @returns {any}
 */
function readField(obj, fieldPath) {
  if (!obj || typeof obj !== 'object') return undefined;
  const parts = String(fieldPath).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[p];
    if (cur === undefined) return undefined;
  }
  return cur;
}

/**
 * 按候选字段顺序取第一个类型正确的值。
 * @param {any} obj
 * @param {string[]} candidates
 * @param {(v:any)=>boolean} isValid
 * @returns {{ value: any, field: string } | null}
 */
function pickField(obj, candidates, isValid) {
  for (const field of candidates || []) {
    const v = readField(obj, field);
    if (isValid(v)) return { value: v, field };
  }
  return null;
}

/**
 * 定位菜单数据数组。
 * @param {any} json
 * @param {string} [rootPath] 如 "data.menus"
 * @returns {{ list: any[], root: string, ambiguous?: boolean, candidates?: string[] }}
 */
function locateMenuArray(json, rootPath) {
  if (rootPath) {
    const node = readField(json, rootPath);
    const list = Array.isArray(node) ? node : (node && typeof node === 'object' ? [node] : null);
    if (list) return { list, root: rootPath };
    return { list: [], root: `${rootPath} (not found)` };
  }

  if (Array.isArray(json)) return { list: json, root: '' };
  if (json && typeof json === 'object') {
    if (isMenuLikeObject(json)) return { list: [json], root: '' };

    // 常见包装：data (数组/对象) / data.list / data.menus / result.list / rows / list / menus
    const directKeys = ['data', 'result', 'menus', 'list', 'rows', 'items'];
    for (const key of directKeys) {
      const v = json[key];
      if (Array.isArray(v) && v.length > 0 && isMenuLikeArray(v)) {
        return { list: v, root: key };
      }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const sub of ['list', 'menus', 'rows', 'items', 'records', 'children']) {
          const arr = v[sub];
          if (Array.isArray(arr) && arr.length > 0 && isMenuLikeArray(arr)) {
            return { list: arr, root: `${key}.${sub}` };
          }
        }
        if (isMenuLikeObject(v)) return { list: [v], root: key };
      }
    }

    // 最后尝试任意数组值，但若多于一个疑似菜单数组则标记歧义
    const candidates = [];
    for (const [k, v] of Object.entries(json)) {
      if (Array.isArray(v) && v.length > 0 && isMenuLikeArray(v)) candidates.push(k);
    }
    if (candidates.length === 1) return { list: json[candidates[0]], root: candidates[0] };
    if (candidates.length > 1) {
      return { list: [], root: '', ambiguous: true, candidates };
    }
  }
  return { list: [], root: '' };
}

/**
 * 对象是否含标题/URL 字段（不依赖用户配置的有限自动识别）。
 * @param {any} o
 */
function isMenuLikeObject(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
  const hasTitle = ['name', 'title', 'menuName', 'label', 'text'].some((k) => typeof o[k] === 'string' && o[k].trim());
  const hasUrl = ['url', 'path', 'menuUrl', 'routePath', 'href'].some((k) => typeof o[k] === 'string' && o[k].trim());
  const hasChildren = ['children', 'childList', 'menus', 'subMenus', 'items'].some((k) => Array.isArray(o[k]));
  return hasTitle && (hasUrl || hasChildren);
}

/** @param {any[]} arr */
/**
 * @param {any[]} arr
 * @returns {boolean}
 */
function isMenuLikeArray(arr) {
  return arr.some((el) => isMenuLikeObject(el));
}

/**
 * 计算 JSON 中某个菜单节点在文件中的行号（尽量定位到节点，而非第一行）。
 * @param {string} text
 * @param {string} title
 * @param {string} url
 * @returns {number} 1-based 行号；找不到返回 1
 */
function locateNodeLine(text, title, url) {
  if (!text) return 1;
  const lines = text.split(/\r?\n/);
  // 优先精确定位：同一行同时含 title 与 url（或二者相邻数行内），避免命中父级/重复名。
  if (title && url) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(title)) {
        for (let j = i; j < Math.min(i + 4, lines.length); j++) {
          if (lines[j].includes(url)) return i + 1;
        }
      }
    }
  }
  if (title) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(JSON.stringify(title))) return i + 1;
    }
  }
  if (url) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(url)) return i + 1;
    }
  }
  return 1;
}

/**
 * 解析菜单文件为扁平菜单节点。
 *
 * @param {string} filePath 绝对路径
 * @param {string} text JSON 文本
 * @param {any} [options]
 *   { root?, fields?, urlPrefixes? }
 * @returns {{ entries: any[], stats: any, root: string, ambiguous?: boolean, candidates?: string[], error?: string }}
 */
function parseMenuText(filePath, text, options = /** @type {any} */ ({})) {
  const fields = { ...DEFAULT_FIELDS, ...(options.fields || {}) };
  const stats = mkStats();
  stats.menuNodesTotal = 0;
  stats.menuDirectories = 0;
  stats.menuNoTitle = 0;
  stats.menuNoUrlOrComponent = 0;
  stats.menuNoTitleNodes = 0;

  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    return {
      entries: [],
      stats,
      root: '',
      error: `json-parse-error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const located = locateMenuArray(json, options.root || '');
  if (located.ambiguous) {
    return {
      entries: [],
      stats,
      root: '',
      ambiguous: true,
      candidates: located.candidates || [],
      error: `ambiguous-menu-array: ${(located.candidates || []).join(', ')}`,
    };
  }

  /** @type {any[]} */
  const entries = [];
  const lineCache = new Map();

  /**
   * @param {any} node
   * @param {string[]} trail 菜单层级（父级名称）
   */
  const visit = (node, trail) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const n of node) visit(n, trail);
      return;
    }

    stats.menuNodesTotal += 1;

    const titlePicked = pickField(node, fields.title, (v) => typeof v === 'string' && v.trim() !== '');
    const urlPicked = pickField(node, fields.url, (v) => typeof v === 'string' && v.trim() !== '');
    const compPicked = pickField(node, fields.component, (v) => typeof v === 'string' && v.trim() !== '');
    const idPicked = pickField(node, fields.id, (v) => (typeof v === 'string' && v !== '') || typeof v === 'number');
    const childrenPicked = pickField(node, fields.children, (v) => Array.isArray(v));

    const title = titlePicked ? String(titlePicked.value).trim() : '';
    const urlRaw = urlPicked ? String(urlPicked.value).trim() : '';
    const componentRaw = compPicked ? String(compPicked.value).trim() : '';
    const menuId = idPicked ? String(idPicked.value) : '';
    const children = childrenPicked ? childrenPicked.value : [];

    if (!title) stats.menuNoTitle += 1;

    const hasPage = Boolean(urlRaw || componentRaw);

    if (!hasPage) {
      stats.menuDirectories += 1;
      stats.menuNoUrlOrComponent += 1;
    } else if (!title) {
      stats.menuNoUrlOrComponent += 0;
    }

    if (hasPage) {
      const norm = urlRaw ? normalizeMenuUrl(urlRaw, options.urlPrefixes || []) : {
        raw: '', path: '', normalized: '', query: '', hash: '', isExternal: false, externalKind: null,
      };
      let line = lineCache.get(title + urlRaw);
      if (!line) {
        line = locateNodeLine(text, title, urlRaw || componentRaw);
        lineCache.set(title + urlRaw, line);
      }
      entries.push({
        title,
        trail: trail.filter(Boolean),
        urlRaw,
        url: norm,
        componentRaw,
        menuId,
        children,
        file: filePath,
        line,
      });
    }

    if (children && children.length) {
      const nextTrail = title ? [...trail, title] : trail;
      for (const child of children) visit(child, nextTrail);
    }
  };

  visit(located.list, []);
  return { entries, stats, root: located.root, ambiguous: false };
}

/**
 * URL -> 约定式候选文件列表（只返回真实存在的文件）。
 * @param {string} normalizedUrl 规范化的 URL 路径（如 /system/user）
 * @param {string} projectRoot
 * @param {{ dirs?: string[], extensions?: string[] }} [options]
 * @returns {string[]} 命中的真实文件绝对路径（可能多个 → 冲突）
 */
function findConventionCandidates(normalizedUrl, projectRoot, options = /** @type {any} */ ({})) {
  if (!normalizedUrl || normalizedUrl === '/') return [];
  const dirs = options.dirs && options.dirs.length ? options.dirs : DEFAULT_COMPONENT_DIRS;
  const exts = options.extensions && options.extensions.length ? options.extensions : DEFAULT_EXTENSIONS;
  const rel = normalizedUrl.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!rel) return [];

  /** @type {string[]} */
  const hits = [];
  for (const dir of dirs) {
    const base = path.join(projectRoot, dir, rel);
    for (const ext of exts) {
      const f = base + ext;
      if (isFile(f)) hits.push(f);
    }
    // index
    for (const ext of exts) {
      const f = path.join(base, `index${ext}`);
      if (isFile(f)) hits.push(f);
    }
    // 目录名与 URL 末尾同名（/system/user -> user/user.vue? 不做猜测）
  }
  return [...new Set(hits)];
}

/**
 * @param {string} p
 * @returns {boolean}
 */
function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

module.exports = {
  parseMenuText,
  locateMenuArray,
  findConventionCandidates,
  locateNodeLine,
  normalizeMenuUrl,
  DEFAULT_FIELDS,
  DEFAULT_COMPONENT_DIRS,
  DEFAULT_EXTENSIONS,
};
