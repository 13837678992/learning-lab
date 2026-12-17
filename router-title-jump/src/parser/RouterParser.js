'use strict';

const { parse, traverse } = require('./ast');
const {
  unwrapExpr,
  getPropValue,
  evalString,
  looksLikeRouteArray,
  buildBindings,
  buildImportMap,
  buildImportRecords,
  buildExportMap,
} = require('./nodeUtils');
const { extractTitle } = require('./extractors/title');
const { extractComponent } = require('./extractors/component');
const { extractRedirect } = require('./extractors/redirect');
const logger = require('../utils/logger');

/** @typedef {import('../types').RawRoute} RawRoute */
/** @typedef {import('../types').ParseContext} ParseContext */

/**
 * 已注册的路由来源插件。
 * 扩展新框架（Nuxt / Umi / React Router）时，只需在此登记一个新插件。
 */
const PLUGINS = [
  require('./plugins/vue3'),
  require('./plugins/vue2'),
  require('./plugins/exportDefault'),
  require('./plugins/moduleGlob'),
];

// 跨文件路由解析的最大深度（防止循环引用 / 深层转发失控）。
const MAX_IMPORT_DEPTH = 5;

/**
 * 对象是否像路由对象：具备 path / component(s) / children 之一。
 * 避免把 `[{ id, name }]` 之类普通业务数组误识别为路由。
 * @param {any} obj
 * @returns {boolean}
 */
function looksLikeRouteObject(obj) {
  if (!obj || obj.type !== 'ObjectExpression') return false;
  for (const p of obj.properties) {
    if (p.type !== 'ObjectProperty' && p.type !== 'Property') continue;
    const k = p.key;
    const name =
      k.type === 'Identifier' ? k.name : k.type === 'StringLiteral' ? k.value : null;
    if (name === 'path' || name === 'component' || name === 'components' || name === 'children') {
      return true;
    }
  }
  return false;
}

/**
 * 解析文件源码为模块信息（AST + 绑定/导入/导出映射 + 容器）。
 * @param {string} code
 * @param {string} filename
 * @param {any} shared
 * @returns {any | null}
 */
function buildModuleInfo(code, filename, shared) {
  let ast;
  try {
    ast = parse(code);
  } catch (err) {
    logger.error(`解析失败 ${filename}`, err);
    shared.stats.filesParseFailed += 1;
    shared.diagnostics.push({ file: filename, stage: 'parse', reason: 'syntax-error' });
    return null;
  }

  const ctx = {
    filename,
    bindings: buildBindings(ast.program),
    importMap: buildImportMap(ast.program),
    importRecords: buildImportRecords(ast.program),
    exportMap: buildExportMap(ast.program),
    containers: [],
    globs: [],
    titleFields: shared.titleFields,
    titleFallback: shared.titleFallback,
    stats: shared.stats,
    diagnostics: shared.diagnostics,
  };

  try {
    traverse(ast, {
      enter(/** @type {any} */ p) {
        for (const plugin of PLUGINS) plugin.visit(p.node, ctx);
      },
    });
  } catch (err) {
    logger.error(`遍历失败 ${filename}`, err);
    shared.stats.filesParseFailed += 1;
    shared.diagnostics.push({ file: filename, stage: 'traverse', reason: 'traverse-error' });
  }

  // 收集任意名称的导出数组（仅限具备路由特征的数组，或由容器引用到的数组）。
  const namedExportNodes = new Map();
  for (const stmt of ast.program.body) {
    if (stmt.type !== 'ExportNamedDeclaration') continue;
    if (stmt.declaration && stmt.declaration.type === 'VariableDeclaration') {
      for (const d of stmt.declaration.declarations) {
        if (d.id.type === 'Identifier' && d.init) {
          const init = unwrapExpr(d.init);
          if (init && init.type === 'ArrayExpression' && looksLikeRouteArray(init)) {
            namedExportNodes.set(d.id.name, init);
          }
        }
      }
    }
    for (const spec of stmt.specifiers || []) {
      if (spec.type !== 'ExportSpecifier') continue;
      const local = spec.local && (spec.local.name || spec.local.value);
      const exported = spec.exported && (spec.exported.name || spec.exported.value);
      if (!local || !exported) continue;
      const init = ctx.bindings.get(local);
      if (init && init.type === 'ArrayExpression' && looksLikeRouteArray(init)) {
        namedExportNodes.set(exported, init);
      }
    }
  }

  let defaultNode = null;
  for (const stmt of ast.program.body) {
    if (stmt.type === 'ExportDefaultDeclaration') defaultNode = stmt.declaration;
  }

  // 容器去重。
  /** @type {any[]} */
  const containers = [];
  const seen = new Set();
  for (const node of ctx.containers) {
    if (node && !seen.has(node)) {
      seen.add(node);
      containers.push(node);
    }
  }

  shared.stats.filesParseOk += 1;
  return { filename, ast, program: ast.program, ctx, containers, defaultNode, namedExportNodes };
}

