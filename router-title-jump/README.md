# 路由标题跳转（Router Title Jump）

一个面向 Vue 项目的 VS Code 插件：在命令面板输入 **中文路由标题 / 拼音 / 首字母 / 路由 path / 文件名**，快速跳转到该路由对应的**页面组件文件**。
解析基于 AST（`@babel/parser`），不做运行时执行；别名自动从项目构建配置读取，无需手填路径。

> 当前版本：**1.1.0**。支持范围与限制以本文档和 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) 为准。
> 遇到问题请先看 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)；没有静态 router 文件、菜单来自权限接口的项目请看 [docs/EXTERNAL_MENU.md](docs/EXTERNAL_MENU.md)。

---

## 1. 插件简介

在大型 Vue2 / Vue3 项目中，路由通常集中在一堆 `router/index.js` 里，找页面往往要在路由配置里翻半天。
本插件在后台扫描路由文件，提取「标题 → 组件文件」映射，输入中文或拼音即可直达对应 `.vue` 页面。

**它不做的事**：不执行项目代码、不解析后端动态路由、不展开 `import.meta.glob` / `require.context`。
1.1.0 起：组件路径解析失败时不再丢弃路由，而是**降级跳转到路由定义行**；同时支持**外部菜单 JSON**（见 §22）。

> 1.1.0 新增：任意名称导出数组、数组展开、跨文件 import、`defineAsyncComponent`、组件解析失败降级、外部菜单模式、完整诊断日志、手动刷新命令、`routerJump.*` 扩展配置。

## 2. 核心功能

- **多维搜索**：中文标题、全拼、首字母、路由 path、组件文件名、组件路径；多词 AND（空格分隔）。
- **加权排序**：标题精确 > 标题前缀 > 标题包含 > 全拼 > 首字母 > 路由 path > 文件名 > 组件路径。
- **AST 解析**：识别 Vue2 `new Router` / `new VueRouter`、Vue3 `createRouter`、`export default`、`module.exports`、`export const routes`、**任意名称的导出路由数组**（`constantRoutes` / `asyncRoutes` …，按路由特征判断避免误识别）、**数组展开 `...`**、**跨文件 import/再导出**（含 `export { x }` / `export { x as default }` / `export * from`）、`children` 多层嵌套。
- **别名自动识别**：从 `vite.config.{js,ts,mjs,mts,cjs}`、`config/vite.config.*`、`webpack.config.{js,ts}`、`webpack.common.js`、`vue.config.js`（含 `chainWebpack().alias.set`）、`tsconfig.json`、`jsconfig.json` 静态读取 alias；支持顶层常量引用与字符串拼接；自动补 `.vue/.js/.ts/.jsx/.tsx` 与 `index.*`。
- **标题静态求值**：支持字符串常量、无插值/简单插值模板串、字符串拼接；识别 i18n key（`menu.user`）不误当标题。
- **降级跳转**：组件解析失败但有标题的路由保留索引，跳转到路由定义文件对应行。
- **外部菜单模式**：读取 `.vscode/router-title-jump.menu.json`，从登录接口保存的菜单树建立中文索引（详见 [docs/EXTERNAL_MENU.md](docs/EXTERNAL_MENU.md)）。
- **诊断日志**：`routerJump.debug` 开启后输出扫描/解析/组件/索引统计与逐条失败原因。
- **增量刷新**：监听路由文件、菜单文件、配置文件、组件文件的增删，防抖后自动重扫；提供“刷新路由索引”命令。
- **懒激活**：首次执行命令时才扫描。

## 3. 支持的项目及使用前提

插件能否识别一条路由，取决于三件事：**路由文件被扫到**、**路由数组写法被识别**、**组件路径能解析到真实存在的文件**。

使用前提：

