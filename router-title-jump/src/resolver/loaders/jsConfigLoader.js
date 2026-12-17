'use strict';

const path = require('path');
const fs = require('fs');
const { parse, traverse } = require('../../parser/ast');
const { unwrapExpr, getStringValue, getPropValue } = require('../../parser/nodeUtils');
const { evalStaticPath, collectTopBindings } = require('../staticEval');
const logger = require('../../utils/logger');

/** @typedef {import('../../types').AliasRule} AliasRule */

/**
 * @param {string} alias
 * @returns {string}
 */
function normalizePrefix(alias) {
  return alias.replace(/[\\/]\*$/, '').replace(/[\\/]$/, '');
}

/**
 * @param {any} value
 * @param {string} baseDir
 * @param {string} source
 * @param {AliasRule[]} out
 * @param {Map<string, any>} bindings
 */
function collectAlias(value, baseDir, source, out, bindings) {
  if (!value) return;

  // 形态一：对象 { '@': path.resolve(__dirname, 'src') }
  if (value.type === 'ObjectExpression') {
    for (const prop of value.properties) {
      if ((prop.type !== 'ObjectProperty' && prop.type !== 'Property') || prop.computed) continue;
      const key = prop.key;
      const alias =
        key.type === 'StringLiteral' ? key.value : key.type === 'Identifier' ? key.name : null;
      if (!alias) continue;
      const targetDir = evalStaticPath(prop.value, baseDir, bindings);
      if (targetDir) out.push({ prefix: normalizePrefix(alias), targetDir, source });
    }
    return;
  }

  // 形态二（vite 数组）：[{ find: '@', replacement: path.resolve(...) }]
  if (value.type === 'ArrayExpression') {
    for (const el of value.elements) {
      const obj = unwrapExpr(el);
      if (!obj || obj.type !== 'ObjectExpression') continue;
      const find = getStringValue(getPropValue(obj, 'find'));
      const replacement = evalStaticPath(getPropValue(obj, 'replacement'), baseDir, bindings);
      if (find && replacement) {
        out.push({ prefix: normalizePrefix(find), targetDir: replacement, source });
      }
    }
  }
}

/**
 * 从任意 JS/TS 配置（vite / webpack / vue.config）静态提取别名：
 * - 任何 key 为 `alias` 的对象属性（resolve.alias / configureWebpack.resolve.alias），对象或数组形式；
 * - `chainWebpack(cfg => cfg.resolve.alias.set('@x', path.resolve(...)))` 静态 `.set()`；
 * - `chainWebpack` 内的 `config.resolve.alias = { ... }`。
 *
 * @param {string} filePath
 * @returns {AliasRule[]}
 */
function loadJsConfigAliases(filePath) {
  let code;
  try {
    code = fs.readFileSync(filePath, 'utf8');
  } catch {
    return [];
  }

  let ast;
  try {
    ast = parse(code);
  } catch (err) {
    logger.error(`别名配置解析失败 ${filePath}`, err);
    return [];
  }

  const baseDir = path.dirname(filePath);
  const bindings = collectTopBindings(ast.program);
  /** @type {AliasRule[]} */
  const rules = [];

  try {
    traverse(ast, {
      enter(/** @type {any} */ p) {
        const node = p.node;
        if ((node.type === 'ObjectProperty' || node.type === 'Property') && !node.computed) {
          const key = node.key;
          const keyName =
            key.type === 'Identifier' ? key.name : key.type === 'StringLiteral' ? key.value : null;
          if (keyName === 'alias') {
            collectAlias(unwrapExpr(node.value), baseDir, filePath, rules, bindings);
          }
        }
        // chainWebpack: cfg.resolve.alias.set('@views', path.resolve(...))
        if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
          const prop = node.callee.property;
          const callee = node.callee;
          if (prop && prop.type === 'Identifier' && prop.name === 'set') {
            const obj = callee.object;
            const isAliasMember =
              obj && obj.type === 'MemberExpression' && obj.property.type === 'Identifier' && obj.property.name === 'alias';
            if (isAliasMember) {
              const alias = getStringValue(node.arguments[0]);
              const targetDir = evalStaticPath(node.arguments[1], baseDir, bindings);
              if (alias && targetDir) {
                rules.push({ prefix: normalizePrefix(alias), targetDir, source: filePath });
              }
            }
          }
        }
      },
    });
  } catch (err) {
    logger.error(`别名配置遍历失败 ${filePath}`, err);
  }

  return rules;
}

module.exports = { loadJsConfigAliases };
