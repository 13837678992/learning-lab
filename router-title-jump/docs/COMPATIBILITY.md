# 兼容性说明（COMPATIBILITY）

本文档记录 router-title-jump **当前版本（1.1.0）实际实现**的支持范围与功能边界。
> 1.1.0 变更摘要：新增跨文件/数组展开/任意命名导出、组件解析失败降级、外部菜单模式、项目根多点识别、别名增强、诊断日志、手动刷新命令。下方标注「1.1.0」的条目为本次新增并已通过回归测试（`npm run check`，125 用例）。
所有结论均基于 `src/` 源码与 `node:test` 单元测试，以及不修改业务代码的临时复现脚本
（脚本放在系统临时目录，未纳入仓库）。

> 状态标记：**支持** / **有条件支持** / **不支持** / **尚未验证**。
> “不支持”分两类：**设计未覆盖**（实现里没有对应逻辑）与**实现缺陷**（按注释/意图本应支持但实际失效）。

---

## 1. 插件识别原理（一句话版）

插件**不做运行时分析**，只做“静态文件扫描 + AST 解析 + 文件系统存在性校验”：

1. 用 `routerJump.routerGlobs` 在**所有 workspace 文件夹**里 `findFiles` 出候选路由文件。
2. 对每个文件用 `@babel/parser` 解析（`sourceType: module`，启用 `jsx` + `typescript` 插件，`errorRecovery: true`）。
3. 只有命中以下**路由数组容器**的节点才会被展开成路由：
   - `createRouter({ routes })`（Vue Router 4 习惯）
   - `new Router({ routes })` / `new VueRouter({ routes })`（Vue Router 3 习惯）
   - `export default [...]` / `export default routesIdent` / `module.exports = [...]`
   - `export const routes = [...]`（**只认变量名恰好为 `routes`**）
4. 数组里的**对象字面量**才被当作路由；`path`/`title`/`meta`/`component`/`redirect` 从对象属性提取。
5. **关键硬门槛**：路由必须同时满足
   - 有可静态提取的 `component` 说明符；
   - 该说明符能**解析到磁盘上真实存在的文件**（相对路径 / 别名 / 补扩展名 / index）。
   否则这条路由在 `IndexBuilder.buildRecordsForFile` 里被**直接丢弃**（`src/index/IndexBuilder.js:31-37`）。
6. 通过门槛的路由进入 `RouterIndex`，参与搜索；跳转目标永远是**组件文件**（`absoluteFile`），
   不是路由定义文件。

由此可直接推出：**“扫描到 N 个文件，但路由数为 0”** 的根因一定落在第 3、4、5 步之一。

---

## 2. 完整执行链路与失败点

| 阶段 | 输入 | 输出 | 必要条件 | 依赖配置 | 失败情形 | 是否有日志 | 是否静默 | 源码位置 |
|---|---|---|---|---|---|---|---|---|
| 激活 | — | OutputChannel + 命令 + watcher | 命令被触发（`onCommand:router-jump.jumpByTitle`） | `activationEvents` | 未执行命令则不会激活 | 激活时 `info` | 否 | `src/extension.js:18-53`、`package.json:13-15` |
| 获取工作区/文件 | glob | `Uri[]` | 路由文件位于已打开的 workspace 文件夹内 | `routerJump.routerGlobs`、`routerJump.exclude` | 文件在 workspace 外、被 `files.exclude`/搜索排除、大小写不匹配 | 仅总数 `info` | 单个 glob 0 命中无日志 | `src/services/WorkspaceScanner.js:65-74` |
| 读文件 | 路径 | 源码字符串 | 文件可读 | — | `statSync`/`readFileSync` 异常 | **无** | **静默 return** | `WorkspaceScanner.js:80-98` |
| 语法解析 | 源码 | Babel AST | 语法能被 babel（jsx+ts，无 decorators）解析 | — | 语法错误且超出 `errorRecovery` 恢复能力（如装饰器） | `error: 解析失败 <file>` | 返回 `[]`，整文件失效 | `src/parser/RouterParser.js:77-85`、`src/parser/ast.js:23-33` |
| 识别路由容器 | AST | `ArrayExpression[]` | 命中 4 类容器写法 | — | 写法不在白名单（见 §4） | **无** | 静默 0 条 | `src/parser/plugins/*.js` |
| 展开路由对象 | 数组节点 | `RawRoute[]` | 元素为 `ObjectExpression`；`children` 可解析为数组 | — | 数组展开 `...`、工厂函数、跨文件 import、`addRoute` 等 | **无** | 静默跳过 | `RouterParser.js:36-75` |
| 标题提取 | 路由对象 | `title` 字符串 | `title` 或 `meta.title` 为字符串字面量/无插值模板串 | — | 变量引用、i18n key、模板插值 → 得到 `''`（不丢路由，但标题为空） | **无** | 静默空标题 | `src/parser/extractors/title.js:13-26` |
| 组件路径解析 | 说明符 | 绝对路径 | 相对路径/别名可解析，且文件存在（补 `.vue/.js/.ts/.jsx/.tsx` 与 `index.*`） | 别名配置（vite/webpack/vue/tsconfig/jsconfig）或 `@`/`~`→`src` 兜底 | 别名未识别、动态路径、文件不存在 → **整条路由被丢弃** | **无** | **静默丢弃** | `src/resolver/FileResolver.js`、`src/resolver/AliasResolver.js`、`IndexBuilder.js:31-37` |
| 建索引 | `RouteRecord[]` | 内存索引 | — | — | — | `debug`（默认关闭） | — | `src/index/RouterIndex.js`、`RecordBuilder.js` |
| 扫描汇总 | — | 日志 | — | — | — | `info: 扫描完成：X 条路由 / Y 个路由文件` | — | `WorkspaceScanner.js:54-62` |
| 展示/跳转 | 索引 | QuickPick → 打开组件 | 索引非空 | — | 索引为 0 时仅弹 warning | warning 弹窗 | — | `src/providers/QuickPickProvider.js` |

