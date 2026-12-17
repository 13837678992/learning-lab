'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { buildRecordsForFile } = require('../index/IndexBuilder');
const { buildMenuRecords } = require('../menu/MenuBuilder');
const { mergeRecords } = require('../index/IndexMerger');
const { findProjectRoot } = require('../resolver/ProjectRootResolver');
const { getAliasRules } = require('../resolver/AliasResolver');
const { mkStats } = require('../index/ScanStats');
const logger = require('../utils/logger');

/** @typedef {InstanceType<typeof import('../index/RouterIndex').RouterIndex>} RouterIndex */
/** @typedef {InstanceType<typeof import('../cache/CacheManager').CacheManager>} CacheManager */
/** @typedef {InstanceType<typeof import('../config/ConfigService').ConfigService>} ConfigService */

/**
 * 工作区扫描器：发现路由文件与外部菜单文件、读取内容、驱动 IndexBuilder 填充索引。
 *
 * - 懒扫描（命令触发时）；扫描代次（scanGeneration）防止旧异步结果覆盖新索引。
 * - 单文件 mtime 缓存：未变则复用记录。
 * - 支持 indexMode：static / menu / hybrid。
 */
class WorkspaceScanner {
  /**
   * @param {RouterIndex} index
   * @param {CacheManager} cache
   * @param {ConfigService} config
   */
  constructor(index, cache, config) {
    this.index = index;
    this.cache = cache;
    this.config = config;
    this.scanned = false;
    this.scanGeneration = 0;
    this.lastStats = null;
    this.menuStale = false;
    /** @type {Map<string, { records: any[], mtime: number, stale?: boolean, error?: string }>} */
    this.menuCache = new Map();
  }

  /** 懒触发首次全量扫描。 */
  async ensureScanned() {
    if (!this.scanned) {
      await this.scanAll();
      this.scanned = true;
    }
  }

  /** 标记为「需重扫」（组件文件增删后由 watcher 调用）。 */
  markDirty() {
    this.scanned = false;
    this.cache.clear();
  }

  /** 完全重置（配置变更 / 手动刷新时调用）。 */
  reset() {
    this.scanned = false;
    this.index.clear();
    this.cache.clear();
    this.menuCache.clear();
    this.menuStale = false;
    this.lastStats = null;
  }

  /** 是否启用了外部菜单 */
  _menuEnabled() {
    return this.config.indexMode !== 'static';
  }

  /** 是否启用静态路由扫描 */
  _staticEnabled() {
    return this.config.indexMode !== 'menu';
  }

  /**
   * 找到所有外部菜单文件（绝对路径）。
   * @returns {string[]}
   */
  findMenuFiles() {
    const files = this.config.menuFiles || [];
    const roots = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
    const out = [];
    for (const rel of files) {
      if (!rel) continue;
      if (path.isAbsolute(rel)) {
        if (fs.existsSync(rel)) out.push(rel);
        continue;
      }
      for (const root of roots) {
        const abs = path.resolve(root, rel);
        if (fs.existsSync(abs)) out.push(abs);
      }
    }
    return [...new Set(out)];
  }

  /**
   * 找到所有路由文件（按 glob + exclude）。
   * @returns {Promise<vscode.Uri[]>}
   */
  async findRouterFiles() {
    const { routerGlobs, exclude } = this.config;
    /** @type {Map<string, vscode.Uri>} */
    const map = new Map();
    for (const glob of routerGlobs) {
      const files = await vscode.workspace.findFiles(glob, exclude);
      for (const file of files) map.set(file.toString(), file);
    }
    return [...map.values()];
  }

