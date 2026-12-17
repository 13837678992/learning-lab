'use strict';

const path = require('path');
const fs = require('fs');
const { parseMenuText, findConventionCandidates } = require('./MenuIndexer');
const { getAliasRules } = require('../resolver/AliasResolver');
const { resolveComponentFile } = require('../resolver/FileResolver');
const { buildRecord } = require('../index/RecordBuilder');
const { mkStats, addFailure } = require('../index/ScanStats');

/** @typedef {import('../types').RouteRecord} RouteRecord */

/**
 * 解析菜单节点的组件文件（多级策略）。
 *
 * 优先级：
 *  1. 菜单显式组件路径（component/componentPath/viewPath）
 *  2. 用户精准映射（urlMap：规范化 URL 或原始 URL -> 组件路径）
 *  3. 配置化 URL 转换（viewsDir + normalized URL + 扩展名）
 *  4. 静态路由关联（由调用方传入 staticByUrl）
 *  5. 约定式路径查找（views/pages 下候选，多个冲突不选）
 *
 * 任一策略命中多个不同文件 → 冲突（conflict），不随意选择。
 *
 * @param {any} entry
 * @param {string} projectRoot
 * @param {any} opts { aliasRules, staticByUrl, urlMap, viewsDir, convention, componentDirs, extensions, urlPrefixes }
 * @returns {{ file: string | null, via: string, conflict?: string[], candidate?: string | null }}
 */