1. 路由文件位于 VS Code 打开的 workspace 文件夹内，且路径匹配默认 glob：
   `**/router/**/*.{js,ts,jsx,tsx}`、`**/routers/**/*.{js,ts,jsx,tsx}`、`**/src/router/**/*.{js,ts,jsx,tsx}`。
   （`src/routes/`、`src/router.ts` 不会被默认扫到，需要自定义 `routerJump.routerGlobs`。）
2. 路由数组以受支持的形式导出（见 §9）。
3. 路由对象的 `component` 能被静态解析到磁盘上真实存在的文件（相对路径、已配置的别名、自动补扩展名 / index）。
4. 路由文件所在子项目向上最近的 `package.json` 所在目录，就是别名配置文件（`vite.config.*` 等）所在目录。

## 4. VS Code 版本要求

`^1.70.0`（见 `package.json` 的 `engines.vscode`）。

## 5. 插件安装方式

- **从 VSIX 安装**（当前分发方式）：见 §6。
- **调试运行**：仓库根目录 `npm install` → `npm run build` → 按 `F5`，在弹出的 Extension Development Host 窗口中打开你的项目。

## 6. VSIX 本地安装方式

```bash
# 命令行安装（路径按实际替换）
code --install-extension router-title-jump-1.1.0.vsix

# 已安装时覆盖安装
code --install-extension router-title-jump-1.1.0.vsix --force
```

或在 VS Code 扩展面板右上角 `...` → **从 VSIX 安装…** 选择文件。安装后重载窗口。

> 当前版本 **1.1.0**，安装包 `router-title-jump-1.1.0.vsix`（旧版 `router-title-jump-1.0.0.vsix` 保留）。VSIX 内的 `dist/extension.js` 与仓库当前 `dist/extension.js` 一致。若修改过源码，请先 `npm run build` 再 `npm run package`。

## 7. 快速开始

1. 用 VS Code 打开你的 Vue 项目（项目根目录，或包含路由文件的目录）。
2. 按 `Ctrl+Alt+P`（Windows/Linux）或 `Cmd+Alt+P`（macOS），或在命令面板执行 **“根据路由 Title 跳转”**。
3. 输入关键词，回车打开组件文件。

| 搜索方式 | 示例 |
| --- | --- |
| 中文标题 | `产品`、`用户管理` |
| 拼音全拼 | `chanpin`、`yonghuguanli` |
| 首字母 | `cp`、`yhgl` |
| 路由 path | `/home`、`/login` |
| 文件名 | `login`、`product` |
| 多词组合 | `yonghu guanli`（AND） |

> 首次执行命令才会扫描；扫描完成后输出面板（选择 “Router Jump” 通道）会打印 `扫描完成：X 条路由 / Y 个路由文件`。

## 8. 项目目录结构要求

- 路由文件必须在 workspace 内，且匹配 `routerJump.routerGlobs`（默认见 §13）。
- 子项目应有自己的 `package.json`（项目根按“路由文件向上最近的 `package.json`”判定；monorepo 中若子包没有 `package.json`，会落到仓库根，导致子包的别名配置读不到）。
- 别名配置（`vite.config.js` 等）放在项目根（即上述 `package.json` 所在目录）。

## 9. 路由文件编写规范

**必须命中以下路由数组容器之一**，插件才会展开其中的路由对象：

| 容器写法 | 状态 |
| --- | --- |
| `createRouter({ routes: [...] })` 或 `createRouter({ routes })`（`routes` 为同文件顶层数组变量） | ✅ 支持 |
| `new Router({ routes })` / `new VueRouter({ routes })` | ✅ 支持 |
| `export default [...]` / `export default routes` / `export default { routes: [...] }` | ✅ 支持 |
| `module.exports = [...]` | ✅ 支持 |
| `export const routes = [...]` | ✅ 支持 |
| `export const constantRoutes = [...]` / `asyncRoutes` / `businessRoutes` 等任意命名（需具备 path/component/children/meta 等路由特征） | ✅ 支持（1.1.0） |
| `export { routeList }` / `export { routeList as default }` | ✅ 支持（1.1.0） |
| `routes: [...constantRoutes, ...asyncRoutes]`（数组展开） | ✅ 支持（1.1.0，含跨文件展开） |
| `import routes from './routes'; createRouter({ routes })`（跨文件引用） | ✅ 支持（1.1.0，默认/命名/重命名/再导出，支持相对路径与别名） |
| `router.addRoute({...})`、工厂函数、`defineRoutes([...])` | ❌ 不支持 |
| `import.meta.glob(...)` / `require.context(...)` | ❌ 仅识别不展开 |

