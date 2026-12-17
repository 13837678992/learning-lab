'use strict';

/**
 * URL 规范化。
 * 支持：/a/b、a/b、/a/b/、#/a/b、/a/b?x=1、/a/b#h、http(s)://…、iframe 等。
 *
 * @param {string} raw
 * @param {string[]} [prefixes] 需要移除的微前端应用前缀（按完整路径边界匹配）
 * @returns {{ raw: string, path: string, normalized: string, query: string, hash: string, isExternal: boolean, externalKind: string | null }}
 */
function normalizeMenuUrl(raw, prefixes = []) {
  const original = String(raw == null ? '' : raw).trim();
  if (!original) {
    return { raw: '', path: '', normalized: '', query: '', hash: '', isExternal: false, externalKind: null };
  }

  let value = original;

  // 外部 HTTP(S) / 协议相对 / iframe / 其他协议
  if (/^https?:\/\//i.test(value)) {
    return { raw: original, path: '', normalized: '', query: '', hash: '', isExternal: true, externalKind: 'http' };
  }
  if (value.startsWith('//')) {
    return { raw: original, path: '', normalized: '', query: '', hash: '', isExternal: true, externalKind: 'http' };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !value.startsWith('#/')) {
    return { raw: original, path: '', normalized: '', query: '', hash: '', isExternal: true, externalKind: 'other-protocol' };
  }
  if (/^javascript:/i.test(value)) {
    return { raw: original, path: '', normalized: '', query: '', hash: '', isExternal: true, externalKind: 'javascript' };
  }

  // hash 路由：#/system/user 或 /frame#/system/user
  let hash = '';
  const hashIdx = value.indexOf('#');
  if (hashIdx >= 0) {
    hash = value.slice(hashIdx);
    const after = value.slice(hashIdx + 1);
    if (after.startsWith('/')) value = after; // hash 路由主体
    else value = value.slice(0, hashIdx);
  }

  // query
  let query = '';
  const qIdx = value.indexOf('?');
  if (qIdx >= 0) {
    query = value.slice(qIdx);
    value = value.slice(0, qIdx);
  }

  // 去掉尾斜杠
  value = value.replace(/\/+$/, '');
  if (!value.startsWith('/')) value = `/${value}`;

  // 应用前缀移除（按完整路径边界：/prefix 或 /prefix/... 才算）
  let stripped = value;
  for (const prefixRaw of prefixes || []) {
    const prefix = String(prefixRaw || '').trim().replace(/\/+$/, '');
    if (!prefix) continue;
    const p = prefix.startsWith('/') ? prefix : `/${prefix}`;
    if (stripped === p) {
      stripped = '/';
      break;
    }
    if (stripped.startsWith(`${p}/`)) {
      stripped = stripped.slice(p.length);
      break;
    }
  }
  if (stripped !== '/') stripped = stripped.replace(/\/+$/, '') || '/';

  const normalized = stripped.replace(/\/{2,}/g, '/');

  return {
    raw: original,
    path: value,
    normalized,
    query,
    hash,
    isExternal: false,
    externalKind: null,
  };
}

module.exports = { normalizeMenuUrl };
