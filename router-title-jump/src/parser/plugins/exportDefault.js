'use strict';

const {
  unwrapExpr,
  resolveToArray,
  looksLikeRouteArray,
} = require('../nodeUtils');

/**
 * 是否为 `module.exports` 成员表达式。
 * @param {any} node
 * @returns {boolean}
 */
function isModuleExports(node) {
  return (
    node.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'module' &&
    node.property.type === 'Identifier' &&
    node.property.name === 'exports'
  );
}

/**
 * 导出型路由插件：识别与框架无关的多种导出/声明方式——
 *   ① export default [...] / export default routesIdent / export default { routes: [...] }
 *   ② module.exports = [...]
 *   ③ export const <任意名称> = [...]（需具备路由特征，避免误识别普通数据）
 *   ④ export { routeList } / export { routeList as default }
 *   ⑤ const routeList = [...]（顶层数组声明 + 由容器/导入引用时才生效）
 */
module.exports = {
  name: 'exportDefault',
  /**
   * @param {any} node
   * @param {any} ctx
   */
  visit(node, ctx) {
    if (node.type === 'ExportDefaultDeclaration') {
      const arr = resolveToArray(node.declaration, ctx.bindings);
      // export default 上下文明确：数组（含纯展开）都接受。
      if (arr) ctx.containers.push(arr);
      // `export default importedRoutes`：交给 parseRoutes 阶段按应解析 import 列表
      else if (node.declaration && node.declaration.type === 'Identifier') {
        ctx.containers.push(unwrapExpr(node.declaration));
      }
      return;
    }
    if (node.type === 'AssignmentExpression' && isModuleExports(node.left)) {
      const arr = resolveToArray(node.right, ctx.bindings);
      if (arr) ctx.containers.push(arr);
      return;
    }
    if (
      node.type === 'ExportNamedDeclaration' &&
      node.declaration &&
      node.declaration.type === 'VariableDeclaration'
    ) {
      for (const d of node.declaration.declarations) {
        if (d.id.type !== 'Identifier' || !d.init) continue;
        const expr = unwrapExpr(d.init);
        if (!expr || expr.type !== 'ArrayExpression') continue;
        // 名为 routes 的直接接受；其它任意名称需具备路由特征，避免误识别业务数组。
        if (d.id.name === 'routes' || looksLikeRouteArray(expr)) ctx.containers.push(expr);
      }
      return;
    }
    if (node.type === 'ExportNamedDeclaration' && node.source == null) {
      for (const spec of node.specifiers || []) {
        if (spec.type !== 'ExportSpecifier') continue;
        const local = spec.local && (spec.local.name || spec.local.value);
        if (!local) continue;
        const init = ctx.bindings.get(local);
        if (init && init.type === 'ArrayExpression' && looksLikeRouteArray(init)) {
          ctx.containers.push(init);
        }
      }
    }
  },
};