路由对象字段：

| 字段 | 支持情况 |
| --- | --- |
| `meta: { title: '中文标题' }` | ✅ 推荐写法 |
| `title: '中文标题'`（顶层） | ✅ 支持 |
| `meta: metaVar`（同文件顶层对象变量） | ✅ 支持 |
| 标题为字符串常量 / 简单插值模板串 / 字符串拼接（`const T = '用户管理'`、`` `系统-${NAME}` ``、`A + 'B'`） | ✅ 支持（1.1.0） |
| 标题为 i18n 函数（`t('menu.user')`） | ❌ 不执行翻译；保留路由但标题为空（不把翻译 key 当标题） |
| `meta.name` / 路由 `name` 作为回退标题 | ❌ 默认不读取；可配置 `routerJump.titleFallback` 启用 |
| 自定义标题字段 | 可配置 `routerJump.titleFields` 覆盖默认优先级 |
| `component: () => import('@/views/x.vue')` | ✅ 支持 |
| `component: resolve => require(['./x.vue'], resolve)` | ✅ 支持 |
| `component: () => require('./x.vue')` | ✅ 支持 |
| `import X from '@/views/x.vue'; component: X` | ✅ 支持 |
| `component: defineAsyncComponent(() => import(...))` | ✅ 支持（1.1.0，静态可解析时） |
| `require.ensure([...], cb)` | ✅ 支持（1.1.0） |
| `component: () => import(\`@/views/${name}.vue\`)`（动态路径） | ❌ 不支持 → 有标题时**降级跳转到路由定义行** |
| 组件文件不存在 | ⚠️ 保留记录并**降级跳转到路由定义行**（1.1.0 起不再丢弃） |
| `children: [...]` 嵌套 | ✅ 支持（任意层级） |
| 省略 `.vue` 扩展名 / 省略 `index.vue` | ✅ 支持 |
| 装饰器语法（`@decorator`）的文件 | ✅ 1.1.0 起可解析（启用 decorators-legacy） |
| TypeScript 类型注解 / `as` / `satisfies` | ✅ 支持 |

## 10. 最小可识别路由示例

```js
// src/router/index.js
export default [
  { path: '/', meta: { title: '首页' }, component: () => import('@/views/home.vue') },
];
```

前提：存在 `src/views/home.vue`；`@` 能被解析（有 `vite.config.js`/`tsconfig.json` 别名配置，或项目根存在 `src/` 目录时自动兜底 `@`/`~` → `src`）。

## 11. Vue 2 项目使用示例

```js
// src/router/index.js
import Vue from 'vue';
import Router from 'vue-router';

Vue.use(Router);

export default new Router({
  mode: 'history',
  routes: [
    { path: '/product/list', title: '产品列表', component: resolve => require(['./product/list.vue'], resolve) },
    {
      path: '/sys',
      component: () => import('@/layout/index.vue'),
      children: [
        { path: 'user', meta: { title: '用户管理' }, component: () => import('@/views/sys/user.vue') },
      ],
    },
  ],
});
```

✅ 支持（`new Router({ routes })` + `children` + `require([...])` + `import()`）。

## 12. Vue 3 项目使用示例

```js
// src/router/index.js
import { createRouter, createWebHistory } from 'vue-router';

const routes = [
  { path: '/', meta: { title: '首页' }, component: () => import('@/views/home/index.vue') },
  {
    path: '/sys',
    component: () => import('@/layout/index.vue'),
    children: [
      { path: 'user', meta: { title: '用户管理' }, component: () => import('@/views/sys/user.vue') },
    ],
  },
];

export default createRouter({ history: createWebHistory(), routes });
```

