'use strict';

/**
 * 合并静态路由与外部菜单索引（hybrid 模式）。
 *
 * 合并条件（全部满足才合并）：
 * - 同项目根（projectRoot）
 * - 规范化 URL / routePath 相同（非空）
 * - 组件文件相同（都是真实解析出的组件文件）
 *
 * 合并后：
 * - source = 'merged'
 * - 优先保留静态记录的组件路径与 routePath；标题保留静态 title 为主，
 *   外部菜单标题进入 altTitles（搜索可命中不同标题）
 * - jumpType 以组件解析成功为准
 *
 * 不按标题去重；不同 URL / 不同组件 / 不同项目的同名菜单全部保留。
 *
 * @param {any[]} staticRecords
 * @param {any[]} menuRecords
 * @returns {{ records: any[], stats: any }}
 */
function mergeRecords(staticRecords, menuRecords) {
  /** @param {any} p */
  const normalize = (p) => {
    let v = String(p || '').trim();
    if (!v) return '';
    if (!v.startsWith('/')) v = `/${v}`;
    v = v.replace(/\/+$/, '') || '/';
    // 去掉 query/hash
    v = v.split('?')[0].split('#')[0];
    return v;
  };

  const stats = {
    staticCount: staticRecords.length,
    menuCount: menuRecords.length,
    mergedCount: 0,
    staticKept: 0,
    menuKept: 0,
  };

  const result = [];
  const menuMergedInto = new Map(); // menu record index -> static record

  // 建静态索引：projectRoot::normalizedPath::componentFile
  const staticMap = new Map();
  staticRecords.forEach((/** @type {any} */ rec, /** @type {number} */ i) => {
    if (rec.jumpType !== 'component' || !rec.routePath) return;
    const key = `${rec.projectRoot || ''}::${normalize(rec.routePath)}::${rec.absoluteFile}`;
    let list = staticMap.get(key);
    if (!list) {
      list = [];
      staticMap.set(key, list);
    }
    list.push(i);
  });

  const mergedStaticIndices = new Set();

  for (const menu of menuRecords) {
    const normPath = normalize(menu.menuUrlNormalized || menu.routePath || '');
    if (!normPath || menu.jumpType !== 'component') {
      result.push(menu);
      stats.menuKept += 1;
      continue;
    }
    const key = `${menu.projectRoot || ''}::${normPath}::${menu.absoluteFile}`;
    const hits = staticMap.get(key);
    if (!hits || hits.length === 0) {
      result.push(menu);
      stats.menuKept += 1;
      continue;
    }

    // 合并到第一个未合并的静态记录
    const staticIdx = hits.find((/** @type {number} */ i) => !mergedStaticIndices.has(i));
    if (staticIdx == null) {
      result.push(menu);
      stats.menuKept += 1;
      continue;
    }
    mergedStaticIndices.add(staticIdx);
    const st = staticRecords[staticIdx];
    const alt = new Set([...(st.altTitles || []), ...(menu.altTitles || [])]);
    if (menu.title && menu.title !== st.title) alt.add(menu.title);
    if (st.title) alt.add(st.title);
    alt.delete(st.title);
    const merged = {
      ...st,
      source: 'merged',
      altTitles: [...alt],
      menuTrail: menu.menuTrail || '',
      menuUrl: menu.menuUrl || '',
      menuUrlRaw: menu.menuUrlRaw || '',
      menuUrlNormalized: menu.menuUrlNormalized || '',
      menuId: menu.menuId || st.menuId,
      componentStatus: menu.componentStatus || 'resolved',
      componentResolveVia: menu.componentResolveVia || st.componentResolveVia,
    };
    merged.keywords = [...new Set([...(st.keywords || []), ...(menu.keywords || []), st.title.toLowerCase(), (menu.title || '').toLowerCase()].filter(Boolean))];
    menuMergedInto.set(menu, merged);
    result.push(merged);
    stats.mergedCount += 1;
  }

  // 未合并的静态记录保留
  for (let i = 0; i < staticRecords.length; i++) {
    if (mergedStaticIndices.has(i)) continue;
    result.push(staticRecords[i]);
    stats.staticKept += 1;
  }

  // 重排：保持稳定顺序（静态在前，菜单合并/菜单在后已在 result 中）
  return { records: result, stats };
}

module.exports = { mergeRecords };
