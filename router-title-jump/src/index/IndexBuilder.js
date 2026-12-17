'use strict';

const { parseRoutes } = require('../parser/RouterParser');
const { getAliasRules } = require('../resolver/AliasResolver');
const { resolveComponentFile, resolveCandidatePath } = require('../resolver/FileResolver');
const { findProjectRoot } = require('../resolver/ProjectRootResolver');
const { buildRecord } = require('./RecordBuilder');
const { mkStats, addFailure } = require('./ScanStats'); // addFailure used? check
const fs = require('fs');

/** @typedef {import('../types').RouteRecord} RouteRecord */

/**
 * 判断字符串是否为「有意义的标题」：非空、非纯空白、非纯符号。
 * @param {string} title
 * @returns {boolean}
 */
function isValidTitle(title) {
  if (!title || !String(title).trim()) return false;
  // 全空白或仅标点不算有效标题
  return /[\p{L}\p{N}]/u.test(title);
}

/**
 * 编排「解析 → 别名/文件解析 → 组装记录」的纯管线。
 *
 * 降级策略：
 * - 组件路径解析成功：正常跳转组件（jumpType: 'component'）。
 * - 组件解析失败 / 无 component，但有有效标题：保留记录，跳转到路由定义文件
 *   （jumpType: 'router'），absoluteFile = 定义该路由的源文件（sourceFile）。
 * - 标题无效且组件也解析不到：过滤，并在 stats.diagnostics 记录原因。
 *
 * @param {string} code 路由文件源码
 * @param {string} routerFile 路由文件绝对路径（扫描入口文件）
 * @param {string} [projectRoot]
 * @param {any} [options]
 *   { stats?, aliasRules?, resolveImport?, readFile?, titleFields?, titleFallback?, maxDepth?, mode? }
 * @returns {RouteRecord[]}
 */
function buildRecordsForFile(code, routerFile, projectRoot, options = /** @type {any} */ ({})) {
  const root = projectRoot || findProjectRoot(routerFile, { workspaceRoots: options.workspaceRoots });
  const aliasRules = options.aliasRules || getAliasRules(root, { explicit: options.explicitAliases });
  const stats = options.stats || mkStats();

  const raw = parseRoutes(code, routerFile, {
    resolveImport: options.resolveImport,
    readFile: options.readFile,
    stats,
    diagnostics: stats.diagnostics,
    titleFields: options.titleFields,
    titleFallback: options.titleFallback,
    maxDepth: options.maxDepth,
  });

  /** @type {Map<string, RouteRecord>} */
  const byId = new Map();

  for (const route of raw) {
    if (route.kind !== 'route') {
      // glob 记录：保留识别但不入库（与原行为一致）。
      continue;
    }
    stats.rawRoutes += 1;

    const definitionFile = route.sourceFile || routerFile;
    const title = route.title || '';
    const titleValid = isValidTitle(title);
    if (titleValid) stats.routesWithTitle += 1;
    else {
      stats.routesWithoutTitle += 1;
      const reason = route.titleIssue || 'empty-title';
      addFailure(stats, `title:${reason}`);
      if (options.debugDiagnostics) {
        stats.diagnostics.push({
          file: definitionFile,
          line: route.line,
          title,
          component: route.componentRequest,
          stage: 'title',
          reason,
        });
      }
    }

    // 组件解析
    let componentFile = null;
    if (route.componentRequest) {
      componentFile = resolveComponentFile(route.componentRequest, routerFile, {
        projectRoot: root,
        aliasRules,
      }) || null;
    }

    if (componentFile) {
      stats.componentResolved += 1;
    } else {
      stats.componentFailed += 1;
      const reason = route.componentIssue
        || (route.componentRequest ? 'component-not-found' : 'missing-component');
      addFailure(stats, `component:${reason}`);
      stats.diagnostics.push({
        file: definitionFile,
        line: route.line,
        title,
        component: route.componentRequest || '',
        candidate: route.componentRequest
          ? resolveCandidatePath(route.componentRequest, routerFile, { projectRoot: root, aliasRules })
          : null,
        stage: 'component',
        reason,
      });
    }

    const base = {
      title,
      routePath: route.routePath || '',
      component: route.componentRequest || '',
      routerFile,
      projectRoot: root,
      sourceFile: definitionFile,
      line: route.line || 0,
      source: 'static',
    };

    // 既无有效标题又无组件：过滤
    if (!titleValid && !componentFile) {
      stats.filteredEntries += 1;
      addFailure(stats, 'filter:no-title-and-no-component');
      stats.diagnostics.push({
        file: definitionFile,
        line: route.line,
        title,
        component: route.componentRequest || '',
        stage: 'filter',
        reason: 'no-title-and-no-component',
      });
      continue;
    }

    let record;
    if (componentFile) {
      record = buildRecord({ ...base, absoluteFile: componentFile, jumpType: 'component' });
      stats.normalEntries += 1;
    } else {
      // 降级：跳转到路由定义文件
      record = buildRecord({ ...base, absoluteFile: definitionFile, jumpType: 'router' });
      stats.fallbackEntries += 1;
    }

    if (byId.has(record.id)) {
      stats.duplicateEntries += 1;
      stats.exactDuplicateEntries += 1;
      addFailure(stats, 'dedup:duplicate-route');
      continue;
    }
    byId.set(record.id, record);
  }

  // 同标题不同路由：保留，仅计数
  const titleCounts = new Map();
  for (const rec of byId.values()) {
    if (!rec.title) continue;
    titleCounts.set(rec.title, (titleCounts.get(rec.title) || 0) + 1);
  }
  stats.titleDuplicateEntries = [...titleCounts.values()].filter((c) => c > 1).reduce((a, c) => a + c, 0);

  return [...byId.values()];
}