### 诊断字段现状（重要）

现有日志**只有**两类对排查有用：
- `扫描完成：X 条路由 / Y 个路由文件（Zms）`（`info`，始终输出到 “Router Jump” OutputChannel）
- `error: 解析失败 <file>` / `error: 遍历失败 <file>`（`error`）

**缺失**的计数：读取失败文件数、解析成功文件数、识别到的 `RawRoute` 数、有 title 的数量、
component 解析失败的数量、最终入库数。并且 `logger.debug`（含“索引 <file>: N 条”）**从未被开启**：
`setDebug()` 在源码里没有任何调用点（`src/utils/logger.js:31`、`src/extension.js` 无调用），
因此调试级日志在运行时永远不输出。这是“扫描到文件但路由为 0 却无从定位”的直接原因。

---

## 3. 项目技术栈兼容性

| 场景 | 支持状态 | 使用条件 | 限制 / 说明 | 源码依据 |
|---|---|---|---|---|
| Vue 2 + Vue Router 3 | **有条件支持** | 路由数组出现在 `new Router({routes})` / `new VueRouter({routes})` / `export default [...]` / `module.exports` / `export const routes` | 仅支持上述“容器”；`export const constantRoutes`、`export const asyncRoutes` 等**非 `routes` 命名**不会被识别（除非被 `routes: constantRoutes` 引用） | `plugins/vue2.js`、`plugins/exportDefault.js:44-53` |
| Vue 3 + Vue Router 4 | **有条件支持** | `createRouter({ routes })` 且 `routes` 为数组字面量或同文件顶层变量 | `routes: [...constantRoutes, ...asyncRoutes]` 展开写法**不支持**；`createRouter({ routes: constantRoutes })` 只认 `constantRoutes`，`asyncRoutes` 丢失 | `plugins/vue3.js`、`nodeUtils.js:120-135` |
| Vue CLI / Webpack 4 / Webpack 5 | **有条件支持** | 别名写在 `vue.config.js`（`configureWebpack.resolve.alias` 或 `resolve.alias` 对象字面量）、`webpack.config.js`、`webpack.common.js`、`build/webpack.base.conf.js`、`config/webpack.common.js` | `chainWebpack(cfg => cfg.resolve.alias.set('@x', ...))` 形式**不支持**；别名值若引用中间变量（`const srcDir = ...; '@': srcDir`）**求值失败**，该别名丢失（会退回 `@`/`~`→`src` 兜底，但自定义前缀丢失） | `AliasResolver.js:12-22`、`jsConfigLoader.js`、`staticEval.js` |
| Vite | **有条件支持** | `vite.config.js` / `vite.config.ts` / `vite.config.mjs`；别名值可静态求值（字符串、`path.resolve(__dirname, ...)`、`fileURLToPath(new URL(...))`、数组 `{find, replacement}` 形式） | **`vite.config.mts` / `.cts` 不在读取列表**（实际未读到）；别名值引用变量不支持 | `AliasResolver.js:12-22` |
| JavaScript | **支持** | — | — | `ast.js` |
| TypeScript | **有条件支持** | `.ts/.tsx` 路由文件、`as`/`satisfies`/类型注解 | 装饰器语法无法解析（未启用 `decorators` 插件） | `ast.js:29` |
| Nuxt | **不支持**（设计未覆盖） | — | 无 Nuxt 约定式路由（`pages/` 目录）解析插件；仅当存在显式 `createRouter` 风格文件时按普通文件处理 | `RouterParser.js:18-23` PLUGINS 列表 |
| React Router / 自定义路由框架 | **不支持**（设计未覆盖） | — | 仅当路由数据恰好是 `export default [...]` / `export const routes` 且对象字段为 `component` 时可被识别 | 同上 |
| 单体应用 | **支持** | 路由文件在 workspace 内且匹配 glob | — | `WorkspaceScanner.findRouterFiles` |
| 微前端（qiankun / single-spa） | **有条件支持** | 子应用以独立 workspace 文件夹打开，且路由文件在其根目录下 | 若在父目录打开多个子应用，需确认每个子应用都能被 glob 扫到，且每个子应用有自己的 `package.json`（否则项目根定位错误，见 §5） | `ProjectRootResolver.js:18-37` |
| Monorepo | **有条件支持** | 每个子包有自己的 `package.json` | `findProjectRoot` 从路由文件**向上找最近的 `package.json`**；若子包无 `package.json`，会落到 monorepo 根，别名配置（在子包 `vite.config.ts`）读不到；根级 `vite.config` 不会被读到（除非路由文件本身就在根下） | `ProjectRootResolver.js:18-37` |

