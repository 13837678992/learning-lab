'use strict';

const path = require('path');
const fs = require('fs');
const { buildPinyin } = require('./PinyinIndexer');

/** @typedef {import('../types').RouteRecord} RouteRecord */

/**
 * 生成一个 RouteRecord 的倒排 token 集合（全小写、去空）。
 * 覆盖：中文标题、全拼、首字母、逐音节、文件名、路由 path 段、相对路径段、
 * 组件说明符、菜单层级（trail）、菜单 URL、菜单原始标题别名。
 * @param {any} r
 * @returns {string[]}
 */
function buildKeywords(r) {
  /** @type {Set<string>} */
  const set = new Set();
  const add = (/** @type {string} */ s) => {
    if (s) set.add(String(s).toLowerCase());
  };

  add(r.title);
  add(r.fullPinyin);
  add(r.initials);
  (r.syllables || []).forEach(add);
  add(r.fileName);
  (r.routePath || '').split('/').filter(Boolean).forEach(add);
  (r.relativeFile || '').split(/[\\/]/).filter(Boolean).forEach(add);
  add(r.component);
  if (r.menuTrail) r.menuTrail.split('/').forEach((/** @type {string} */ s) => add(s.trim()));
  if (r.menuUrl) add(r.menuUrl);
  if (Array.isArray(r.altTitles)) r.altTitles.forEach(add);

  set.delete('');
  return [...set];
}

/**
 * 由「已解析的路由数据」组装完整 RouteRecord。
 *
 * id 综合：projectRoot + sourceFile + line + routePath + absoluteFile，
 * 不只依赖标题，避免同名中文标题被误判为重复。
 *
 * @param {object} input
 * @param {string} [input.title]
 * @param {string} [input.routePath]
 * @param {string} [input.component]
 * @param {string} input.absoluteFile
 * @param {string} input.routerFile
 * @param {string} [input.projectRoot]
 * @param {string} [input.sourceFile] 路由定义所在文件（默认 = routerFile）
 * @param {number} [input.line] 路由定义行号
 * @param {string} [input.jumpType]
 * @param {string} [input.source]
 * @param {string[]} [input.menuTrail]
 * @param {string} [input.menuUrl]
 * @param {string} [input.menuId]
 * @param {string[]} [input.altTitles]
 * @returns {RouteRecord}
 */
function buildRecord(input) {
  const {
    title = '',
    routePath = '',
    component = '',
    absoluteFile,
    routerFile,
    projectRoot,
    sourceFile,
    line = 0,
    jumpType = 'component',
    source = 'static',
    menuTrail,
    menuUrl,
    menuId,
    altTitles,
  } = input;

  const definitionFile = sourceFile || routerFile;
  const relativeFile = projectRoot
    ? path.relative(projectRoot, absoluteFile)
    : absoluteFile;
  const fileName = path.basename(absoluteFile, path.extname(absoluteFile));
  const { fullPinyin, initials, syllables } = buildPinyin(title);

  let mtime;
  try {
    mtime = fs.statSync(absoluteFile).mtimeMs || 0;
  } catch {
    mtime = 0;
  }

  const base = {
    title,
    routePath,
    component,
    absoluteFile,
    relativeFile,
    routerFile,
    sourceFile: definitionFile,
    projectRoot: projectRoot || '',
    line,
    fileName,
    fullPinyin,
    initials,
    jumpType,
    source,
    ...(menuTrail ? { menuTrail } : {}),
    ...(menuUrl ? { menuUrl } : {}),
    ...(menuId ? { menuId } : {}),
    ...(Array.isArray(altTitles) && altTitles.length ? { altTitles } : {}),
  };
  const keywords = buildKeywords({ ...base, syllables });
  const id = `${projectRoot || ''}::${definitionFile}::${line}::${routePath}::${absoluteFile}`;

  // @ts-ignore 额外字段（sourceFile/line/jumpType/source 等）由 types.d.ts 的 RouteRecord 声明
  return { id, ...base, keywords, mtime };
}

module.exports = { buildRecord, buildKeywords };
