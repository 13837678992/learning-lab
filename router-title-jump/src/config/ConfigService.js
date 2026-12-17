'use strict';

const vscode = require('vscode');

// 与旧版保持一致的默认值，确保向下兼容。
const DEFAULT_ROUTER_GLOBS = [
  '**/router/**/*.{js,ts,jsx,tsx}',
  '**/routers/**/*.{js,ts,jsx,tsx}',
  '**/src/router/**/*.{js,ts,jsx,tsx}',
];
const DEFAULT_EXCLUDE = '**/{node_modules,dist,build,out,.git}/**';
const DEFAULT_MENU_FILES = ['.vscode/router-title-jump.menu.json'];
const DEFAULT_INDEX_MODE = 'hybrid';
const DEFAULT_MENU_VIEWS_DIR = 'src/views';
const DEFAULT_MENU_COMPONENT_DIRS = ['src/views', 'src/pages'];
const DEFAULT_MENU_EXTENSIONS = ['.vue', '.jsx', '.tsx', '.js', '.ts'];

/**
 * 配置读取服务：集中封装 workspace 配置，保留旧配置键
 * （routerJump.routerGlobs / routerJump.exclude）以向下兼容。
 */
class ConfigService {
  /** @returns {import('vscode').WorkspaceConfiguration} */
  _cfg() {
    return vscode.workspace.getConfiguration('routerJump');
  }

  /** @returns {string[]} */
  get routerGlobs() {
    return this._cfg().get('routerGlobs', DEFAULT_ROUTER_GLOBS);
  }

  /** @returns {string} */
  get exclude() {
    return this._cfg().get('exclude', DEFAULT_EXCLUDE);
  }

  /** @returns {'static'|'menu'|'hybrid'} */
  get indexMode() {
    const v = /** @type {string} */ (this._cfg().get('indexMode', DEFAULT_INDEX_MODE));
    return v === 'static' || v === 'menu' ? v : 'hybrid';
  }

  /** @returns {string[]} */
  get menuFiles() {
    const v = /** @type {any} */ (this._cfg().get('menuFiles', DEFAULT_MENU_FILES));
    return Array.isArray(v) ? /** @type {string[]} */ (v) : DEFAULT_MENU_FILES;
  }

  /** @returns {string} */
  get menuRoot() {
    return this._cfg().get('menuRoot', '');
  }

  /** @returns {Record<string, string[]>} */
  get menuFields() {
    const v = /** @type {any} */ (this._cfg().get('menuFields', {}));
    return v && typeof v === 'object' ? /** @type {Record<string, string[]>} */ (v) : {};
  }

  /** @returns {string[]} */
  get menuUrlPrefixes() {
    const v = /** @type {any} */ (this._cfg().get('menuUrlPrefixes', []));
    return Array.isArray(v) ? v : [];
  }

  /** @returns {Record<string, string>} */
  get menuUrlMap() {
    const v = /** @type {any} */ (this._cfg().get('menuUrlMap', {}));
    return v && typeof v === 'object' ? /** @type {Record<string, string>} */ (v) : {};
  }

  /** @returns {string} */
  get menuViewsDir() {
    return this._cfg().get('menuViewsDir', DEFAULT_MENU_VIEWS_DIR);
  }

  /** @returns {string[]} */
  get menuComponentDirs() {
    const v = /** @type {any} */ (this._cfg().get('menuComponentDirs', DEFAULT_MENU_COMPONENT_DIRS));
    return Array.isArray(v) ? /** @type {string[]} */ (v) : DEFAULT_MENU_COMPONENT_DIRS;
  }

  /** @returns {string[]} */
  get menuExtensions() {
    const v = /** @type {any} */ (this._cfg().get('menuExtensions', DEFAULT_MENU_EXTENSIONS));
    return Array.isArray(v) ? /** @type {string[]} */ (v) : DEFAULT_MENU_EXTENSIONS;
  }

  /** @returns {boolean} */
  get menuConvention() {
    return Boolean(this._cfg().get('menuConvention', true));
  }

  /** @returns {boolean} */
  get menuFallback() {
    return Boolean(this._cfg().get('menuFallback', true));
  }

  /** @returns {boolean} */
  get debug() {
    return Boolean(this._cfg().get('debug', false));
  }

  /** @returns {string[]} */
  get titleFields() {
    const v = /** @type {any} */ (this._cfg().get('titleFields', []));
    return Array.isArray(v) ? /** @type {string[]} */ (v) : [];
  }

  /** @returns {string[]} */
  get titleFallback() {
    const v = /** @type {any} */ (this._cfg().get('titleFallback', []));
    return Array.isArray(v) ? /** @type {string[]} */ (v) : [];
  }

  /** @returns {Record<string, string>} */
  get aliases() {
    const v = /** @type {any} */ (this._cfg().get('aliases', {}));
    return v && typeof v === 'object' ? /** @type {Record<string, string>} */ (v) : {};
  }

  /** @returns {string} */
  get projectRoot() {
    return this._cfg().get('projectRoot', '');
  }
}

module.exports = {
  ConfigService,
  DEFAULT_ROUTER_GLOBS,
  DEFAULT_EXCLUDE,
  DEFAULT_MENU_FILES,
  DEFAULT_INDEX_MODE,
};