> 判定原则：影响插件识别的是**路由数组容器写法**、**组件路径能否解析到真实文件**、**项目根/别名配置位置**，而不是框架名字本身。

---

## 4. 文件扫描边界

| 项目 | 实际行为 | 源码依据 |
|---|---|---|
| 默认扫描目录 | 由 glob 决定：`**/router/**`、`**/routers/**`、`**/src/router/**` | `ConfigService.js:6-10` |
| 默认文件类型 | `{js,ts,jsx,tsx}`（**不含 `.vue`、`.mjs`、`.cjs`**） | 同上 |
| 文件名/目录限制 | 文件名不要求包含 router/routes；但**路径必须落在名为 `router` 或 `routers` 的目录下**（含嵌套，如 `src/modules/user/router/index.js` 可命中 `**/router/**`） | glob 语义 |
| 根目录 `src/routes/index.js` | **不会被默认 glob 命中**（`routes` 目录不是默认目录，需改 `routerJump.routerGlobs`） | 同上 |
| `.gitignore` / `files.exclude` | 不影响：`findFiles` 只受 `exclude` 参数与 `search.exclude` 影响；默认 `exclude` 排除 `node_modules,dist,build,out,.git` | `WorkspaceScanner.js:67` |
| 嵌套路由模块 | 支持：`**/router/**` 匹配任意深度的 `router` 目录 | — |
| 多工作区 / 多根文件夹 | 支持：`vscode.workspace.findFiles` 默认遍历所有 workspace 文件夹 | `WorkspaceScanner.js:69` |
| 打开父级目录 | 有条件：只要路由文件在打开的文件夹内即可被扫到；但项目根按最近 `package.json` 判定 | `ProjectRootResolver.js` |
| 大小写 | 依赖操作系统文件系统；glob 大小写行为与 VS Code 一致；**macOS 默认大小写不敏感，Linux 敏感** | — |
| Windows 路径 | 解析层全部用 `path.resolve/join`；`findFiles` 返回的 `fsPath` 平台正确 | `FileResolver.js` |
| 扫描到错误目录的同名文件 | 可能：`**/router/**` 会命中任意层级的 `router` 目录（如 `node_modules` 已被排除，但 `mock/router/`、`test/router/` 可能被扫到） | — |

---

## 5. 路由语法兼容性

### 5.1 路由来源（容器）

