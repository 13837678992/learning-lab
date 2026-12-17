'use strict';

const { unwrapExpr, unwrapReturn, getStringValue, unwrapArgs } = require('../nodeUtils');

/** @typedef {any} Node */

/**
 * 组件解析策略集（ImportParser / RequireParser / StringParser / AsyncComponent）。
 * 每个策略：给定「已展开箭头/函数体后的表达式」，尝试解出原始 import 说明符。
 */

/**
 * ① 懒加载 import()。babel 8 中动态 import 是 ImportExpression（.source）。
 * @param {Node} node
 * @returns {string | null}
 */
function importStrategy(node) {
  if (node && node.type === 'ImportExpression') {
    return getStringValue(node.source);
  }
  return null;
}

/**
 * ② require：Vue2 异步组件 `resolve => require(['x'], resolve)` 或 `require('x')`，
 *    以及 `require.ensure(['x'], ...)`。
 * @param {Node} node
 * @returns {string | null}
 */
function requireStrategy(node) {
  if (!node || node.type !== 'CallExpression') return null;
  const callee = node.callee;
  if (!callee) return null;

  // require('x') / require(['x'], cb)
  if (callee.type === 'Identifier' && callee.name === 'require') {
    const arg0 = node.arguments[0];
    if (!arg0) return null;
    if (arg0.type === 'ArrayExpression') {
      const first = arg0.elements.find(
        (/** @type {any} */ el) => el && el.type === 'StringLiteral'
      );
      return first ? first.value : null;
    }
    return getStringValue(arg0);
  }

  // require.ensure(['x'], cb)
  if (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'require' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'ensure'
  ) {
    const arg0 = node.arguments[0];
    if (!arg0) return null;
    if (arg0.type === 'ArrayExpression') {
      const first = arg0.elements.find(
        (/** @type {any} */ el) => el && el.type === 'StringLiteral'
      );
      return first ? first.value : null;
    }
    return getStringValue(arg0);
  }
  return null;
}

/**
 * ③ 直接字符串：`component: 'Foo'`。
 * @param {Node} node
 * @returns {string | null}
 */
function stringStrategy(node) {
  return getStringValue(node);
}

/**
 * ④ defineAsyncComponent(() => import('x')) / asyncComponent(() => import('x'))。
 *    通过 unwrapArgs 取出被包装的箭头/函数，交给后续策略。
 * @param {Node} node
 * @returns {Node | null}
 */
function unwrapAsyncWrapper(node) {
  if (!node || node.type !== 'CallExpression') return null;
  const inner = unwrapArgs(node, 0);
  if (!inner) return null;
  return unwrapReturn(inner);
}

/** @type {((node: Node) => string | null)[]} */
const STRATEGIES = [importStrategy, requireStrategy, stringStrategy];

/**
 * 从 component 属性值解出原始 import 说明符。
 * 返回：{ request, reason? } 或 null。
 *
 * @param {Node} value component 属性的值
 * @param {any} ctx
 * @param {Set<string>} [seen]
 * @returns {{ request: string, reason?: string } | null}
 */
function extractComponent(value, ctx, seen = new Set()) {
  let node = unwrapExpr(value);
  if (!node) return null;

  // 解包 defineAsyncComponent(() => import('x'))
  if (node.type === 'CallExpression') {
    const inner = unwrapAsyncWrapper(node);
    if (inner) {
      node = inner;
    } else {
      // require.ensure / require 等也在 STRATEGIES 中处理
      for (const strategy of STRATEGIES) {
        const hit = strategy(node);
        if (hit) return { request: hit };
      }
      return { request: '', reason: `unsupported-call:${calleeName(node.callee)}` };
    }
  }

  // 箭头/函数 → 返回表达式，再逐个策略尝试。
  const target = unwrapReturn(node);
  for (const strategy of STRATEGIES) {
    const hit = strategy(target);
    if (hit) return { request: hit };
  }

  // 标识符：静态 import 的组件，或本地绑定。
  if (target && target.type === 'Identifier') {
    const fromImport = ctx.importMap.get(target.name);
    if (fromImport) return { request: fromImport };
    if (seen.has(target.name)) return null;
    seen.add(target.name);
    const init = ctx.bindings.get(target.name);
    if (init) return extractComponent(init, ctx, seen);
    return { request: '', reason: `unresolved-component:${target.name}` };
  }

  // 三元表达式：两个分支都能求出同一说明符才采用，否则记为动态。
  if (target && target.type === 'ConditionalExpression') {
    const a = extractComponent(target.consequent, ctx, seen);
    const b = extractComponent(target.alternate, ctx, seen);
    if (a && b && a.request && a.request === b.request) return a;
    return { request: '', reason: 'dynamic-conditional' };
  }

  // 无法静态求值（动态拼接/模板插值等）。
  const reason = target ? `dynamic-component:${target.type}` : 'empty-component';
  return { request: '', reason };
}

/**
 * @param {any} callee
 * @returns {string}
 */
function calleeName(callee) {
  if (!callee) return 'unknown';
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier') {
    return callee.property.name;
  }
  return callee.type;
}

module.exports = { extractComponent, STRATEGIES };