/**
 * 加载外部模块（带缓存与循环占位）。
 * @param {string} absFile
 * @param {any} shared
 * @returns {any | null}
 */
function loadModule(absFile, shared) {
  if (shared.modules.has(absFile)) return shared.modules.get(absFile);
  shared.modules.set(absFile, null); // 循环引用占位
  let code = null;
  try {
    if (shared.readFile) code = shared.readFile(absFile);
  } catch {
    code = null;
  }
  if (code == null) {
    shared.diagnostics.push({ file: absFile, stage: 'read', reason: 'read-failed' });
    return null;
  }
  shared.stats.filesReadOk += 1;
  const mod = buildModuleInfo(code, absFile, shared);
  shared.modules.set(absFile, mod);
  return mod;
}

/**
 * 解析 import 说明符为绝对文件路径。
 * @param {string} source
 * @param {string} fromFile
 * @param {any} shared
 * @returns {string | null}
 */
function resolveImportPath(source, fromFile, shared) {
  if (!source || !shared.resolveImport) return null;
  try {
    return shared.resolveImport(source, fromFile) || null;
  } catch {
    return null;
  }
}

/**
 * 取模块某导出名对应节点（支持 export 转发、export * from、import 再导出）。
 * @param {any} mod
 * @param {string} name
 * @param {any} shared
 * @param {Set<string>} [guard]
 * @returns {any | null}
 */
function getExportNode(mod, name, shared, guard = new Set()) {
  const key = `${mod.filename}#${name}`;
  if (guard.has(key)) return null;
  guard.add(key);

  if (name === 'default' && mod.defaultNode) return mod.defaultNode;

  const direct = mod.namedExportNodes.get(name);
  if (direct) return direct;

  // export { local as exported } / export { x as default } / import 后再 export
  const local = mod.ctx.exportMap.get(name);
  if (local) {
    const init = mod.ctx.bindings.get(local);
    if (init) return init;
    const imp = mod.ctx.importRecords.get(local);
    if (imp) {
      const abs = resolveImportPath(imp.source, mod.filename, shared);
      const m = abs ? loadModule(abs, shared) : null;
      if (m) return getExportNode(m, imp.imported, shared, guard);
    }
  }

  for (const stmt of mod.program.body) {
    // export { x as y } from './z'
    if (stmt.type === 'ExportNamedDeclaration' && stmt.source) {
      for (const spec of stmt.specifiers || []) {
        const exported = spec.exported && (spec.exported.name || spec.exported.value);
        if (exported !== name) continue;
        const localName = spec.local && (spec.local.name || spec.local.value);
        const abs = resolveImportPath(stmt.source.value, mod.filename, shared);
        const m = abs ? loadModule(abs, shared) : null;
        if (m) return getExportNode(m, localName, shared, guard);
      }
    }
    // export * from './z'
    if (stmt.type === 'ExportAllDeclaration') {
      const abs = resolveImportPath(stmt.source.value, mod.filename, shared);
      const m = abs ? loadModule(abs, shared) : null;
      if (m) {
        const hit = getExportNode(m, name, shared, guard);
        if (hit) return hit;
      }
    }
  }
  return null;
}

/**
 * import 来源 -> 若干数组节点（跨文件）。
 * @param {string} source
 * @param {string} imported 'default' | 导出名
 * @param {string} fromFile
 * @param {any} shared
 * @returns {{ node: any, mod: any }[]}
 */
function resolveImportedArrays(source, imported, fromFile, shared) {
  const absFile = resolveImportPath(source, fromFile, shared);
  if (!absFile) {
    shared.diagnostics.push({ file: fromFile, stage: 'import', reason: `unresolved-import:${source}` });
    return [];
  }
  const key = `${absFile}#${imported}`;
  if (shared.resolving.has(key)) {
    shared.diagnostics.push({ file: fromFile, stage: 'import', reason: `cyclic-import:${source}` });
    return [];
  }
  if (shared.resolving.size >= shared.maxDepth) {
    shared.diagnostics.push({ file: fromFile, stage: 'import', reason: `max-depth:${source}` });
    return [];
  }
  const mod = loadModule(absFile, shared);
  if (!mod) return [];

  shared.resolving.add(key);
  try {
    const exportedNode = getExportNode(mod, imported, shared);
    if (!exportedNode) {
      shared.diagnostics.push({
        file: fromFile,
        stage: 'import',
        reason: `export-not-found:${source}#${imported}`,
      });
      return [];
    }
    return resolveArrayNodes(exportedNode, mod, shared, new Set());
  } finally {
    shared.resolving.delete(key);
  }
}