| 写法 | 状态 | 说明 | 源码 |
|---|---|---|---|
| `createRouter({ routes: [...] })` | **支持** | 数组字面量或同文件顶层 `const routes` | `plugins/vue3.js` |
| `createRouter({ routes: routesVar })` | **支持** | 仅当 `routesVar` 在同文件顶层且是数组字面量（或含 `routes` 属性的对象） | `nodeUtils.resolveToArray` |
| `new Router({ routes })` / `new VueRouter({ routes })` | **支持** | 构造器名必须是 `Router` 或 `VueRouter` | `plugins/vue2.js:6` |
| `new Router({ mode, routes: constantRoutes })` | **支持** | 但只取 `constantRoutes`，同文件其它导出数组（如 `asyncRoutes`）不识别 | 实测 |
| `export default [...]` | **支持** | — | `plugins/exportDefault.js:33-38` |
| `export default routes` | **支持** | `routes` 为同文件顶层变量 | 同上 |
| `export default { routes: [...] }` | **支持** | `resolveToArray` 支持对象里的 `routes` 属性 | `nodeUtils.js:130-133` |
| `export default createRouter({...})` / `export default new Router({...})` | **支持** | 由 vue3/vue2 插件在 `CallExpression`/`NewExpression` 节点命中 | — |
| `module.exports = [...]` | **支持** | — | `exportDefault.js:39-43` |
| `export const routes = [...]` | **支持** | **变量名必须严格等于 `routes`** | `exportDefault.js:44-53` |
| `export const constantRoutes / asyncRoutes / businessRoutes / 任意名` | **支持（1.1.0，已验证）** | 数组需具备 path/component/children/meta 等路由特征（避免普通业务数组误识别） | `exportDefault.js`、`nodeUtils.looksLikeRouteArray`；tests/parser/router-compat.test.js |
| `export { routeList }` / `export { routeList as default }` | **支持（1.1.0，已验证）** | — | `nodeUtils.buildExportMap`；compat 测试 |
| `export default [...a, ...b]`（数组展开） | **支持（1.1.0，已验证）** | 同文件展开、跨文件展开均可 | `RouterParser.walkRoutes` 处理 SpreadElement；compat 测试 |
| `routes: [...constantRoutes, ...asyncRoutes]` | **支持（1.1.0，已验证）** | — | compat 测试 |
| 跨文件 `import userRoutes from './modules/user'` / `import { orderRoutes as o }` / `export { x } from './y'` / `export * from './y'` | **支持（1.1.0，已验证）** | 相对路径与别名均可；补 `.js/.ts`/index；深度上限 5；循环引用检测 | `RouterParser.resolveImportedArrays`；crossfile 测试 |
| `export const routes = defineRoutes([...])` / 工厂函数 / `createRouter({ routes: gen() })` | **不支持** | 不处理 `CallExpression` 返回值 | `nodeUtils.resolveToArray` |
| 多文件拆分（`routes/user.js` 导出的数组被 `index.js` 引用） | **支持（1.1.0，已验证）** | 支持默认/命名/重命名/再导出/命名空间 `r.default`；文件不存在/语法错误记录诊断并继续 | 同上 |
| `children` 嵌套 | **支持** | 递归，任意深度；`depth` 递增 | `RouterParser.js:60-63` |
| `router.addRoute({...})` | **不支持** | 无对应插件 | 实测 raw=0 |
| `require.context(...)` | **仅识别为 glob，不产出路由** | `kind: 'glob'` 记录被 `IndexBuilder` 跳过 | `plugins/moduleGlob.js`、`IndexBuilder.js:31` |
| `import.meta.glob(...)` | **仅识别为 glob，不产出路由** | 同上 | 同上 |
| 后端动态路由 / 权限路由（运行时生成） | **不支持** | 插件无运行时执行能力 | — |
| 配置文件生成路由 / 工厂函数 | **不支持** | 见上 | — |

### 5.2 解析器语法

| 项 | 状态 | 说明 |
|---|---|---|
| ESM / CommonJS | **支持** | `sourceType: module` + `allowReturnOutsideFunction` |
| `export default` / `export const` / `import` | **支持** | — |
| TypeScript 类型注解、`as`、`satisfies`、非空断言 | **支持** | `plugins: ['jsx', 'typescript']` |
| JSX/TSX | **支持**（语法层面） | — |
| 装饰器 | **不支持** | 未启用 `decorators` 插件；含装饰器的文件解析抛错 |
| 注释、换行、单双引号、无插值模板串 | **支持** | — |
| 带插值的模板字符串（`title: \`系统-${x}\``） | **不支持** | `getStringValue` 只认无插值模板串 → 标题为空 |
| 语法错误 | **部分容错** | `errorRecovery: true`，但无法恢复的错误（如装饰器）会使整个文件返回 `[]` 并打 `error` 日志 |

---

## 6. 标题提取兼容性