  /** @returns {string[]} */
  workspaceRoots() {
    return (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
  }

  /** @returns {string[]} */
  _workspaceRoots() {
    return this.workspaceRoots();
  }

  /**
   * 全量扫描：静态路由 + 外部菜单（按 indexMode）。
   */
  async scanAll() {
    const generation = ++this.scanGeneration;
    const stop = logger.startTimer('scanAll');
    const mode = this.config.indexMode;
    const stats = mkStats();
    stats.mode = mode;
    const debug = this.config.debug;

    const roots = this.workspaceRoots().map((r) => path.resolve(r));
    if (debug) {
      logger.info(`扫描开始：mode=${mode} workspaces=${roots.length} debug=${debug}`, 'SCAN');
      for (const root of roots) logger.debug(`workspace: ${root}`, 'SCAN');
      logger.debug(`配置：routerGlobs=${JSON.stringify(this.config.routerGlobs)} exclude=${this.config.exclude}`, 'SCAN');
      logger.debug(`菜单文件配置：${JSON.stringify(this.config.menuFiles)} root=${this.config.menuRoot || '(auto)'}`, 'MENU');
    }

    // ---------- 静态路由 ----------
    const staticRecords = [];
    let files = [];
    if (this._staticEnabled()) {
      files = await this.findRouterFiles();
      stats.filesDiscovered = files.length;
      const entries = [];
      for (const uri of files) {
        const routerFile = uri.fsPath;
        let stat;
        try {
          stat = fs.statSync(routerFile);
        } catch {
          stats.filesReadFailed += 1;
          stats.diagnostics.push({ file: routerFile, stage: 'read', reason: 'stat-failed' });
          continue;
        }
        const mtime = stat.mtimeMs;
        // 增量缓存：只对首次全量扫描使用；重置/配置变更时已清空。
        const cached = this.cache.get(routerFile);
        if (cached && cached.mtime === mtime) {
          entries.push({ routerFile, code: null, cached });
          continue;
        }
        let code;
        try {
          code = fs.readFileSync(routerFile, 'utf8');
        } catch {
          stats.filesReadFailed += 1;
          stats.diagnostics.push({ file: routerFile, stage: 'read', reason: 'read-failed' });
          continue;
        }
        stats.filesReadOk += 1;
        entries.push({ routerFile, code });
      }

      // 跨文件解析回调：按说明符相对 routerFile 定位真实文件。
      const resolveImport = (/** @type {string} */ source, /** @type {string} */ fromFile) => {
        let root;
        try {
          root = findProjectRoot(fromFile, { workspaceRoots: roots });
        } catch {
          return null;
        }
        const aliasRules = getAliasRules(root, { explicit: this.config.aliases });
        const from = path.dirname(fromFile);
        let candidate;
        if (source.startsWith('.')) candidate = path.resolve(from, source);
        else {
          const req = require('../resolver/FileResolver');
          candidate = req.resolveRequestPath(source, fromFile, root, aliasRules);
        }
        if (!candidate) return null;
        const found = require('../resolver/FileResolver').findExistingFile(candidate);
        return found || null;
      };
      const readFile = (/** @type {string} */ f) => {
        try {
          return fs.readFileSync(f, 'utf8');
        } catch {
          return null;
        }
      };

      const seenIds = new Set();
      for (const e of entries) {
        let records;
        if (e.cached) {
          records = e.cached.records;
        } else {
          const root = this.config.projectRoot
            ? path.resolve(path.isAbsolute(this.config.projectRoot) ? this.config.projectRoot : path.join(roots[0] || '', this.config.projectRoot))
            : findProjectRoot(e.routerFile, { workspaceRoots: roots });
          const aliasRules = getAliasRules(root, { explicit: this.config.aliases });
          // 单次扫描内去重：同 id 只保留一条（重复引用去重）。
          records = buildRecordsForFile(e.code, e.routerFile, root, {
            stats,
            aliasRules,
            resolveImport,
            readFile,
            titleFields: this.config.titleFields,
            titleFallback: this.config.titleFallback,
            debugDiagnostics: debug,
          });
          this.cache.set(e.routerFile, mtimeOf(e.routerFile), records);
        }
        for (const rec of records) {
          if (seenIds.has(rec.id)) {
            stats.duplicateEntries += 1;
            stats.exactDuplicateEntries += 1;
            stats.failureSummary['dedup:duplicate-route'] = (stats.failureSummary['dedup:duplicate-route'] || 0) + 1;
            continue;
          }
          seenIds.add(rec.id);
          staticRecords.push(rec);
        }
      }
    }

    // ---------- 外部菜单 ----------
    const menuRecords = [];
    let hadMenuError = false;
    if (this._menuEnabled()) {
      const menuFiles = this.findMenuFiles();
      stats.menuFilesDiscovered = menuFiles.length;
      if (debug) {
        logger.info(`菜单文件发现：${menuFiles.length} 个${menuFiles.length ? ' → ' + menuFiles.map((f) => path.relative(this._bestRoot(roots, f), f)).join(', ') : ''}`, 'MENU');
      }
      for (const menuFile of menuFiles) {
        const root = this._bestRootFor(roots, menuFile);
        const fields = this.config.menuFields || {};
        const menuOpts = {
          root: this.config.menuRoot || '',
          fields,
          urlPrefixes: this.config.menuUrlPrefixes,
          urlMap: this.config.menuUrlMap,
          viewsDir: this.config.menuViewsDir,
          componentDirs: this.config.menuComponentDirs,
          extensions: this.config.menuExtensions,
          convention: this.config.menuConvention,
          fallback: this.config.menuFallback,
          aliasRules: getAliasRules(root, { explicit: this.config.aliases }),
          staticRecords: staticRecords.filter((/** @type {any} */ r) => r.projectRoot === root),
        };
        const result = buildMenuRecords(menuFile, root, menuOpts);
        if (result.error) {
          hadMenuError = true;
          stats.menuErrors = stats.menuErrors || [];
          stats.menuErrors.push({ file: menuFile, error: result.error });
          logger.warn(`菜单文件解析失败：${menuFile} — ${result.error}`, 'MENU');
          // 保留上一次成功解析结果（如存在），并标记过期
          const prev = this.menuCache.get(menuFile);
          if (prev) {
            this.menuStale = true;
            menuRecords.push(...prev.records.map((r) => ({ ...r, menuStale: true })));
          }
          continue;
        }
        // 回填诊断：从 result.stats 合并到总 stats
        this._mergeMenuStats(stats, result.stats);
        menuRecords.push(...result.records);
        this.menuCache.set(menuFile, { records: result.records, mtime: Date.now() });
        if (debug) {
          const s = result.stats;
          logger.info(`菜单加载：${path.relative(root, menuFile)} root=${s.menuRoot || '(auto)'} nodes=${s.menuNodesTotal} valid=${s.menuEntries} dirs=${s.menuDirectories} resolved=${s.menuComponentResolved} fallback=${s.menuComponentFailed}`, 'MENU');
        }
      }
    }

    // 同标题不同路由计数（保留，仅提示）
    const titleCounts = new Map();
    for (const rec of staticRecords) {
      if (!rec.title) continue;
      titleCounts.set(rec.title, (titleCounts.get(rec.title) || 0) + 1);
    }
    stats.titleDuplicateEntries = [...titleCounts.values()].filter((c) => c > 1).reduce((a, c) => a + c, 0);

    this.menuStale = hadMenuError;

    // ---------- 合并 ----------
    let finalRecords;
    if (mode === 'hybrid' && menuRecords.length > 0) {
      const merged = mergeRecords(staticRecords, menuRecords);
      finalRecords = merged.records;
      stats.mergedCount = merged.stats.mergedCount;
    } else if (mode === 'menu') {
      finalRecords = menuRecords;
    } else if (mode === 'hybrid') {
      finalRecords = [...staticRecords];
    } else {
      finalRecords = [...staticRecords, ...menuRecords];
    }

    // 防竞态：仅当本次扫描仍是最新代次时才写入索引。
    if (generation !== this.scanGeneration) {
      logger.debug(`扫描结果已过期（generation ${generation} != ${this.scanGeneration}），丢弃`, 'SCAN');
      return stats;
    }

    // 重建索引
    this.index.clear();
    this.index.replaceRouterFile('__all__', finalRecords);
    // 按 routerFile 分组重建，保留 removeByRouterFile 语义
    this.index.clear();
    const byRouter = new Map();
    for (const r of finalRecords) {
      let list = byRouter.get(r.routerFile);
      if (!list) {
        list = [];
        byRouter.set(r.routerFile, list);
      }
      list.push(r);
    }
    for (const [rf, list] of byRouter.entries()) {
      this.index.replaceRouterFile(rf, list);
    }

    stats.totalEntries = finalRecords.length;
    stats.normalEntries = finalRecords.filter((r) => r.jumpType === 'component').length;
    stats.fallbackEntries = finalRecords.filter((r) => r.jumpType === 'router').length;
    stats.staticEntries = staticRecords.length;
    stats.menuEntriesTotal = menuRecords.length;
    stats.finalIndexSize = this.index.size();

    const ms = stop();
    this.lastStats = stats;

    // ---------- 摘要日志（始终输出 INFO） ----------
    const summary = `扫描完成：${this.index.size()} 条路由 / ${files.length} 个路由文件（${mode}，${ms.toFixed(0)}ms）`;
    logger.info(summary, 'INDEX');

    // 调试/诊断统计（DEBUG 开启时输出，或当结果为 0 时输出 WARN 帮助排查）。
    this._logStats(stats, debug, finalRecords.length);

    return stats;
  }

  /** @param {string[]} roots @param {string} file */
  _bestRoot(roots, file) {
    return this._bestRootFor(roots, file);
  }

  /** @param {string[]} roots @param {string} file */
  _bestRootFor(roots, file) {
    if (this.config.projectRoot) {
      const pr = this.config.projectRoot;
      return path.resolve(path.isAbsolute(pr) ? pr : path.join(roots[0] || '', pr));
    }
    let best = null;
    for (const root of roots) {
      const rel = path.relative(root, file);
      if (rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        if (!best || root.length > best.length) best = root;
      }
    }
    if (best) return best;
    return roots[0] || path.dirname(file);
  }

  /** @param {any} target @param {any} src */
  _mergeMenuStats(target, src) {
    for (const key of ['menuNodesTotal', 'menuDirectories', 'menuNoTitle', 'menuNoUrlOrComponent', 'menuConflicts', 'menuComponentResolved', 'menuComponentFailed']) {
      if (typeof src[key] === 'number') target[key] = (target[key] || 0) + src[key];
    }
    if (typeof src.menuEntries === 'number') target.menuEntriesTotal = (target.menuEntriesTotal || 0) + src.menuEntries;
    target.diagnostics.push(...(src.diagnostics || []));
    for (const [reason, count] of Object.entries(src.failureSummary || {})) {
      target.failureSummary[reason] = (target.failureSummary[reason] || 0) + count;
    }
  }

  /**
   * 输出诊断统计。
   * @param {any} stats
   * @param {boolean} debug
   * @param {number} total
   */
  _logStats(stats, debug, total) {
    const lines = [];
    lines.push(`[SCAN] 发现文件=${stats.filesDiscovered} 读取成功=${stats.filesReadOk} 读取失败=${stats.filesReadFailed} 解析成功=${stats.filesParseOk} 解析失败=${stats.filesParseFailed}`);
    lines.push(`[ROUTE] RawRoute=${stats.rawRoutes} 有效标题=${stats.routesWithTitle} 无标题=${stats.routesWithoutTitle}`);
    lines.push(`[COMPONENT] 解析成功=${stats.componentResolved} 解析失败=${stats.componentFailed}`);
    lines.push(`[INDEX] 正常组件=${stats.normalEntries} 降级定义=${stats.fallbackEntries} 过滤=${stats.filteredEntries} 重复=${stats.duplicateEntries} 最终=${stats.totalEntries}`);
    if (stats.mode && stats.mode !== 'static') {
      lines.push(`[MENU] 菜单文件=${stats.menuFilesDiscovered || 0} 节点=${stats.menuNodesTotal || 0} 有效菜单=${stats.menuEntriesTotal || 0} 目录=${stats.menuDirectories || 0} 无标题=${stats.menuNoTitle || 0} 组件解析=${stats.menuComponentResolved || 0} 降级=${stats.menuComponentFailed || 0} 冲突=${stats.menuConflicts || 0}`);
    }
    const reasons = Object.entries(stats.failureSummary || {}).sort((a, b) => b[1] - a[1]);

    if (debug) {
      for (const l of lines) logger.debug(l, 'STATS');
      if (reasons.length) {
        logger.debug(`失败原因汇总：${reasons.map(([r, c]) => `${r}×${c}`).join(', ')}`, 'STATS');
      }
      for (const d of (stats.diagnostics || []).slice(0, 50)) {
        logger.debug(
          `诊断 file=${this._short(d.file)} line=${d.line || '?'} title=${JSON.stringify(d.title || '')} component=${JSON.stringify(d.component || '')} stage=${d.stage} reason=${d.reason}${d.candidate ? ` candidate=${this._short(d.candidate)}` : ''}`,
          'DIAG'
        );
      }
    }

    // 扫描到文件但 0 条结果：即使未开 debug 也 WARN，指出主要失败阶段。
    if (stats.filesDiscovered > 0 && total === 0) {
      const topReasons = reasons.slice(0, 5).map(([r, c]) => `${r}×${c}`).join(', ');
      logger.warn(`扫描到 ${stats.filesDiscovered} 个路由文件但有效路由为 0。` +
        ` 解析失败文件=${stats.filesParseFailed}，RawRoute=${stats.rawRoutes}，有效标题=${stats.routesWithTitle}，` +
        `组件解析成功=${stats.componentResolved}。` +
        (topReasons ? ` 主要失败原因：${topReasons}` : '') +
        ' 开启 routerJump.debug=true 查看逐条诊断。', 'DIAG');
    } else if (debug) {
      logger.debug(lines.join(' | '), 'STATS');
    }
  }

  /** @param {string} p */
  _short(p) {
    if (!p) return '';
    const roots = this.workspaceRoots();
    for (const r of roots) {
      const rel = path.relative(r, p);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel;
    }
    return p;
  }

  /**
   * 扫描单个路由文件并增量并入索引。
   * @param {string} routerFile 绝对路径
   */
  scanFile(routerFile) {
    let stat;
    try {
      stat = fs.statSync(routerFile);
    } catch {
      return;
    }
    const mtime = stat.mtimeMs;

    const cached = this.cache.get(routerFile);
    if (cached && cached.mtime === mtime) {
      this.index.replaceRouterFile(routerFile, cached.records);
      return;
    }

    let code;
    try {
      code = fs.readFileSync(routerFile, 'utf8');
    } catch {
      return;
    }
    const roots = this.workspaceRoots();
    const projectRoot = this.config.projectRoot ? path.resolve(this.config.projectRoot) : findProjectRoot(routerFile, { workspaceRoots: roots });
    const records = buildRecordsForFile(code, routerFile, projectRoot, {
      explicitAliases: this.config.aliases,
      titleFields: this.config.titleFields,
      titleFallback: this.config.titleFallback,
      debugDiagnostics: this.config.debug,
    });
    this.cache.set(routerFile, mtime, records);
    this.index.replaceRouterFile(routerFile, records);
    logger.debug(`索引 ${routerFile}: ${records.length} 条`, 'SCAN');
  }

  /**
   * 从索引与缓存中移除某路由文件。
   * @param {string} routerFile
   */
  removeFile(routerFile) {
    this.index.removeByRouterFile(routerFile);
    this.cache.delete(routerFile);
    logger.debug(`移除 ${routerFile}`, 'SCAN');
  }
}

/** @param {string} f */
function mtimeOf(f) {
  try {
    return fs.statSync(f).mtimeMs;
  } catch {
    return 0;
  }
}

module.exports = { WorkspaceScanner };