function resolveMenuComponent(entry, projectRoot, opts) {
  const aliasRules = opts.aliasRules || getAliasRules(projectRoot);
  const routerAnchor = path.join(projectRoot, 'router-title-jump.anchor.js');
  const requestToFile = (/** @type {string} */ request) =>
    resolveComponentFile(request, routerAnchor, { projectRoot, aliasRules }) || null;

  // 1. 菜单显式组件路径
  if (entry.componentRaw) {
    const f = requestToFile(entry.componentRaw);
    if (f) return { file: f, via: 'explicit' };
  }

  // 2. 精准映射
  const urlMap = opts.urlMap || {};
  const mapKeys = [entry.url && entry.url.raw, entry.url && entry.url.normalized, entry.url && entry.url.path]
    .filter(Boolean);
  for (const key of mapKeys) {
    if (Object.prototype.hasOwnProperty.call(urlMap, key)) {
      const target = urlMap[key];
      const f = requestToFile(target) || (isFile(path.resolve(projectRoot, target)) ? path.resolve(projectRoot, target) : null);
      if (f) return { file: f, via: 'map' };
    }
  }

  // 3. 配置化 URL 转换（viewsDir + normalized + 扩展名/index）
  const normalized = entry.url && entry.url.normalized;
  if (normalized) {
    const viewsDir = opts.viewsDir || 'src/views';
    const rel = normalized.replace(/^\/+/, '');
    if (rel) {
      const base = path.join(projectRoot, viewsDir, rel);
      const exts = opts.extensions && opts.extensions.length ? opts.extensions : ['.vue', '.jsx', '.tsx', '.js', '.ts'];
      const hits = [];
      for (const ext of exts) {
        if (isFile(base + ext)) hits.push(base + ext);
      }
      for (const ext of exts) {
        const idx = path.join(base, `index${ext}`);
        if (isFile(idx)) hits.push(idx);
      }
      if (hits.length === 1) return { file: hits[0], via: 'transform' };
      if (hits.length > 1) return { file: null, via: 'transform', conflict: hits };
    }
  }

  // 4. 静态路由关联
  if (opts.staticByUrl && normalized) {
    const hits = opts.staticByUrl.get(normalized);
    if (hits && hits.size === 1) {
      const only = [...hits][0];
      return { file: only, via: 'static' };
    }
    if (hits && hits.size > 1) {
      return { file: null, via: 'static', conflict: [...hits] };
    }
  }

  // 5. 约定式路径查找
  if (opts.convention !== false && normalized) {
    const candidates = findConventionCandidates(normalized, projectRoot, {
      dirs: opts.componentDirs,
      extensions: opts.extensions,
    });
    if (candidates.length === 1) return { file: candidates[0], via: 'convention' };
    if (candidates.length > 1) return { file: null, via: 'convention', conflict: candidates };
  }

  return { file: null, via: 'none', candidate: entry.componentRaw || null };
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

/**
 * 加载外部菜单文件并构建 RouteRecord。
 *
 * @param {string} filePath 菜单 JSON 绝对路径
 * @param {string} projectRoot
 * @param {any} [options]
 *   { root?, fields?, urlPrefixes?, urlMap?, viewsDir?, convention?, componentDirs?, extensions?,
 *     aliasRules?, staticRecords?, stats? }
 * @returns {{ records: RouteRecord[], stats: any, root?: string, error?: string, ambiguous?: boolean, candidates?: string[], stale?: boolean }}
 */
function buildMenuRecords(filePath, projectRoot, options = /** @type {any} */ ({})) {
  const stats = options.stats || mkStats();
  stats.menuFile = filePath;
  stats.menuRoot = options.root || '';
  stats.menuFields = options.fields || null;
  stats.menuUrlPrefixes = options.urlPrefixes || [];
  stats.menuLoaded = false;

  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    stats.menuError = `read-failed: ${err instanceof Error ? err.message : String(err)}`;
    return { records: [], stats, error: stats.menuError };
  }

  const parsed = parseMenuText(filePath, text, {
    root: options.root,
    fields: options.fields,
    urlPrefixes: options.urlPrefixes,
  });
  stats.menuNodesTotal = parsed.stats.menuNodesTotal;
  stats.menuDirectories = parsed.stats.menuDirectories;
  stats.menuNoTitle = parsed.stats.menuNoTitle;
  stats.menuNoUrlOrComponent = parsed.stats.menuNoUrlOrComponent;
  stats.menuEntriesTotal = parsed.entries.length;

  if (parsed.error) {
    stats.menuError = parsed.error;
    return { records: [], stats, root: parsed.root, error: parsed.error, ambiguous: parsed.ambiguous, candidates: parsed.candidates };
  }
  stats.menuLoaded = true;
  stats.menuRoot = parsed.root;

  const aliasRules = options.aliasRules || getAliasRules(projectRoot);

  // 静态路由按规范化 path 建索引（用于优先级 4）。
  const staticByUrl = new Map();
  for (const rec of options.staticRecords || []) {
    if (!rec.routePath) continue;
    const key = normalizeStaticPath(rec.routePath);
    if (!key) continue;
    let set = staticByUrl.get(key);
    if (!set) {
      set = new Set();
      staticByUrl.set(key, set);
    }
    if (rec.jumpType === 'component') set.add(rec.absoluteFile);
  }

  const records = [];
  const seen = new Map();
  const componentStatus = [];

  for (const entry of parsed.entries) {
    if (!entry.title) {
      addFailure(stats, 'menu:no-title');
      stats.diagnostics.push({ file: filePath, line: entry.line, title: '', component: entry.componentRaw, stage: 'menu-title', reason: 'no-title' });
      continue;
    }
    stats.routesWithTitle += 1;

    let resolved;
    if (entry.url && entry.url.isExternal) {
      resolved = { file: null, via: 'external' };
    } else {
      resolved = resolveMenuComponent(entry, projectRoot, {
        aliasRules,
        staticByUrl,
        urlMap: options.urlMap,
        viewsDir: options.viewsDir,
        convention: options.convention,
        componentDirs: options.componentDirs,
        extensions: options.extensions,
      });
    }

    if (resolved.conflict && resolved.conflict.length > 1) {
      stats.menuConflicts = (stats.menuConflicts || 0) + 1;
      addFailure(stats, 'component:conflict');
      stats.diagnostics.push({
        file: filePath,
        line: entry.line,
        title: entry.title,
        component: entry.componentRaw,
        candidates: resolved.conflict,
        stage: 'component',
        reason: `conflict:${resolved.via}`,
      });
      resolved = { ...resolved, file: null };
    }

    const allowFallback = options.fallback !== false;
    if (!resolved.file && !allowFallback && !(entry.url && entry.url.isExternal)) {
      stats.filteredEntries += 1;
      addFailure(stats, 'menu:component-not-located-filtered');
      stats.diagnostics.push({
        file: filePath,
        line: entry.line,
        title: entry.title,
        component: entry.componentRaw,
        stage: 'menu-component',
        reason: 'component-not-located-filtered(menuFallback=false)',
      });
      continue;
    }
    const jumpType = resolved.file ? 'component' : 'router';
    const absoluteFile = resolved.file || filePath;
    const trail = [...entry.trail, entry.title].filter(Boolean);
    const menuTrail = entry.trail.join(' / ');

    const record = buildRecord({
      title: entry.title,
      routePath: entry.url ? entry.url.normalized : '',
      component: entry.componentRaw,
      absoluteFile,
      routerFile: filePath,
      projectRoot,
      sourceFile: filePath,
      line: entry.line,
      jumpType,
      source: 'menu',
      menuTrail,
      menuUrl: entry.url ? entry.url.raw : '',
      menuId: entry.menuId || undefined,
    });
    // 额外字段：完整层级、组件状态、原始 URL。
    record.menuTrail = trail.join(' > ');
    record.menuUrlRaw = entry.url ? entry.url.raw : '';
    record.menuUrlNormalized = entry.url ? entry.url.normalized : '';
    record.componentStatus = resolved.file
      ? 'resolved'
      : resolved.via === 'external'
        ? 'external'
        : resolved.conflict
          ? 'conflict'
          : 'missing';
    record.componentResolveVia = resolved.via;
    if (entry.url && entry.url.externalKind) record.externalKind = entry.url.externalKind;

    if (resolved.file) stats.componentResolved += 1;
    else {
      stats.componentFailed += 1;
      addFailure(stats, `menu-component:${resolved.via}${resolved.conflict ? ':conflict' : ''}`);
      if (resolved.conflict) {
        // reason 统一为 component:conflict
      } else {
        stats.diagnostics.push({
          file: filePath,
          line: entry.line,
          title: entry.title,
          component: entry.componentRaw,
          candidate: resolved.candidate || null,
          stage: 'menu-component',
          reason: resolved.via === 'external' ? 'external-url' : 'component-not-located',
        });
      }
    }

    // 去重：同项目同文件同 URL 同组件
    const key = `${filePath}::${entry.url ? entry.url.normalized : ''}::${entry.componentRaw}`;
    if (seen.has(key)) {
      stats.duplicateEntries += 1;
      stats.exactDuplicateEntries += 1;
      addFailure(stats, 'dedup:duplicate-menu');
      // 保留不同标题：合并为 altTitles
      const prev = seen.get(key);
      if (prev.title !== record.title) {
        prev.altTitles = [...(prev.altTitles || []), record.title];
        prev.keywords = [...new Set([...prev.keywords, record.title.toLowerCase()])];
      }
      continue;
    }
    seen.set(key, record);
    records.push(record);
    componentStatus.push({ title: entry.title, status: record.componentStatus });
  }

  stats.menuEntries = records.length;
  stats.menuComponentResolved = records.filter((r) => r.componentStatus === 'resolved').length;
  stats.menuComponentFailed = records.length - stats.menuComponentResolved;

  return { records, stats, root: parsed.root };
}

/**
 * 规范化静态路由 path：保证以 / 开头、去尾斜杠。
 * @param {string} p
 */
function normalizeStaticPath(p) {
  let v = String(p || '').trim();
  if (!v) return '';
  if (!v.startsWith('/')) v = `/${v}`;
  v = v.replace(/\/+$/, '') || '/';
  return v;
}

module.exports = { buildMenuRecords, resolveMenuComponent, normalizeStaticPath };