| 写法 | 状态 | 结果 | 源码 |
|---|---|---|---|
| `meta: { title: '首页' }` | **支持** | 首页 | `extractors/title.js:17-24` |
| `title: '首页'`（路由对象顶层） | **支持** | 首页 | `title.js:14-15` |
| `meta: metaVar`（同文件顶层对象变量） | **支持** | 取 `metaVar.title` | `title.js:18-21` |
| `meta: { title: 'a' + b }` / 变量 / i18n key `t('route.home')` | **不支持**（不报错，标题为空） | 路由保留但 `title=''`；i18n key 若是字符串字面量 `'route.home'` 会被当作标题（因为它是字符串） | `getStringValue` |
| `meta: { title: userTitle }`（变量引用同文件字符串常量）、简单插值模板串、字符串拼接 | **支持（1.1.0，已验证）** | `const TITLE = '用户管理'`、`` `系统-${NAME}` ``、`PREFIX + '订单'` | `extractors/title.js`、`nodeUtils.evalString` |
| `meta: { title: t('menu.user') }` | **不支持（不执行翻译）** | 路由保留、标题为空，记录 `i18n-key-suspected` 诊断 | 实测 |
| `title: 'route.home'`（点分字符串疑似 i18n key） | **识别为疑似 key，不当作标题** | 记录 `i18n-key-suspected`；可通过 `routerJump.titleFields` 改变策略前需注意 | 实测 |
| `meta: { name: '首页' }` | **不支持** | 不读取 `meta.name` | `title.js` |
| `name: 'Home'` | **不支持** | 不读取路由 `name` | `title.js` |
| 模板字符串（无插值）`` `首页` `` | **支持** | — | `getStringValue` |
| 中文标题 | **不强制要求** | 英文标题同样可以索引、搜索 | 无中文过滤 |
| 空标题 | **不过滤** | 路由仍入库，`title=''`；QuickPick label 回退为组件文件名（`QuickPickProvider.js:24`） | — |
| 非字符串标题 | **忽略**（视为无标题） | — | — |
| 重复标题 | **不去重** | 两条路由都入库，按 `id`（routerFile+path+absoluteFile）区分 | `RecordBuilder.js` |

---

## 7. 组件路径兼容性

| 写法 | 状态 | 说明 |
|---|---|---|
| `component: () => import('./A.vue')` | **支持** | babel 8 的 `ImportExpression` |
| `component: () => import('@/views/A.vue')` | **有条件支持** | 依赖别名解析：有 `vite/webpack/vue.config` 别名或 `tsconfig paths` 或 `src/` 存在时兜底 `@`→`src` |
| `component: () => import('@/views/A')`（省略 `.vue`） | **支持** | 自动补扩展名 |
| `component: () => import('@/views/A')`（省略 `index.vue`） | **支持** | 自动补 `index.*` |
| `component: () => import('@views/A.vue')`（自定义别名） | **有条件支持** | 别名需出现在 `JS_CONFIG_FILES`/`TS_CONFIG_FILES` 且目标表达式可静态求值 |
| `component: () => import('@/views/' + name + '.vue')` / 模板字符串动态路径 | **不支持** | 说明符无法静态求出 → 路由被丢弃 |
| `component: resolve => require(['./A.vue'], resolve)` | **支持** | — |
| `component: () => require('./A.vue')` | **支持** | — |
| `component: defineAsyncComponent(() => import('@/views/user.vue'))` | **支持（1.1.0，已验证）** | 静态可解析时；无标题时仍可入库 | `extractors/component.js` unwrapArgs |
| `component: () => Promise.resolve().then(() => require('@/views/user.vue'))` | **不支持** | 无法静态求值 → 有标题则降级到路由定义 | 实测 |
| `import A from '@/views/A.vue'; component: A` | **支持** | 依赖 `buildImportMap` |
| `const Layout = () => import('@/layout/index.vue'); component: Layout` | **支持** | `extractComponent` 递归查 `bindings` |
| `component: 'A'`（字符串） | **有条件支持** | 字符串会被当作说明符解析；只有恰好能解析到文件时才入库 |
| `component: '@/views/A.vue'`（字符串） | **有条件支持** | 同上 |
| `require.ensure` / webpack 动态导入（非 `import()`/`require()` 语法） | **不支持** | 无对应策略 |
| `@` / `~` 别名 | **支持** | 配置优先；未配置且存在 `src/` 时兜底 `src` |
| `webpack resolve.alias` 对象形式 | **有条件支持** | 见 §3；`chainWebpack().set()`、变量引用不支持 |
| `tsconfig.json` / `jsconfig.json` `baseUrl`+`paths`+`extends` | **支持** | JSONC 容错；`extends` 递归深度 ≤5 |
| 微前端自定义别名（非上述文件） | **不支持** | 只读固定配置文件列表 |

### 标题已识别但组件路径解析失败时如何处理？（1.1.0 变更）

**保留索引记录并降级跳转到路由定义文件对应行**（`jumpType: 'router'`，`absoluteFile = 路由定义所在源文件`，`line = 路由对象行号`）。
QuickPick 中显示「（跳转路由定义）」。无标题且无组件才被过滤并记录原因。Debug 日志输出 `stage=component reason=component-not-found` 与候选路径。
**不再出现“组件解析失败导致整个项目 0 条路由”的情况。**

