'use strict';

/**
 * 轻量日志器（支持 INFO / WARN / ERROR / DEBUG 四个级别）。
 *
 * 解析器 / 索引 / 搜索是纯逻辑模块，不 import vscode；扩展激活时 setSink 注入 OutputChannel。
 * DEBUG 默认关闭，通过配置 routerJump.debug 开启；DEBUG 日志量较大，仅在开启时输出。
 */

/** @typedef {{ appendLine(line: string): void }} LogSink */

/** @type {LogSink | null} */
let sink = null;
let debugEnabled = false;

/**
 * 注入日志输出目标（通常是 vscode.OutputChannel）。
 * @param {LogSink | null} channel
 */
function setSink(channel) {
  sink = channel;
}

/**
 * 开关调试日志。
 * @param {boolean} enabled
 */
function setDebug(enabled) {
  debugEnabled = Boolean(enabled);
}

/** @returns {boolean} */
function isDebugEnabled() {
  return debugEnabled;
}

/**
 * @param {string} level
 * @param {string} category
 * @param {string} message
 */
function write(level, category, message) {
  const cat = category ? `[${category}]` : '';
  const line = `[router-jump][${level}]${cat} ${message}`;
  if (sink) sink.appendLine(line);
  else console.log(line);
}

/** @param {string} message @param {string} [category] */
function info(message, category = '') {
  write('INFO', category, message);
}

/** @param {string} message @param {string} [category] */
function warn(message, category = '') {
  write('WARN', category, message);
}

/** @param {string} message @param {unknown} [err] @param {string} [category] */
function error(message, err, category = '') {
  const detail = err ? ` — ${err instanceof Error ? err.message : String(err)}` : '';
  write('ERROR', category, `${message}${detail}`);
}

/** @param {string} message @param {string} [category] */
function debug(message, category = '') {
  if (debugEnabled) write('DEBUG', category, message);
}

/**
 * 带分类的统计日志（DEBUG 级别由调用方决定）。
 * @param {string} category
 * @param {string} message
 */
function stat(category, message) {
  if (debugEnabled) write('DEBUG', category, message);
}

/**
 * 计时辅助：返回一个「停止」函数，调用后返回经过的毫秒数并按需打调试日志。
 * @param {string} label
 * @returns {() => number}
 */
function startTimer(label) {
  const begin = process.hrtime.bigint();
  return () => {
    const ms = Number(process.hrtime.bigint() - begin) / 1e6;
    debug(`${label} took ${ms.toFixed(1)}ms`, 'PERF');
    return ms;
  };
}

module.exports = { setSink, setDebug, isDebugEnabled, info, warn, error, debug, stat, startTimer };