/**
 * 在一个扫描批次内共享跨文件解析与统计，按文件顺序构建记录。
 * @param {Array<{ routerFile: string, code: string }>} files
 * @param {any} [options]
 *   { workspaceRoots?, explicitAliases?, titleFields?, titleFallback?, stats?, mode? }
 * @returns {any}
 */
function buildRecordsForFiles(files, options = /** @type {any} */ ({}) ) {
  const stats = options.stats || mkStats();
  stats.filesDiscovered = files.length;
  const cache = new Map();
  const readFile = options.readFile || ((/** @type {string} */ f) => fs.readFileSync(f, 'utf8'));
  const resolveImport = options.resolveImport;
  /** @type {RouteRecord[]} */
  const all = [];
  const seenIds = new Set();

  for (const { routerFile, code } of files) {
    const root = findProjectRoot(routerFile, { workspaceRoots: options.workspaceRoots });
    const aliasRules = getAliasRules(root, { explicit: options.explicitAliases });
    const records = buildRecordsForFile(code, routerFile, root, {
      stats,
      aliasRules,
      resolveImport,
      readFile,
      titleFields: options.titleFields,
      titleFallback: options.titleFallback,
      debugDiagnostics: options.debugDiagnostics,
      explicitAliases: options.explicitAliases,
      mode: options.mode,
    });
    for (const record of records) {
      if (seenIds.has(record.id)) {
        stats.duplicateEntries += 1;
        stats.exactDuplicateEntries += 1;
        addFailure(stats, 'dedup:duplicate-route');
        continue;
      }
      seenIds.add(record.id);
      all.push(record);
    }
    // 同标题不同路由：保留，仅计数
    const titleCounts = new Map();
    for (const rec of all) {
      if (!rec.title) continue;
      titleCounts.set(rec.title, (titleCounts.get(rec.title) || 0) + 1);
    }
    stats.titleDuplicateEntries = [...titleCounts.values()].filter((c) => c > 1).reduce((a, c) => a + c, 0);
  }
  stats.totalEntries = all.length;
  return { records: all, stats, cache };
}

module.exports = { buildRecordsForFile, buildRecordsForFiles, isValidTitle };
