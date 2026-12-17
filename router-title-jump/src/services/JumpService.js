'use strict';

const vscode = require('vscode');

/**
 * 跳转服务：在编辑器中打开目标文件，可选定位到行。
 * @param {string} absoluteFile
 * @param {number} [line] 1-based 行号
 * @returns {Promise<void>}
 */
async function openFile(absoluteFile, line) {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(absoluteFile));
  /** @type {vscode.TextDocumentShowOptions} */
  const options = {
    viewColumn: vscode.ViewColumn.Active,
    preview: false,
  };
  if (line && line > 0) {
    const pos = new vscode.Position(Math.max(0, line - 1), 0);
    options.selection = new vscode.Range(pos, pos);
  }
  const editor = await vscode.window.showTextDocument(document, options);
  if (line && line > 0) {
    const pos = new vscode.Position(Math.max(0, line - 1), 0);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  }
}

module.exports = { openFile };
