'use strict';

const vscode = require('vscode');
const path = require('path');
const { clearCache: clearAliasCache } = require('../resolver/AliasResolver');
const { clearCache: clearRootCache } = require('../resolver/ProjectRootResolver');
const logger = require('../utils/logger');

/** @typedef {InstanceType<typeof import('../services/WorkspaceScanner').WorkspaceScanner>} WorkspaceScanner */
/** @typedef {InstanceType<typeof import('../config/ConfigService').ConfigService>} ConfigService */

// 别名相关配置文件：变更时清别名/项目根缓存并触发重扫。
const CONFIG_GLOB =
  '**/{vite.config.js,vite.config.ts,vite.config.mjs,vite.config.mts,vite.config.cjs,webpack.config.js,webpack.config.ts,webpack.common.js,vue.config.js,tsconfig.json,jsconfig.json,package.json}';
// 组件文件：仅关心 create/delete（影响可解析性）；change 忽略以免编辑期抖动。
const COMPONENT_GLOB = '**/*.{vue,js,jsx,ts,tsx}';
// 不监听的重依赖目录（vs 只会把 glob 应用到 workspace，这里在回调里二次过滤）。
const IGNORED_SEGMENTS = /[\\/](node_modules|dist|build|out|\.git)[\\/]/;

/**
 * 文件监听器：路由文件增量更新、外部菜单文件更新、配置缓存失效、组件增删触发重扫。
 */
class RouterWatcher {
  /**
   * @param {WorkspaceScanner} scanner
   * @param {ConfigService} config
   */
  constructor(scanner, config) {
    this.scanner = scanner;
    this.config = config;
    /** @type {ReturnType<typeof setTimeout> | null} */
    this.dirtyTimer = null;
    /** @type {vscode.Disposable[]} */
    this.disposables = [];
    /** @type {vscode.Disposable[] | null} */
    this.menuWatcher = null;
  }

  /**
   * @param {vscode.ExtensionContext} context
   */
  start(context) {
    // ① 路由文件：增量再解析
    for (const glob of this.config.routerGlobs) {
      const watcher = vscode.workspace.createFileSystemWatcher(glob);
      const isIgnored = (/** @type {any} */ uri) => IGNORED_SEGMENTS.test(uri.fsPath);
      watcher.onDidCreate((uri) => {
        if (!isIgnored(uri)) this.scanner.scanFile(uri.fsPath);
      });
      watcher.onDidChange((uri) => {
        if (!isIgnored(uri)) this.scanner.scanFile(uri.fsPath);
      });
      watcher.onDidDelete((uri) => {
        if (!isIgnored(uri)) this.scanner.removeFile(uri.fsPath);
      });
      this._track(watcher, context);
    }

    // ② 别名配置文件：清缓存并标脏（下次打开命令/刷新时重扫）
    const configWatcher = vscode.workspace.createFileSystemWatcher(CONFIG_GLOB);
    const invalidateConfig = () => {
      clearAliasCache();
      clearRootCache();
      this.scanner.markDirty();
      logger.debug('配置变更 → 清别名/根缓存并标记重扫', 'WATCH');
      this.scheduleDirty(300);
    };
    configWatcher.onDidCreate(invalidateConfig);
    configWatcher.onDidChange(invalidateConfig);
    configWatcher.onDidDelete(invalidateConfig);
    this._track(configWatcher, context);

    // ③ 外部菜单文件：任何变化 → 重新构建并刷新索引
    this._watchMenuFiles(context);

    // ④ 组件文件：仅 create/delete，防抖防抖后标脏并重扫
    const componentWatcher = vscode.workspace.createFileSystemWatcher(
      COMPONENT_GLOB,
      false,
      true,
      false
    );
    const isIgnored = (/** @type {any} */ uri) => IGNORED_SEGMENTS.test(uri.fsPath);
    componentWatcher.onDidCreate((uri) => {
      if (!isIgnored(uri)) this.scheduleDirty(500);
    });
    componentWatcher.onDidDelete((uri) => {
      if (!isIgnored(uri)) this.scheduleDirty(500);
    });
    this._track(componentWatcher, context);

    // ⑤ 工作区变更：新增/删除 workspace folder → 清缓存重扫
    const foldersWatcher = vscode.workspace.onDidChangeWorkspaceFolders?.(() => {
      clearAliasCache();
      clearRootCache();
      this.scanner.reset();
      this._watchMenuFiles(context);
      this.scheduleDirty(300);
      logger.debug('工作区变更 → 重置', 'WATCH');
    });
    if (foldersWatcher) {
      context.subscriptions.push(foldersWatcher);
      this.disposables.push(foldersWatcher);
    }
  }

  /**
   * 监听当前配置的外部菜单文件（按绝对路径，支持 workspace 外路径）。
   * @param {vscode.ExtensionContext} context
   */
  _watchMenuFiles(context) {
    if (this.menuWatcher) {
      for (const w of this.menuWatcher) w.dispose();
      this.menuWatcher = null;
    }
    const roots = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
    const targets = [];
    for (const rel of this.config.menuFiles || []) {
      if (!rel) continue;
      if (path.isAbsolute(rel)) {
        targets.push(rel);
      } else {
        for (const root of roots) targets.push(path.resolve(root, rel));
      }
    }
    if (targets.length === 0) return;
    try {
      this.menuWatcher = [];
      for (const target of targets) {
        const pattern = new vscode.RelativePattern(path.dirname(target), path.basename(target));
        const watcher = vscode.workspace.createFileSystemWatcher(pattern);
        const reload = () => this.scheduleDirty(300);
        watcher.onDidCreate(reload);
        watcher.onDidChange(reload);
        watcher.onDidDelete(reload);
        context.subscriptions.push(watcher);
        this.menuWatcher.push(watcher);
      }
    } catch (err) {
      logger.warn(`无法监听菜单文件：${err instanceof Error ? err.message : String(err)}`, 'WATCH');
    }
  }

  /**
   * @param {vscode.Disposable} d
   * @param {vscode.ExtensionContext} context
   */
  _track(d, context) {
    this.disposables.push(d);
    context.subscriptions.push(d);
  }

  /**
   * 防抖标脏并触发自动重扫（避免连续修改触发大量重复构建）。
   * @param {number} [delay=500]
   */
  scheduleDirty(delay = 500) {
    if (this.dirtyTimer) clearTimeout(this.dirtyTimer);
    this.dirtyTimer = setTimeout(async () => {
      this.dirtyTimer = null;
      this.scanner.markDirty();
      logger.debug('文件变更 → 自动重扫', 'WATCH');
      try {
        await this.scanner.ensureScanned();
      } catch (err) {
        logger.warn(`自动重扫失败：${err instanceof Error ? err.message : String(err)}`, 'WATCH');
      }
    }, delay);
  }

  dispose() {
    if (this.dirtyTimer) {
      clearTimeout(this.dirtyTimer);
      this.dirtyTimer = null;
    }
    for (const d of this.disposables) {
      try {
        d.dispose();
      } catch {
        // ignore
      }
    }
    this.disposables = [];
    if (this.menuWatcher) {
      for (const w of this.menuWatcher) {
        try { w.dispose(); } catch { /* ignore */ }
      }
      this.menuWatcher = null;
    }
  }
}

module.exports = { RouterWatcher };