---

## 8. 动态路由限制

| 写法 | 状态 | 说明 |
|---|---|---|
| `import.meta.glob(...)` | **不支持展开** | 仅产出 `kind: 'glob'` 记录，不入库 |
| `require.context(...)` | **不支持展开** | 同上 |
| `router.addRoute(...)` | **不支持** | 无插件 |
| 后端接口返回的路由表 | **不支持** | 插件不执行代码 |
| 权限路由（前端过滤 `asyncRoutes` 后 `addRoute`） | **不支持** | 除非 `asyncRoutes` 是 `routes:` 直接引用的数组字面量 |

---

## 9. 微前端 / 多工作区限制

| 场景 | 状态 | 说明 |
|---|---|---|
| 单 workspace 打开一个子应用 | **支持** | — |
| 多根 workspace（`.code-workspace` 多个 folder） | **有条件支持** | `findFiles` 会扫所有 folder；但 `findProjectRoot` 按最近 `package.json` 判定，**别名/根缓存按 projectRoot 隔离**；若两个子应用共享同一个父级 `package.json` 且各自 `vite.config` 在子目录，会读不到别名 |
| qiankun 主应用 + 子应用同仓 | **有条件支持** | 子应用需各自有 `package.json` 才能正确识别根与别名 |
| single-spa | **有条件支持** | 同上 |
| 一个 workspace 内多个项目共享缓存 | **无跨项目缓存** | `AliasResolver` 缓存按 `projectRoot` 键；`CacheManager` 按 `routerFile` 绝对路径键；`ProjectRootResolver` 按起始目录键。会话内不会串项目，但 **项目根按“最近 package.json”可能跨子包** |

---

## 10. 操作系统兼容性

| 项 | 状态 | 说明 |
|---|---|---|
| macOS | **支持** | 文件系统默认大小写不敏感；路径分隔符 `/` |
| Windows | **尚未验证**（代码层面使用 `path.resolve/join`，理论上支持） | 未在 Windows 上实跑 |
| Linux | **尚未验证** | 大小写敏感，glob 与路径解析逻辑一致 |
| 换行符 CRLF | **支持** | babel 解析与行号无关 |

---

## 11. 支持与不支持的完整代码示例

### ✅ 支持：Vue 3 + Vue Router 4

```js
// src/router/index.js
import { createRouter, createWebHistory } from 'vue-router';
const routes = [
  { path: '/', meta: { title: '首页' }, component: () => import('@/views/home/index.vue') },
];
export default createRouter({ history: createWebHistory(), routes });
```

### ✅ 支持：Vue 2 + Vue Router 3

```js
// src/router/index.js
import Router from 'vue-router';
export default new Router({
  routes: [
    { path: '/product/list', title: '产品列表', component: resolve => require(['./product/list.vue'], resolve) },
  ],
});
```

### ✅ 支持：children 嵌套 + 静态 import

```js
// src/router/index.js
import Home from '@/views/home.vue';
export default [
  {
    path: '/sys', component: () => import('@/layout/index.vue'),
    children: [
      { path: 'user', meta: { title: '用户管理' }, component: () => import('@/views/sys/user.vue') },
    ],
  },
  { path: '/', title: '主页', component: Home },
];
```

### ❌ 不支持：`export const` 非 `routes` 命名

```js
// src/router/index.js
export const constantRoutes = [{ path: '/login', meta: { title: '登录' }, component: () => import('@/views/login.vue') }];
export const asyncRoutes = [{ path: '/user', meta: { title: '用户管理' }, component: () => import('@/views/user.vue') }];
// 结果：除非下面的 routes 引用了它们，否则 0 条路由
```

### ❌ 不支持：数组展开组合

```js
export const constantRoutes = [/* ... */];
export const asyncRoutes = [/* ... */];
export default createRouter({ routes: [...constantRoutes, ...asyncRoutes] });
// 结果：0 条路由（整条容器无 ObjectExpression 元素）
```

### ❌ 不支持：跨文件引用路由数组

```js
import routes from './routes';
export default createRouter({ routes }); // 0 条：不追踪跨文件 import
```

### ❌ 不支持：动态组件路径 / defineAsyncComponent

```js
component: () => import(`@/views/${name}.vue`)          // 丢弃
component: defineAsyncComponent(() => import('@/views/a.vue')) // 丢弃
```

### ❌ 不支持：`addRoute` / `import.meta.glob` / `require.context` 展开

```js
router.addRoute({ path: '/a', meta: { title: '甲' }, component: () => import('@/views/a.vue') }); // 0 条
const mods = import.meta.glob('../views/**/*.vue'); // 仅记录 glob，0 条路由
```

