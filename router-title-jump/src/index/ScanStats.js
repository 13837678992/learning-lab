'use strict';

/**
 * 扫描统计：所有计数来自真实执行过程，口径如下（按「路由对象」为单位）。
 *
 * - filesDiscovered: findRouterFiles 命中的路由文件数
 * - filesReadOk / filesReadFailed: 读取成功 / 失败
 * - filesParseOk / filesParseFailed: 语法解析成功 / 失败（parse 成功即计入 filesParseOk）
 * - rawRoutes: 解析出的路由对象总数（含无标题、含组件失败的）
 * - routesWithTitle / routesWithoutTitle: 有效标题 / 无标题
 * - componentResolved / componentFailed: 组件路径解析成功 / 失败
 * - normalEntries: 正常组件跳转记录数
 * - fallbackEntries: 降级到路由定义文件的记录数
 * - filteredEntries: 被过滤记录数（无标题且无组件）
 * - duplicateEntries: 去重丢弃数
 * - exactDuplicateEntries: 同一路由被重复引用（同 id）去重数
 * - titleDuplicateEntries: 同标题不同路由（保留），仅计数提示
 * - totalEntries: 最终入库数
 * - diagnostics: 失败/过滤原因 [{ file, line, title, component, stage, reason }]
 * - failureSummary: reason -> count
 * - parseFilesOk / parseFilesOkRate 由 filesParseOk 派生
 *
 * @returns {any}
 */
function mkStats() {
  return {
    filesDiscovered: 0,
    filesExcluded: 0,
    filesReadOk: 0,
    filesReadFailed: 0,
    filesParseOk: 0,
    filesParseFailed: 0,
    rawRoutes: 0,
    routesWithTitle: 0,
    routesWithoutTitle: 0,
    componentResolved: 0,
    componentFailed: 0,
    normalEntries: 0,
    fallbackEntries: 0,
    filteredEntries: 0,
    duplicateEntries: 0,
    exactDuplicateEntries: 0,
    titleDuplicateEntries: 0,
    totalEntries: 0,
    diagnostics: [],
    failureSummary: Object.create(null),
  };
}

/**
 * @param {any} stats
 * @param {string} reason
 */
function addFailure(stats, reason) {
  if (!reason) return;
  if (!stats.failureSummary) stats.failureSummary = Object.create(null);
  stats.failureSummary[reason] = (stats.failureSummary[reason] || 0) + 1;
}

module.exports = { mkStats, addFailure };
