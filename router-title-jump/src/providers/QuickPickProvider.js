'use strict';

const vscode = require('vscode');
const { search } = require('../search/SearchEngine');
const { openFile } = require('../services/JumpService');
const logger = require('../utils/logger');

/** @typedef {import('../types').RouteRecord} RouteRecord */
/** @typedef {InstanceType<typeof import('../index/RouterIndex').RouterIndex>} RouterIndex */
/** @typedef {vscode.QuickPickItem & { record: RouteRecord, buttons?: vscode.QuickInputButton[] }} RouteItem */

/**
 * 把记录转成 QuickPick 项。
 *
 * alwaysShow: true 关闭 VSCode 对 label 的内置过滤，由 SearchEngine 掌控候选与排序。
 * 降级记录（jumpType='router' 或 source='menu' 未定位组件）在 description/detail 标注状态。
 *
 * @param {RouteRecord[]} records
 * @returns {RouteItem[]}
 */
function toItems(records) {
  return records.map((r) => {
    const isFallback = r.jumpType === 'router' || r.componentStatus === 'missing' || r.componentStatus === 'conflict';
    const isExternal = r.componentStatus === 'external';
    let description = r.routePath || '';
    if (r.source === 'menu' || r.source === 'merged') {
      const trailPrefix = r.menuTrail ? `${r.menuTrail}  ` : '';
      description = `${trailPrefix}${r.menuUrlRaw || r.routePath || ''}`;
      if (isFallback) description += '  （组件未定位 · 跳转菜单/定义位置）';
      else if (isExternal) description += '  （外部地址）';
      else if (r.source === 'merged') description += '  （静态路由+菜单合并）';
    } else if (isFallback) {
      description = `${description}  （跳转路由定义）`;
    }

    let detail = r.relativeFile || r.absoluteFile;
    if (isFallback && r.source !== 'menu' && r.source !== 'merged') {
      detail = `${r.sourceFile ? r.sourceFile : r.relativeFile}${r.line ? `:${r.line}` : ''}`;
    } else if (r.source === 'menu' && isFallback) {
      detail = `${r.relativeFile || r.absoluteFile}${r.line ? `:${r.line}` : ''}`;
    }
    if (r.menuTrail && r.source === 'menu') {
      detail = `${r.menuTrail}  ·  ${detail}`;
    }

    return {
      label: r.title || r.fileName,
      description,
      detail,
      alwaysShow: true,
      record: r,
    };
  });
}

/**
 * 打开路由跳转 QuickPick。只读索引，绝不重新解析。
 * @param {RouterIndex} index
 */
function showRouteQuickPick(index) {
  if (index.size() === 0) {
    vscode.window.showWarningMessage(
      '未找到可跳转的路由页面。请确认 router 中有 title 与 component，或配置外部菜单文件。'
    );
    return;
  }

  const quickPick = /** @type {vscode.QuickPick<RouteItem>} */ (
    vscode.window.createQuickPick()
  );
  quickPick.placeholder = '输入 中文 / 拼音 / 首字母 / 路径 / 文件名 搜索页面';
  quickPick.matchOnDescription = false;
  quickPick.matchOnDetail = false;
  quickPick.items = toItems(search(index, ''));

  quickPick.onDidChangeValue((value) => {
    const stop = logger.startTimer('search');
    quickPick.items = toItems(search(index, value));
    stop();
  });

  quickPick.onDidAccept(async () => {
    const selected = quickPick.selectedItems[0];
    quickPick.hide();
    if (!selected) return;
    const rec = selected.record;
    // 外部地址菜单：不打开本地文件，改为复制 URL 提示。
    if (rec.componentStatus === 'external') {
      if (rec.menuUrlRaw) {
        await vscode.env.clipboard.writeText(rec.menuUrlRaw);
        vscode.window.showInformationMessage(`已复制外部地址：${rec.menuUrlRaw}`);
      }
      return;
    }
    try {
      await openFile(rec.absoluteFile, rec.jumpType === 'router' || rec.source === 'menu' ? rec.line : undefined);
    } catch (err) {
      logger.error(`打开失败 ${rec.absoluteFile}`, err);
      vscode.window.showErrorMessage('无法打开目标文件。');
    }
  });

  // 右键/按钮：复制原始菜单 URL（纯 UI 便利，不改变交互结构）。
  quickPick.onDidTriggerItemButton?.(async (e) => {
    if (e.item.record.menuUrlRaw) {
      await vscode.env.clipboard.writeText(e.item.record.menuUrlRaw);
      vscode.window.showInformationMessage('已复制菜单 URL');
    }
  });

  quickPick.onDidHide(() => quickPick.dispose());
  quickPick.show();
}

module.exports = { showRouteQuickPick, toItems };