### ❌ 不支持：别名配置无法静态求值

```js
// vite.config.js
const srcDir = path.resolve(__dirname, 'src');
export default { resolve: { alias: { '@views': srcDir + '/views' } } };
// '@views' 别名丢失；若组件写 '@views/a.vue' → 路由被丢弃
```

---

## 12. 已验证 / 未验证功能列表

### 已实测（临时复现脚本 + `npm test` 61 用例全部通过）

| 场景 | 结果 |
|---|---|
| 基线 Vue3 `meta.title` + `import('@/views/...')` | ✅ 1 条 |
| `new Router({routes})` + 变量 `routes` | ✅ 1 条 |
| `children` 嵌套 | ✅ 2 条（父+子） |
| `export default { routes: [...] }` | ✅ 1 条 |
| `satisfies RouteRecordRaw[]` | ✅ 1 条 |
| `meta` 为标识符绑定 | ✅ 1 条 |
| `component: Layout`（顶层箭头变量） | ✅ 1 条 |
| `require(['@/views/a.vue'], resolve)` | ✅ 1 条 |
| 静态 `import A from ...; component: A` | ✅ 1 条 |
| webpack magic comment `import(/* webpackChunkName */ ...)` | ✅ 1 条 |
| 省略扩展名 / 省略 `index.vue` | ✅ 1 条 |
| 组件文件不存在 | ✅ 1.1.0 保留降级记录（jumpType=router，跳转定义行） |
| `export const asyncRoutes` | ✅ 1.1.0 支持 |
| `[...constantRoutes, ...asyncRoutes]` / 仅 `[...base]` | ✅ 1.1.0 支持 |
| `import routes from './routes'` | ✅ 1.1.0 支持（+ 命名/重命名/再导出） |
| `defineAsyncComponent(...)` | ✅ 1.1.0 支持 |
| `Promise.resolve().then(() => require(...))` | ❌ 0 条 → 有标题时降级 |
| 动态模板字符串 import | ❌ 0 条 |
| `addRoute` | ❌ 0 条 |
| `require.context` / `import.meta.glob` | ❌ 0 条路由（仅 glob 记录） |
| `meta.name` / 无 title | ⚠️ 1 条但标题为空 |
| 模板字符串标题（含插值） | ⚠️ 1 条但标题为空 |
| 装饰器语法文件 | ✅ 1.1.0 可解析（decorators-legacy） |
| 工厂函数返回数组 / `defineRoutes([...])` | ❌ 0 条 |
| 变量引用的标题 | ⚠️ 1 条但标题为空 |
| monorepo 子包（各自 package.json） | ✅ 1 条 |
| 无 `package.json` 项目（有 `vite.config.js` + `src/`） | ✅ 1 条（1.1.0：识别 vite.config.js 为项目根；tests/resolver/project-root.test.js） |
| `vite.config.mts` / `.cjs`、`config/vite.config.*`、`webpack.config.ts`、`config/webpack.*.js`、`chainWebpack().set()`、别名变量引用与拼接 | ✅ 支持（1.1.0，tests/resolver/alias-enhanced.test.js） |
| `vite.config.ts` 数组形式 `[{find, replacement}]` | ✅ 支持 |
| `vue.config.js` `configureWebpack.resolve.alias` 对象 | ✅ 支持 |
| `build/webpack.base.conf.js` | ✅ 支持 |
| `tsconfig.json` `paths` + `baseUrl` | ✅ 支持 |

### 1.1.0 新增已验证（`npm run check` 125 用例全绿）