✅ 支持（`createRouter({ routes })` + 同文件顶层 `routes` 变量）。

❌ 不支持的常见 Vue3 admin 写法：

```js
export const constantRoutes = [/* ... */];
export const asyncRoutes = [/* ... */];
export default createRouter({ routes: [...constantRoutes, ...asyncRoutes] }); // 0 条
```

替代写法：把路由直接放进 `routes` 数组字面量，或 `export const routes = [...]`（全部路由合并到一个受支持容器里）。

## 13. 完整配置项说明

配置命名空间 `routerJump`，全部在 `package.json` 的 `contributes.configuration` 中声明。修改任一 `routerJump.*` 配置后：插件会清空别名/项目根缓存并重置索引（`extension.js` 的 `onDidChangeConfiguration`），**下次执行命令时自动重扫**，无需重启。

| 配置项 | 类型 | 默认值 | 必填 | 作用 | 生效范围 | 修改后 |
| --- | --- | --- | --- | --- | --- | --- |
| `routerJump.routerGlobs` | `string[]` | `["**/router/**/*.{js,ts,jsx,tsx}", "**/routers/**/*.{js,ts,jsx,tsx}", "**/src/router/**/*.{js,ts,jsx,tsx}"]` | 否 | 扫描路由文件用的 glob 模式 | 工作区/用户 | 自动重置索引，下次命令重扫 |
| `routerJump.exclude` | `string` | `"**/{node_modules,dist,build,out,.git}/**"` | 否 | 扫描时排除的路径 glob | 工作区/用户 | 自动重置索引，下次命令重扫 |
| `routerJump.indexMode` | `"static" \| "menu" \| "hybrid"` | `"hybrid"` | 否 | 索引来源模式（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.debug` | `boolean` | `false` | 否 | 开启 DEBUG 日志与逐条诊断（1.1.0） | 工作区/用户 | 立即生效（重置索引） |
| `routerJump.menuFiles` | `string[]` | `[".vscode/router-title-jump.menu.json"]` | 否 | 外部菜单文件列表（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuRoot` | `string` | `""` | 否 | 菜单数据根节点（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuFields` | `object` | `{}` | 否 | 菜单字段映射（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuUrlPrefixes` | `string[]` | `[]` | 否 | 微前端 URL 前缀（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuUrlMap` | `object` | `{}` | 否 | 精确 URL→组件映射（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuViewsDir` | `string` | `"src/views"` | 否 | URL 模板转换目录（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuComponentDirs` | `string[]` | `["src/views","src/pages"]` | 否 | 约定式查找目录（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuExtensions` | `string[]` | `[".vue",".jsx",".tsx",".js",".ts"]` | 否 | 组件扩展名候选（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuConvention` | `boolean` | `true` | 否 | 是否启用约定式组件查找（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.menuFallback` | `boolean` | `true` | 否 | 组件未定位时保留菜单索引（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.titleFields` | `string[]` | `[]`（默认 `meta.title`→`title`） | 否 | 标题字段优先级（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.titleFallback` | `string[]` | `[]` | 否 | 回退标题字段，如 `["meta.name","name"]`（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.aliases` | `object` | `{}` | 否 | 显式别名覆盖，优先级最高，如 `{"@views":"src/views"}`（1.1.0） | 工作区/用户 | 重置，下次命令生效 |
| `routerJump.projectRoot` | `string` | `""` | 否 | 显式指定项目根（1.1.0） | 工作区/用户 | 重置，下次命令生效 |

可直接复制到 `.vscode/settings.json`：

```json
{
  "routerJump.routerGlobs": [
    "**/router/**/*.{js,ts,jsx,tsx}",
    "**/routers/**/*.{js,ts,jsx,tsx}",
    "**/src/router/**/*.{js,ts,jsx,tsx}"
  ],
  "routerJump.exclude": "**/{node_modules,dist,build,out,.git}/**",
  "routerJump.indexMode": "hybrid",
  "routerJump.debug": false
}
```

外部菜单项目的最小配置（详见 [docs/EXTERNAL_MENU.md](docs/EXTERNAL_MENU.md)）：

```json
{
  "routerJump.indexMode": "hybrid",
  "routerJump.menuFiles": [".vscode/router-title-jump.menu.json"],
  "routerJump.menuUrlPrefixes": ["/front-ocr"],
  "routerJump.menuUrlMap": { "/system/user": "src/views/system/User.vue" }
}
```

自定义示例（路由在 `src/routes/` 下）：

```json
{
  "routerJump.routerGlobs": [
    "src/routes/**/*.{js,ts}",
    "src/router/**/*.{js,ts}"
  ]
}
```

> 注意：用户级设置会覆盖默认值；若某个项目搜不到路由，先检查用户级 `settings.json` 是否设置了 `routerJump.routerGlobs`。

命令与快捷键（均来自 `package.json`）：

| 命令 ID | 标题 | 快捷键 |
| --- | --- | --- |
| `router-jump.jumpByTitle` | 根据路由 Title 跳转 | `ctrl+alt+p`（Windows/Linux）、`cmd+alt+p`（macOS） |
| `router-jump.refreshIndex` | 刷新路由索引（1.1.0 新增，无默认快捷键） | — |

## 14. 路径别名配置方式

插件**不执行**配置文件，只对以下文件做 AST/JSON 静态读取（位于项目根，即路由文件向上最近的 `package.json` 所在目录）：

| 文件 | 支持情况 |
| --- | --- |
| `vite.config.js` / `.ts` / `.mjs` / `.mts` / `.cjs`、`config/vite.config.*` | ✅ 读取 `resolve.alias`（对象或 `[{find, replacement}]` 数组） |
| `webpack.config.js` / `.ts`、`webpack.common.js`、`build/webpack.base.conf.js`、`config/webpack.*.js` | ✅ 读取 `resolve.alias` 对象 |
| `vue.config.js` | ✅ 读取 `configureWebpack.resolve.alias`、`resolve.alias` 对象、以及 `chainWebpack(cfg => cfg.resolve.alias.set('@x', ...))` 静态写法 |
| `tsconfig.json` / `jsconfig.json` | ✅ 读取 `compilerOptions.baseUrl` + `paths`（支持 `extends`，JSONC 注释/尾逗号） |
| 别名值引用顶层常量 / 字符串拼接（`const srcDir = ...; '@': srcDir`、`srcDir + '/views'`） | ✅ 支持（1.1.0） |
| `routerJump.aliases` 显式配置 | ✅ 优先级最高，覆盖配置文件 |
| 兜底 | 项目根存在 `src/` 时，自动把 `@` 与 `~` 指向 `src` |

优先级：`routerJump.aliases` > 构建配置（vite/webpack/vue） > tsconfig/jsconfig > 兜底 `@`/`~` → `src`。

可静态求值的别名值写法：字符串、`path.resolve(__dirname, 'src')`、`path.join(__dirname, 'src')`、`fileURLToPath(new URL('./src', import.meta.url))`、顶层常量引用、字符串拼接。

项目根识别（1.1.0）：从路由/菜单文件向上找最近的项目标识（`package.json`、`vue.config.js`、`vite.config.*`、`webpack.config.*`、`tsconfig.json`、`jsconfig.json`，或 `config/`/`build/` 下的配置文件）；都没有时回退到包含该文件的 workspace folder；也可用 `routerJump.projectRoot` 显式指定。

示例（Vite）：

```js
// vite.config.js
import path from 'path';
export default {
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@comp': path.resolve(__dirname, 'src/components'),
    },
  },
};
```

示例（tsconfig）：

```jsonc
{
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*"],
      "@comp/*": ["src/components/*"]
    }
  }
}
```

组件文件自动补全顺序：原路径 → `+.vue/.js/.ts/.jsx/.tsx` → `/index.{vue,js,ts,jsx,tsx}`。

## 15. 路由标题配置方式

- 推荐：`meta: { title: '中文标题' }`。
- 也可：路由对象顶层 `title: '中文标题'`。
- `meta` 为同文件顶层变量时支持 `meta: metaObj`。
- 标题可以是英文、中文或混合；不强制包含中文。
- 标题为空的路由仍会被索引，可用组件文件名 / 路由 path 搜到，QuickPick 中显示文件名。
- 不读取 `name` / `meta.name`；不支持变量引用、i18n 函数、含插值模板字符串作为标题。

## 16. 搜索和跳转操作

1. 执行命令 → 弹出 QuickPick（初始列出全部路由，按中文标题排序）。
2. 输入关键词实时过滤；空格分隔多个词时要求全部命中（AND）。
3. QuickPick 每项显示：标题（label）、路由 path（description）、组件相对路径（detail）。
4. 回车 → 在编辑器打开该路由对应的**组件文件**（不是路由定义文件）。
5. Esc 关闭。

## 17. 索引刷新及缓存处理方式

- **首次**：执行命令时全量扫描（`ensureScanned`）。
- **路由文件**：监听 `routerJump.routerGlobs` 的 create / change / delete，单文件增量重解析（change 会立刻更新索引）。
- **配置文件**（`vite.config.*`、`webpack*.js`、`vue.config.js`、`tsconfig.json`、`jsconfig.json`、`package.json`）：变更时清空别名/项目根缓存，并标记需重扫。
- **组件文件**（`**/*.{vue,js,jsx,ts,tsx}`）：仅 create / delete 触发 500ms 防抖标脏，下次执行命令时重扫；编辑组件内容不触发。
- **插件配置变更**（`routerJump.*`）：清别名/项目根缓存、清空索引并重置，下次执行命令重扫。
- **缓存**：均为内存缓存，随 VS Code 窗口生命周期；`routerFile` 按 mtime 判断是否复用。
- **手动刷新**：没有单独的刷新命令；**重新加载窗口**（命令面板“开发人员: 重新加载窗口”）即可彻底重建。修改任意 `routerJump.*` 配置并保存也会触发重置。

### 17.1 降级跳转说明（1.1.0）

当路由标题已识别、但 `component` 无法解析到真实文件（文件不存在、动态路径、未识别别名、冲突）时：

- 记录**保留**在索引中，`jumpType: 'router'`，跳转目标 = 路由定义文件 + 定义行号。
- QuickPick 的 description 会追加 `（跳转路由定义）`，detail 显示 `源文件:行号`。
- 组件文件补齐/路径修正后，watcher 或“刷新路由索引”会自动恢复为组件跳转。
- 无标题且无组件的路由仍会被过滤（Debug 日志记录 `no-title-and-no-component`）。

### 17.2 手动刷新索引（1.1.0）

命令 **“刷新路由索引”**（`router-jump.refreshIndex`）：清空别名/项目根缓存与旧索引 → 重新读取配置 → 重新识别项目根 → 扫描路由与菜单 → 重建索引 → 输出统计并在 QuickPick 中展示。

### 17.3 文件监听与自动重扫（1.1.0）

- 路由文件 create/change/delete → 增量更新。
- 菜单文件 create/change/delete → 300ms 防抖后自动重扫。
- 配置文件（vite/webpack/vue/tsconfig/jsconfig/package.json）变更 → 清缓存 + 防抖自动重扫。
- 组件文件 create/delete → 500ms 防抖后自动重扫（原降级路由可恢复）。
- 忽略 `node_modules/dist/build/out/.git` 下的变更。
- 扫描带 generation 编号，旧扫描结果不会覆盖新索引。

## 18. 插件日志查看方式

1. 菜单 **查看 → 输出**（View → Output）。
2. 右上角下拉选择 **Router Jump**。
3. 会看到 `Router Jump 已激活（v1.1.0，mode=hybrid，debug=false）`、`扫描完成：X 条路由 / Y 个路由文件（mode，Zms）`，以及解析失败时的 `error: 解析失败 <文件>`。

### 诊断模式（1.1.0）

在 `.vscode/settings.json` 增加：

```json
{ "routerJump.debug": true }
```

开启后输出：

```
[router-jump][DEBUG][STATS] [SCAN] 发现文件=3 读取成功=3 读取失败=0 解析成功=3 解析失败=0
[router-jump][DEBUG][STATS] [ROUTE] RawRoute=12 有效标题=10 无标题=2
[router-jump][DEBUG][STATS] [COMPONENT] 解析成功=8 解析失败=4
[router-jump][DEBUG][STATS] [INDEX] 正常组件=8 降级定义=4 过滤=0 重复=0 最终=12
[router-jump][DEBUG][STATS] 失败原因汇总：component:component-not-found×4, title:empty-title×2
[router-jump][DEBUG][DIAG] 诊断 file=src/router/index.js line=5 title="产品信息" component="@/views/nope.vue" stage=component reason=component-not-found candidate=/.../src/views/nope.vue
```

- 默认关闭，避免大项目日志过多。
- 扫描到文件但结果为 0 时，即使未开 Debug 也会输出 `[WARN]`，给出主要失败阶段与原因汇总。

> 日志格式说明与各阶段计数口径见 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) §0。

## 19. 常见问题及排查流程

**Q1：插件能激活，但搜不到路由，日志显示 `扫描完成：0 条路由 / N 个路由文件`。**
1.1.0 起组件解析失败会降级保留，所以 0 条通常是：路由容器没有被识别（`addRoute`、工厂函数、`import.meta.glob`/`require.context`、`defineRoutes([...])` 仍不支持）、或全部路由无标题且无组件、或文件解析失败。
按顺序排查：

1. 开启 `routerJump.debug: true`，看输出面板的 `[WARN]` 失败原因汇总。
2. 路由容器是否是 §9 表格中的受支持写法？
3. 是否所有路由都没有 `meta.title`/`title` 也没有可解析的 `component`？（被过滤）
4. 输出里是否有 `error: 解析失败`？

**Q2：扫描到 0 个路由文件。**
路由不在 `router/routers` 目录、扩展名不是 js/ts/jsx/tsx、不在 workspace 内，或被 `routerJump.routerGlobs` / `routerJump.exclude` / 用户级设置过滤。改 `routerJump.routerGlobs` 后重试。

**Q3：A 项目正常、B 项目复制同一 router 文件后表现不同。**
1.1.0 起：B 若组件路径解析不到，路由会**降级**为跳转路由定义行，不会整体为 0。若仍未识别出路由标题，检查 B 的：项目根标识（`package.json`/`vite.config.*`/`tsconfig.json`）、`routerJump.projectRoot` / `routerJump.aliases` 显式配置、`routerJump.*` 设置（含用户级）、插件版本、workspace 打开范围。详见 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) §3.8。

**Q8：项目没有 router 文件，菜单是接口返回的。**
把接口响应保存为 `.vscode/router-title-jump.menu.json` 即可（默认 `hybrid` 模式自动加载），详见 [docs/EXTERNAL_MENU.md](docs/EXTERNAL_MENU.md)。

**Q4：能搜到标题但跳转失败。**
目标组件文件在索引建立后被移动/删除。看输出里 `error: 打开失败 <路径>`；恢复文件或重载窗口。

**Q5：修改路由后搜索结果没变。**
路由文件不在 glob 匹配范围（watcher 不监听）；或改动来自外部且未触发事件。重载窗口，或修改一次 `routerJump.*` 配置保存。

**Q6：输入拼音搜不到。**
确认输入的是标题的拼音/首字母（拼音按标题文本生成；标题为空则没有拼音）；标题若来自变量/i18n，插件提取不到。

**Q7：搜索到重复标题。**
插件不做标题去重；同标题多条路由会并列显示，按 description 的路由 path 区分。

更多问题与决策树见 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)。

## 20. 功能边界与已知限制

- 只做静态分析；不执行项目代码。
- 只支持 `router` / `routers` 目录下的 `.js/.ts/.jsx/.tsx`（默认）；`routes` 目录需自定义 glob。
- 不支持 `router.addRoute`、工厂函数、`defineRoutes([...])`；`import.meta.glob` / `require.context` 仅识别不展开。
- 标题：不执行 i18n 函数；i18n key（如 `route.home`）不会当成标题；`meta.name`/`name` 仅在配置 `routerJump.titleFallback` 后才作为回退。
- 组件：动态拼接路径无法静态确定 → 降级跳转路由定义行（不猜测文件）。
- 跨文件路由解析深度上限 5，循环引用会被检测并停止展开（记录 `cyclic-import` 诊断）。
- 别名只读固定文件列表与可静态求值写法；无法求值的复杂配置可用 `routerJump.aliases` 显式兜底。
- 多工作区按“包含文件的最深 workspace”与项目标识定位项目根，不使用 `workspaceFolders[0]`；共享同一 `package.json` 的子应用仍共享别名规则。
- 不支持 Nuxt / React Router 约定式路由；仅当路由数据是受支持的数组容器时可识别。
- 外部菜单：只读本地 JSON，不请求接口/不自动登录；组件定位失败降级到菜单 JSON 节点行（不盲搜）。
- Windows / Linux 尚未在真实 Extension Host 实测（路径处理统一 `path.resolve/join`）。

完整兼容性矩阵见 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。

## 21. 插件开发、构建及打包方式

```bash
npm install
npm run check        # lint + typecheck + test（61 用例）
npm run watch        # esbuild 监听（配合 F5 调试）
npm run build        # 生产打包到 dist/extension.js
npm run bench 3000   # 性能基准
npm run package      # 打包 VSIX（vsce package --no-dependencies）
```

按 `F5` 启动 Extension Development Host，在新窗口打开前端项目后测试。

技术栈：`@babel/parser` + `@babel/traverse`（AST）、`pinyin-pro`（拼音）、esbuild（打包）、`node:test`（测试）、ESLint + `tsc --checkJs`（质量）。

架构与模块说明见 [ARCHITECTURE.md](ARCHITECTURE.md)，变更记录见 [CHANGELOG.md](CHANGELOG.md)，测试报告见 [TEST_REPORT.md](TEST_REPORT.md)，性能数据见 [PERFORMANCE.md](PERFORMANCE.md)。

## 22. 外部菜单索引模式（1.1.0）

没有静态 router 文件、菜单来自登录后权限接口的项目，把接口返回的 JSON 原样保存到
`.vscode/router-title-jump.menu.json`，插件会自动建立中文菜单索引，支持搜索与跳转。
详见独立文档 [docs/EXTERNAL_MENU.md](docs/EXTERNAL_MENU.md)。

最小示例（零配置）：

```json
[
  {
    "name": "系统管理",
    "children": [
      { "name": "用户管理", "url": "/system/user" },
      { "name": "角色管理", "url": "/system/role" }
    ]
  }
]
```

- 组件路径优先取菜单的 `component/componentPath/viewPath`；其次 `routerJump.menuUrlMap` 精确映射；
  再次 `menuViewsDir + URL`；再次 `menuComponentDirs` 下约定式查找（`src/views/system/user.vue`、`index.vue` 等）。
- 解析不到组件：保留搜索索引，结果标注“组件未定位”，回车跳转到菜单 JSON 对应行；外部 `http(s)` 菜单回车复制 URL。
- 多候选冲突时不选择，记录冲突并降级（Debug 日志可见候选）。

## License

MIT
