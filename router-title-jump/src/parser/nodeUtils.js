'use strict';

/**
 * AST 节点操作工具集（与具体 Router 写法无关，可被所有插件/提取器复用）。
 * 节点一律按 any 处理，见 types.d.ts 说明。
 */

/** @typedef {any} Node */

// 需要「透过」的包装类型：TS 断言、非空断言、括号表达式等。
const UNWRAP_TYPES = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'ParenthesizedExpression',
]);

/**
 * 剥离 TS 断言 / 括号包装，取内层真实表达式。
 * @param {Node} node
 * @returns {Node | null}
 */
function unwrapExpr(node) {
  let n = node;
  while (n && UNWRAP_TYPES.has(n.type)) {
    n = n.expression;
  }
  return n || null;
}

/**
 * 若节点是箭头/函数，取其返回表达式；否则原样返回。
 * 处理 `() => import('x')`、`resolve => require([...], resolve)`、
 * `() => { return import('x') }` 等写法。
 * @param {Node} node
 * @returns {Node | null}
 */
function unwrapReturn(node) {
  const n = unwrapExpr(node);
  if (!n) return null;
  if (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression') {
    const body = n.body;
    if (body.type === 'BlockStatement') {
      const ret = body.body.find(
        (/** @type {any} */ s) => s.type === 'ReturnStatement'
      );
      return ret && ret.argument ? unwrapExpr(ret.argument) : null;
    }
    return unwrapExpr(body);
  }
  return n;
}

/**
 * 从 ObjectExpression 取指定 key 的属性节点（忽略计算属性）。
 * @param {Node} objExpr
 * @param {string} name
 * @returns {Node | null}
 */
function getProp(objExpr, name) {
  if (!objExpr || objExpr.type !== 'ObjectExpression') return null;
  for (const p of objExpr.properties) {
    if ((p.type !== 'ObjectProperty' && p.type !== 'Property') || p.computed) {
      continue;
    }
    const k = p.key;
    const keyName =
      k.type === 'Identifier'
        ? k.name
        : k.type === 'StringLiteral'
          ? k.value
          : k.type === 'NumericLiteral'
            ? String(k.value)
            : null;
    if (keyName === name) return p;
  }
  return null;
}

/**
 * 取指定属性的值节点（已 unwrap）。
 * @param {Node} objExpr
 * @param {string} name
 * @returns {Node | null}
 */
function getPropValue(objExpr, name) {
  const p = getProp(objExpr, name);
  return p ? unwrapExpr(p.value) : null;
}

/**
 * 取字符串字面量或「无插值模板串」的值。
 * @param {Node} node
 * @returns {string | null}
 */
function getStringValue(node) {
  const n = unwrapExpr(node);
  if (!n) return null;
  if (n.type === 'StringLiteral') return n.value;
  if (
    n.type === 'TemplateLiteral' &&
    n.expressions.length === 0 &&
    n.quasis.length === 1
  ) {
    return n.quasis[0].value.cooked;
  }
  return null;
}

/**
 * 静态求值「字符串表达式」：字符串字面量、无插值模板串、模板串简单插值、
 * 字符串 + 拼接、TS 断言包装、以及 bindings 中顶层字符串常量引用。
 *
 * 纯静态求值：不执行任何代码，也不解析函数调用（`t('menu.user')` 不会被当作标题）。
 *
 * @param {Node} node
 * @param {Map<string, Node>} [bindings]
 * @param {Set<string>} [seen]
 * @returns {string | null}
 */
function evalString(node, bindings, seen = new Set()) {
  const n = unwrapExpr(node);
  if (!n) return null;
  if (n.type === 'StringLiteral') return n.value;
  if (n.type === 'TemplateLiteral') {
    if (n.expressions.length === 0 && n.quasis.length === 1) {
      return n.quasis[0].value.cooked;
    }
    if (!bindings) return null;
    let out = '';
    for (let i = 0; i < n.quasis.length; i++) {
      out += n.quasis[i].value.cooked || '';
      if (i < n.expressions.length) {
        const part = evalString(n.expressions[i], bindings, seen);
        if (part == null) return null;
        out += part;
      }
    }
    return out;
  }
  if (n.type === 'BinaryExpression' && n.operator === '+') {
    const left = evalString(n.left, bindings, seen);
    const right = evalString(n.right, bindings, seen);
    return left != null && right != null ? left + right : null;
  }
  if (n.type === 'Identifier' && bindings) {
    if (seen.has(n.name)) return null;
    seen.add(n.name);
    const init = bindings.get(n.name);
    return init ? evalString(init, bindings, seen) : null;
  }
  return null;
}

