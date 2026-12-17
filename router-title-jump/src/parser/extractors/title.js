'use strict';

const { getPropValue, evalString, unwrapExpr } = require('../nodeUtils');

// 默认标题字段优先级（meta.title 优先于顶层 title，与原实现一致）。
const DEFAULT_TITLE_FIELDS = ['meta.title', 'title'];

/**
 * 读取点路径（支持 `meta.title`、`a.b.c`）。
 * @param {any} objExpr
 * @param {string} fieldPath
 * @param {any} bindings
 * @returns {any}
 */
function getByFieldPath(objExpr, fieldPath, bindings) {
  const parts = String(fieldPath).split('.').filter(Boolean);
  let cur = objExpr;
  for (const part of parts) {
    if (!cur) return null;
    if (cur.type === 'Identifier') {
      cur = bindings.get(cur.name) || null;
      if (!cur) return null;
    }
    cur = getPropValue(cur, part);
  }
  return cur;
}

/**
 * 是否像 i18n 翻译 key：点分标识符、不含空白 / 中文 / 斜杠。
 * 例：`menu.user`、`route.home` → true；`用户管理`、`User Management`、`/home` → false。
 * @param {string} value
 * @returns {boolean}
 */
function looksLikeI18nKey(value) {
  if (!value || /\s/.test(value) || /[\u4e00-\u9fff]/.test(value)) return false;
  return /^[A-Za-z_][\w-]*(\.[A-Za-z_][\w-]*)+$/.test(value);
}

/**
 * 标题提取器。
 * 默认顺序：meta.title → title（保持原实现优先级）；可配置 titleFields 覆盖。
 * 支持静态字符串、无插值模板串、模板简单插值、字符串拼接、同文件顶层字符串常量。
 * 不执行任何代码：`t('menu.user')` 不会被视为标题。
 *
 * 返回值：{ title } 或 { title: '', reason }。
 *
 * @param {any} objExpr 路由对象
 * @param {any} ctx
 * @returns {{ title: string, reason?: string }}
 */
function extractTitle(objExpr, ctx) {
  const fields =
    Array.isArray(ctx.titleFields) && ctx.titleFields.length > 0
      ? ctx.titleFields
      : DEFAULT_TITLE_FIELDS;

  /** @type {string | null} */
  let unresolvedReason = null;

  for (const field of fields) {
    const node = getByFieldPath(objExpr, field, ctx.bindings);
    if (!node) continue;

    const value = evalString(node, ctx.bindings);
    if (value) {
      if (looksLikeI18nKey(value)) {
        // 形如 `menu.user` / `route.home` 的点分字符串通常是 i18n key。
        // 不执行翻译函数、不把 key 当成中文标题；记录原因供诊断。
        unresolvedReason = `i18n-key-suspected:${field}`;
        continue;
      }
      return { title: value };
    }

    // 记录未解析原因（不中断后续字段回退）
    if (!unresolvedReason) {
      const raw = unwrapExpr(node);
      if (raw && raw.type === 'CallExpression') unresolvedReason = `dynamic-field:${field}`;
      else if (raw && raw.type === 'Identifier') unresolvedReason = `identifier-field:${field}`;
      else if (raw && raw.type === 'TemplateLiteral') unresolvedReason = `template-field:${field}`;
      else if (raw && raw.type === 'BinaryExpression') unresolvedReason = `concat-field:${field}`;
    }
  }

  // 可选回退字段（仅当显式配置时启用，避免把技术性 name 误当标题）。
  const fallback = ctx.titleFallback;
  if (Array.isArray(fallback) && fallback.length > 0) {
    for (const field of fallback) {
      const node = getByFieldPath(objExpr, field, ctx.bindings);
      if (!node) continue;
      const value = evalString(node, ctx.bindings);
      if (value) return { title: value };
    }
  }

  return { title: '', reason: unresolvedReason || 'empty-title' };
}

module.exports = { extractTitle, DEFAULT_TITLE_FIELDS, getByFieldPath, looksLikeI18nKey };