| 场景 | 结果 |
|---|---|
| 任意命名导出数组 / export {x} / export {x as default} | ✅ 支持 |
| 数组展开（同文件 + 跨文件 + 多层） | ✅ 支持 |
| 跨文件默认/命名/重命名/再导出/export * from | ✅ 支持 |
| 多层 children（3 级） | ✅ 支持 |
| 重复引用去重（同 id） | ✅ 支持 |
| 循环引用检测（不崩溃、有诊断、输出有限路由） | ✅ 支持 |
| `defineAsyncComponent(() => import(...))` / `require.ensure` | ✅ 支持 |
| 组件文件不存在 → 降级记录（跳转路由定义行） | ✅ 支持 |
| 无标题且无组件 → 过滤并记录原因 | ✅ 支持 |
| 同名中文标题不同路由同时保留 | ✅ 支持 |
| 静态标题常量 / 模板串 / 拼接 | ✅ 支持 |
| i18n key 不当标题（记录原因） | ✅ 支持 |
| 装饰器语法文件可解析 | ✅ 支持 |
| 普通业务数组不误识别 | ✅ 支持 |
| 无 package.json（有 vite.config.js / config/vite.config.ts） | ✅ 支持 |
| 多 workspace 选最深 root，不使用 workspaceFolders[0] | ✅ 支持（裸逻辑，vscode 桩） |
| 别名：vite.config.mts/.cjs、config/vite.config.*、webpack.config.ts、config/webpack.*、chainWebpack().alias.set、顶层常量与拼接、用户显式 aliases | ✅ 支持 |
| 外部菜单：无 router 文件、菜单 JSON、name/url/children、data.menus、自定义字段、多层、目录节点、有 URL 的父节点、query/hash/前缀、显式组件字段、urlMap、约定式、冲突、缺失组件降级到节点行、坏 JSON、同名不同 URL、不同项目同 URL、外部 URL | ✅ 支持（tests/menu） |
| hybrid 合并同 URL 同组件（source=merged，altTitles 合并） | ✅ 支持 |
| 扫描日志：文件>0 但路由=0 时 WARN 输出失败原因汇总 | ✅ 支持（vscode 桩） |
| 菜单 JSON 损坏保留上次索引并标 stale，修复后恢复 | ✅ 支持（vscode 桩） |
| scanFile 增量更新 / removeFile 移除 | ✅ 支持（vscode 桩） |
| 中文目录与含空格目录路径 | ✅ 支持 |
| 专项 A/B：同 router 文件不同项目根/别名/组件位置：A 组件解析、B 降级不空、补组件后恢复、C 子包补 package.json 后恢复 | ✅ 支持 |

### 未验证（需要 VS Code Extension Host）

- 命令激活、QuickPick 展示与回车跳转/复制 URL/定位到行的实际 UI 行为（`openFile(file, line)` 逻辑已审阅）。
- `FileSystemWatcher`（含菜单文件 `RelativePattern` 监听）在真实项目中的 create/change/delete 与防抖自动重扫。
- `onDidChangeConfiguration` 后重新绑定 watcher 与重置索引。
- `router-jump.refreshIndex` 命令的 UI 提示。
- `vscode.workspace.findFiles` 与 `search.exclude`/`files.exclude` 的交互、多根 workspace 的实际扫描结果。
- Windows / Linux 平台实际行为。
- VSIX 安装后的运行行为（与 F5 调试版的差异）。
- 外部菜单路径解析/合并/降级均以纯逻辑单测 + vscode 桩验证，真实 Extension Host 内的端到端行为未实测。

> 说明：本环境无法启动 VS Code Extension Host，以上运行时行为未实跑，文档中均标注为“尚未验证”。


## 13. 外部菜单模式（1.1.0）

详见 `docs/EXTERNAL_MENU.md`。摘要（均已用 `tests/menu` 单测验证）：

| 场景 | 状态 |
|---|---|
| 无 router 文件、仅菜单 JSON（默认 `.vscode/router-title-jump.menu.json`） | ✅ 支持 |
| 直接数组 / 多层树 / 单根对象 / `data.menus` 等常见包装 | ✅ 支持 |
| 多个疑似菜单数组歧义 → 不选择、报 `ambiguous-menu-array`，需配置 `routerJump.menuRoot` | ✅ 刻意行为 |
| 默认字段候选（name/title/menuName/label/text/meta.title 等）与 `routerJump.menuFields` 自定义/点路径 | ✅ 支持 |
| 目录节点（无 URL 无组件）保留层级不索引；父节点有 URL+children 时也索引 | ✅ 支持 |
| URL 规范化：query/hash/尾斜杠/无前导斜杠/微前端前缀（完整边界） | ✅ 支持 |
| 外部 http(s)/协议/iframe 类型标记 external，不打开本地文件（回车复制 URL） | ✅ 支持 |
| 组件解析五级策略：显式字段 → menuUrlMap → viewsDir 模板 → 静态路由关联 → 约定式 | ✅ 支持 |
| 多候选冲突不选择、记录 conflict 并降级 | ✅ 支持 |
| 组件未定位：保留索引，降级到菜单 JSON 节点行（非第一行） | ✅ 支持 |
| 合法 JSON 损坏：WARN，保留上次结果并标 stale，修复后恢复，不影响静态索引 | ✅ 支持 |
| hybrid 合并：同项目+同 URL+同组件才合并，标题进 altTitles；不按标题去重 | ✅ 支持 |
| 菜单文件/组件文件增删改触发防抖重扫 | ✅ 逻辑与桩测；真实 watcher 未在 Extension Host 实测 |
| 仅本地读取，无网络/无凭证/不执行代码 | ✅ |