/**
 * 把「应当是路由数组」的节点解析为 ArrayExpression：
 * 支持数组字面量 / 标识符（查顶层绑定）/ 含 `routes` 属性的对象。
 * 带 seen 防止循环引用。
 * @param {Node} node
 * @param {Map<string, Node>} bindings
 * @param {Set<string>} [seen]
 * @returns {Node | null}
 */
function resolveToArray(node, bindings, seen = new Set()) {
  const n = unwrapExpr(node);
  if (!n) return null;
  if (n.type === 'ArrayExpression') return n;
  if (n.type === 'Identifier') {
    if (seen.has(n.name)) return null;
    seen.add(n.name);
    const init = bindings.get(n.name);
    return init ? resolveToArray(init, bindings, seen) : null;
  }
  if (n.type === 'ObjectExpression') {
    const routesVal = getPropValue(n, 'routes');
    return routesVal ? resolveToArray(routesVal, bindings, seen) : null;
  }
  return null;
}

/**
 * 是否属于「疑似路由数组」的静态特征：
 * 数组非空，且至少一半元素是含 path / component / children / redirect / meta 的对象，
 * 或含可静态展开的 SpreadElement。
 * 用于避免把普通业务数据数组（如 `[{ id, name }]`）误识别为路由。
 *
 * @param {Node} arrayNode
 * @returns {boolean}
 */
function looksLikeRouteArray(arrayNode) {
  if (!arrayNode || arrayNode.type !== 'ArrayExpression') return false;
  const elems = arrayNode.elements;
  if (!elems || elems.length === 0) return false;
  let objCount = 0;
  let routeLike = 0;
  let spreads = 0;
  for (const el of elems) {
    const e = unwrapExpr(el);
    if (!e) continue;
    if (e.type === 'SpreadElement') {
      spreads++;
      continue;
    }
    if (e.type !== 'ObjectExpression') continue;
    objCount++;
    const keys = new Set();
    for (const p of e.properties) {
      if (p.type !== 'ObjectProperty' && p.type !== 'Property') continue;
      const k = p.key;
      if (k.type === 'Identifier') keys.add(k.name);
      else if (k.type === 'StringLiteral') keys.add(k.value);
    }
    const hasPath = keys.has('path');
    const hasRouteField =
      keys.has('component') ||
      keys.has('components') ||
      keys.has('children') ||
      keys.has('redirect') ||
      keys.has('meta');
    if (hasPath && hasRouteField) routeLike++;
    else if (hasRouteField && (keys.has('name') || keys.has('title'))) routeLike++;
  }
  if (objCount === 0) return false;
  if (spreads > 0) return routeLike > 0 || objCount === 0;
  return routeLike > 0 && routeLike * 2 >= objCount;
}

/**
 * 收集模块顶层 const/let/var 及 export 变量声明：name -> init 节点。
 * 用于把 `new Router({ routes })` 里的 routes 标识符解析回其数组字面量。
 * 另外记录 export { a, b as c } 的别名映射（local -> exported）。
 * @param {Node} program
 * @returns {Map<string, Node>}
 */
function buildBindings(program) {
  /** @type {Map<string, Node>} */
  const map = new Map();
  /** @param {Node} decl */
  const addDecl = (decl) => {
    for (const d of decl.declarations) {
      if (d.id.type === 'Identifier' && d.init) {
        map.set(d.id.name, unwrapExpr(d.init));
      }
    }
  };
  for (const stmt of program.body) {
    if (stmt.type === 'VariableDeclaration') {
      addDecl(stmt);
    } else if (
      stmt.type === 'ExportNamedDeclaration' &&
      stmt.declaration &&
      stmt.declaration.type === 'VariableDeclaration'
    ) {
      addDecl(stmt.declaration);
    }
  }
  return map;
}