/**
 * 把「可能为数组」的节点解析为数组节点列表（数组字面量 / 本地绑定 / 跨文件导入 / {routes}）。
 * @param {any} node
 * @param {any} mod
 * @param {any} shared
 * @param {Set<string>} [seen] 本地标识符循环检测
 * @returns {{ node: any, mod: any }[]}
 */
function resolveArrayNodes(node, mod, shared, seen = new Set()) {
  const n = unwrapExpr(node);
  if (!n) return [];
  if (n.type === 'ArrayExpression') return [{ node: n, mod }];

  if (n.type === 'Identifier') {
    if (seen.has(n.name)) return [];
    const init = mod.ctx.bindings.get(n.name);
    if (init) {
      const next = new Set(seen);
      next.add(n.name);
      return resolveArrayNodes(init, mod, shared, next);
    }
    const imp = mod.ctx.importRecords.get(n.name);
    if (imp) {
      return resolveImportedArrays(imp.source, imp.imported, mod.filename, shared);
    }
    shared.diagnostics.push({ file: mod.filename, stage: 'array', reason: `unresolved-identifier:${n.name}` });
    return [];
  }

  if (n.type === 'ObjectExpression') {
    const routesVal = getPropValue(n, 'routes');
    return routesVal ? resolveArrayNodes(routesVal, mod, shared, seen) : [];
  }

  // import * as r from './routes'; r.default / r.routes
  if (
    n.type === 'MemberExpression' &&
    !n.computed &&
    n.object.type === 'Identifier' &&
    n.property.type === 'Identifier'
  ) {
    const imp = mod.ctx.importRecords.get(n.object.name);
    if (imp && imp.imported === '*') {
      return resolveImportedArrays(imp.source, n.property.name, mod.filename, shared);
    }
  }

  shared.diagnostics.push({ file: mod.filename, stage: 'array', reason: `unsupported-expression:${n.type}` });
  return [];
}

/**
 * 递归遍历路由数组（含数组展开、跨文件导入、children），扁平化为 RawRoute。
 * @param {any} arrayNode
 * @param {number} depth
 * @param {RawRoute[]} out
 * @param {any} mod
 * @param {any} shared
 */
function walkRoutes(arrayNode, depth, out, mod, shared) {
  // 循环引用防护：同一数组节点若已在当前递归链上，停止展开。
  if (!shared.activeArrays) shared.activeArrays = new Set();
  if (shared.activeArrays.has(arrayNode)) {
    shared.diagnostics.push({
      file: mod.filename,
      stage: 'import',
      reason: `cyclic-import:${require('path').basename(mod.filename)}`,
    });
    return;
  }
  shared.activeArrays.add(arrayNode);
  try {
    walkRoutesInner(arrayNode, depth, out, mod, shared);
  } finally {
    shared.activeArrays.delete(arrayNode);
  }
}

/**
 * @param {any} arrayNode
 * @param {number} depth
 * @param {RawRoute[]} out
 * @param {any} mod
 * @param {any} shared
 */
