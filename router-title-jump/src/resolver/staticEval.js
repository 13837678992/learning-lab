'use strict';

const path = require('path');
const { unwrapExpr, evalString } = require('../parser/nodeUtils');

/**
 * 静态求值「路径表达式」→ 绝对路径；无法静态确定时返回 null。
 *
 * 不执行配置文件；对 AST 做静态求值，支持顶层常量引用与字符串拼接。
 *
 * @typedef {any} Node
 */

/**
 * 收集模块顶层常量绑定（name -> init），用于解析别名值里的常量引用。
 * @param {Node} program
 * @returns {Map<string, Node>}
 */
function collectTopBindings(program) {
  const map = new Map();
  if (!program) return map;
  for (const stmt of program.body) {
    if (stmt.type === 'VariableDeclaration') {
      for (const d of stmt.declarations) {
        if (d.id.type === 'Identifier' && d.init) map.set(d.id.name, unwrapExpr(d.init));
      }
    } else if (stmt.type === 'ExportNamedDeclaration' && stmt.declaration && stmt.declaration.type === 'VariableDeclaration') {
      for (const d of stmt.declaration.declarations) {
        if (d.id.type === 'Identifier' && d.init) map.set(d.id.name, unwrapExpr(d.init));
      }
    }
  }
  return map;
}

/**
 * @param {Node} callee
 * @returns {string | null}
 */
function calleeName(callee) {
  if (!callee) return null;
  if (callee.type === 'Identifier') return callee.name;
  if (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    callee.property.type === 'Identifier'
  ) {
    return `${callee.object.name}.${callee.property.name}`;
  }
  return null;
}

/**
 * @param {Node} node
 * @param {string} baseDir
 * @param {Map<string, Node>} [bindings]
 * @param {Set<string>} [seen]
 * @returns {string | null}
 */
/**
 * @param {Node} node
 * @param {string} baseDir
 * @param {Map<string, Node>} bindings
 * @param {Set<string>} seen
 * @returns {string | null}
 */
function evalPiece(node, baseDir, bindings, seen = new Set()) {
  const n = unwrapExpr(node);
  if (!n) return null;
  if (n.type === 'Identifier' && n.name === '__dirname') return baseDir;
  if (n.type === 'Identifier' && bindings && bindings.has(n.name)) {
    if (seen.has(n.name)) return null;
    const next = new Set(seen);
    next.add(n.name);
    const init = bindings.get(n.name);
    if (init) return evalPiece(init, baseDir, bindings, next);
  }
  const str = evalString(n, bindings, new Set(seen));
  if (str != null) return str;
  if (n.type === 'CallExpression') return evalCall(n, baseDir, bindings, seen);
  return null;
}

/**
 * @param {Node} node
 * @param {string} baseDir
 * @param {Map<string, Node>} bindings
 * @param {Set<string>} seen
 * @returns {string | null}
 */
function evalNewUrl(node, baseDir, bindings, seen) {
  const n = unwrapExpr(node);
  if (n && n.type === 'NewExpression' && n.callee.type === 'Identifier' && n.callee.name === 'URL') {
    const rel = evalString(n.arguments[0], bindings, seen);
    if (rel != null) return path.resolve(baseDir, rel);
  }
  return null;
}

/**
 * @param {Node} node
 * @param {string} baseDir
 * @param {Map<string, Node>} bindings
 * @param {Set<string>} seen
 * @returns {string | null}
 */
function evalCall(node, baseDir, bindings, seen) {
  const name = calleeName(node.callee);
  const args = node.arguments;

  if (name === 'path.resolve' || name === 'resolve' || name === 'path.join' || name === 'join') {
    const pieces = [];
    for (const arg of args) {
      const piece = evalPiece(arg, baseDir, bindings, seen);
      if (piece == null) return null;
      pieces.push(piece);
    }
    return path.resolve(baseDir, ...pieces);
  }

  if (name === 'path.dirname' || name === 'dirname') {
    const piece = evalPiece(args[0], baseDir, bindings, seen);
    return piece == null ? null : path.dirname(path.resolve(baseDir, piece));
  }

  if (name === 'fileURLToPath') {
    return evalNewUrl(args[0], baseDir, bindings, seen);
  }

  return null;
}

/**
 * 顶层入口：把别名目标表达式求值成绝对路径。
 * @param {Node} node
 * @param {string} baseDir
 * @param {Map<string, Node>} [bindings]
 * @returns {string | null}
 */
/**
 * @param {Node} node
 * @param {string} baseDir
 * @param {Map<string, Node>} [bindings]
 * @returns {string | null}
 */
function evalStaticPath(node, baseDir, bindings = new Map()) {
  const n = unwrapExpr(node);
  if (!n) return null;

  // 常量标识符：解析其初始值。
  if (n.type === 'Identifier' && n.name !== '__dirname') {
    const init = bindings.get(n.name);
    if (init) return evalStaticPath(init, baseDir, bindings);
  }

  const str = evalString(n, bindings);
  if (str != null) return path.resolve(baseDir, str);

  if (n.type === 'Identifier' && n.name === '__dirname') return baseDir;
  if (n.type === 'CallExpression') return evalCall(n, baseDir, bindings, new Set());
  if (n.type === 'NewExpression') return evalNewUrl(n, baseDir, bindings, new Set());
  // 字符串拼接（常量 + 字面量）：先拼成完整字符串，再按 baseDir 解析。
  if (n.type === 'BinaryExpression' && n.operator === '+') {
    let joined = '';
    const flat = flattenConcat(n);
    for (const p of flat) {
      const piece = evalPiece(p, baseDir, bindings);
      if (piece == null) return null;
      joined += piece;
    }
    return path.resolve(baseDir, joined);
  }
  return null;
}

/** 展平 a + b + c。 */
/**
 * @param {Node} node
 * @param {Node[]} [out]
 * @returns {Node[]}
 */
function flattenConcat(node, out = []) {
  const n = unwrapExpr(node);
  if (!n) return out;
  if (n.type === 'BinaryExpression' && n.operator === '+') {
    flattenConcat(n.left, out);
    flattenConcat(n.right, out);
  } else {
    out.push(n);
  }
  return out;
}

module.exports = { evalStaticPath, collectTopBindings };