/**
 * 收集 export 名称映射：exportedName -> localName。
 * 覆盖 export const foo / export { a, b as c } / export { a as default }。
 * @param {Node} program
 * @returns {Map<string, string>}
 */
function buildExportMap(program) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const stmt of program.body) {
    if (stmt.type !== 'ExportNamedDeclaration') continue;
    if (stmt.declaration && stmt.declaration.type === 'VariableDeclaration') {
      for (const d of stmt.declaration.declarations) {
        if (d.id.type === 'Identifier') map.set(d.id.name, d.id.name);
      }
      continue;
    }
    for (const spec of stmt.specifiers || []) {
      if (spec.type !== 'ExportSpecifier') continue;
      const local = spec.local && spec.local.name ? spec.local.name : spec.local.value;
      const exported =
        spec.exported && spec.exported.name ? spec.exported.name : spec.exported.value;
      if (local && exported) map.set(exported, local);
    }
  }
  return map;
}

/**
 * 收集 import 绑定：localName -> 模块说明符（静态组件标识符用）。
 * 以及更结构化的 import 记录（跨文件路由用）：local -> { source, imported }。
 * @param {Node} program
 * @returns {Map<string, string>}
 */
function buildImportMap(program) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const stmt of program.body) {
    if (stmt.type === 'ImportDeclaration') {
      const src = stmt.source.value;
      for (const spec of stmt.specifiers) {
        map.set(spec.local.name, src);
      }
    }
  }
  return map;
}

/**
 * 结构化 import 记录：localName -> { source, imported }。
 * - 默认导入：imported = 'default'
 * - 命名导入：imported = 导出名（支持 `as` 重命名）
 * - 命名空间导入：imported = '*'
 * @param {Node} program
 * @returns {Map<string, { source: string, imported: string }>}
 */
function buildImportRecords(program) {
  /** @type {Map<string, { source: string, imported: string }>} */
  const map = new Map();
  for (const stmt of program.body) {
    if (stmt.type !== 'ImportDeclaration') continue;
    const source = stmt.source.value;
    for (const spec of stmt.specifiers) {
      if (spec.type === 'ImportDefaultSpecifier') {
        map.set(spec.local.name, { source, imported: 'default' });
      } else if (spec.type === 'ImportNamespaceSpecifier') {
        map.set(spec.local.name, { source, imported: '*' });
      } else if (spec.type === 'ImportSpecifier') {
        const imported = spec.imported.name || spec.imported.value;
        map.set(spec.local.name, { source, imported });
      }
    }
  }
  return map;
}

/**
 * 是否 export * from '...'（转发），返回其来源说明符。
 * @param {Node} program
 * @returns {{ source: string, exported: string | null }[]}
 */
function buildReExports(program) {
  /** @type {{ source: string, exported: string | null }[]} */
  const out = [];
  for (const stmt of program.body) {
    if (stmt.type !== 'ExportAllDeclaration') continue;
    out.push({ source: stmt.source.value, exported: null });
  }
  return out;
}

/**
 * 取调用表达式的第 i 个参数（去掉 ts 断言包装），并展开其函数体返回表达式。
 * 用于 `defineAsyncComponent(() => import('x'))` 之类包装函数。
 * @param {Node} node CallExpression
 * @param {number} index
 * @returns {Node | null}
 */
function unwrapArgs(node, index = 0) {
  if (!node || node.type !== 'CallExpression') return null;
  const arg = node.arguments[index];
  if (!arg) return null;
  return unwrapReturn(arg);
}

module.exports = {
  unwrapExpr,
  unwrapReturn,
  getProp,
  getPropValue,
  getStringValue,
  unwrapArgs,
  evalString,
  resolveToArray,
  looksLikeRouteArray,
  buildBindings,
  buildExportMap,
  buildImportMap,
  buildImportRecords,
  buildReExports,
};