function walkRoutesInner(arrayNode, depth, out, mod, shared) {
  for (const el of arrayNode.elements) {
    if (!el) continue;

    if (el.type === 'SpreadElement') {
      const nodes = resolveArrayNodes(el.argument, mod, shared, new Set());
      if (nodes.length === 0) {
        shared.diagnostics.push({ file: mod.filename, stage: 'spread', reason: 'unresolved-spread' });
      }
      for (const hit of nodes) walkRoutes(hit.node, depth, out, hit.mod, shared);
      continue;
    }

    const obj = unwrapExpr(el);
    if (!obj || obj.type !== 'ObjectExpression') continue;
    if (!looksLikeRouteObject(obj)) continue;

    /** @type {RawRoute} */
    const record = {
      kind: 'route',
      depth,
      sourceFile: mod.filename,
      line: obj.loc ? obj.loc.start.line : undefined,
    };

    const titleInfo = extractTitle(obj, mod.ctx);
    if (titleInfo && titleInfo.title) record.title = titleInfo.title;
    else if (titleInfo && titleInfo.reason) record.titleIssue = titleInfo.reason;

    const routePath = evalString(getPropValue(obj, 'path'), mod.ctx.bindings);
    if (routePath != null) record.routePath = routePath;

    const component = extractComponent(getPropValue(obj, 'component'), mod.ctx);
    if (component && component.request) record.componentRequest = component.request;
    if (component && component.reason) record.componentIssue = component.reason;

    const redirect = extractRedirect(obj);
    if (redirect) record.redirect = redirect;

    out.push(record);

    const childrenVal = getPropValue(obj, 'children');
    if (childrenVal) {
      const children = resolveArrayNodes(childrenVal, mod, shared, new Set());
      if (children.length === 0 && childrenVal.type === 'Identifier' && !mod.ctx.bindings.has(childrenVal.name)) {
        // children 是跨文件导入的数组（如 children: importedRoutes）
        const imp = mod.ctx.importRecords.get(childrenVal.name);
        if (imp) {
          for (const hit of resolveImportedArrays(imp.source, imp.imported, mod.filename, shared)) {
            walkRoutes(hit.node, depth + 1, out, hit.mod, shared);
          }
        }
      }
      for (const hit of children) walkRoutes(hit.node, depth + 1, out, hit.mod, shared);
    }
  }
}

/**
 * 单次扫描共享上下文。
 * @param {object} [options]
 */
/** @param {any} [options] */
function createShared(options = /** @type {any} */ ({})) {
  return {
    resolveImport: options.resolveImport || null,
    readFile: options.readFile || null,
    maxDepth: options.maxDepth || MAX_IMPORT_DEPTH,
    titleFields: options.titleFields || null,
    titleFallback: options.titleFallback || null,
    stats: options.stats || {
      filesReadOk: 0,
      filesParseOk: 0,
      filesParseFailed: 0,
    },
    diagnostics: options.diagnostics || [],
    modules: new Map(),
    resolving: new Set(),
  };
}

/**
 * 解析一个路由文件源码，返回扁平 RawRoute。
 *
 * 纯函数：不读文件系统（除非 options.readFile/resolveImport 用于跨文件解析）。
 *
 * @param {string} code 源码
 * @param {string} [filename] 文件名（跨文件解析基准）
 * @param {object} [options] { resolveImport, readFile, stats, diagnostics, titleFields, titleFallback, maxDepth }
 * @returns {RawRoute[]}
 */
function parseRoutes(code, filename = '', options = /** @type {any} */ ({})) {
  const shared = createShared(options);
  const mod = buildModuleInfo(code, filename, shared);
  if (!mod) return [];
  if (filename) shared.modules.set(filename, mod);

  /** @type {RawRoute[]} */
  /** @type {RawRoute[]} */
  const out = [];
  const seen = new Set();
  for (const container of mod.containers) {
    if (seen.has(container)) continue;
    seen.add(container);
    const resolved = resolveArrayNodes(container, mod, shared, new Set());
    for (const hit of resolved) walkRoutes(hit.node, 0, out, hit.mod, shared);
  }
  out.push(...mod.ctx.globs);
  return out;
}

/**
 * 扫描时跨文件解析共享状态（供 IndexBuilder 在一个 scan 过程复用模块缓存与统计）。
 * @param {object} [options]
 */
/**
 * @param {any} [options]
 * @returns {any}
 */
function createScanContext(options = {}) {
  /** @type {any} */
  const shared = createShared(options);
  shared.parseFile = (/** @type {string} */ absFile, /** @type {string} */ code) => {
    const mod = shared.modules.get(absFile);
    if (mod) return mod;
    const built = buildModuleInfo(code, absFile, shared);
    shared.modules.set(absFile, built);
    return built;
  };
  shared.parseRoutesFromCode = (/** @type {string} */ code, /** @type {string} */ filename) => {
    const mod = buildModuleInfo(code, filename, shared);
    if (!mod) return [];
    if (filename) shared.modules.set(filename, mod);
    /** @type {RawRoute[]} */
    const out = [];
    for (const container of mod.containers) {
      const resolved = resolveArrayNodes(container, mod, shared, new Set());
      for (const hit of resolved) walkRoutes(hit.node, 0, out, hit.mod, shared);
    }
    out.push(...mod.ctx.globs);
    return out;
  };
  return shared;
}

module.exports = { parseRoutes, createScanContext, PLUGINS, looksLikeRouteObject };
