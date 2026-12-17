# Changelog

本项目遵循语义化版本。

## [1.1.0] — 兼容性、稳定性与外部菜单

向后兼容的 Minor 升级；保留 1.0.0 全部功能、配置名、命令与快捷键。

### Added（新增功能）

- **外部菜单索引模式（External Menu）**：读取本地 `.vscode/router-title-jump.menu.json`（可配置 `routerJump.menuFiles` 多文件），从登录接口保存的菜单树建立中文索引。新增 `routerJump.indexMode`（`static`/`menu`/`hybrid`，默认 `hybrid`，无菜单文件自动退化）。
- 菜单字段映射 `routerJump.menuFields`、根节点 `routerJump.menuRoot`（缺省自动识别 `data.menus` 等常见包装，歧义时报错不猜测）、URL 前缀 `routerJump.menuUrlPrefixes`、精确映射 `routerJump.menuUrlMap`、模板目录 `routerJump.menuViewsDir`、约定式目录 `routerJump.menuComponentDirs` / 扩展名 `routerJump.menuExtensions` / 开关 `routerJump.menuConvention`、降级开关 `routerJump.menuFallback`。
- URL 到组件五级解析：显式组件字段 → `menuUrlMap` → `menuViewsDir` 模板 → 静态路由关联 → 约定式查找；多候选冲突不选择。
- 组件无法解析时的**降级跳转**（静态路由与外部菜单均适用）：保留索引，跳转到路由定义文件 / 菜单 JSON 对应节点的行（`jumpType='router'`），QuickPick 中标注。
- 新增命令 **“刷新路由索引”**（`router-jump.refreshIndex`）：清缓存 → 重读配置 → 重认项目根 → 重扫 → 重建索引 → 输出统计。
- 完整诊断日志：`routerJump.debug` 开关；`INFO/WARN/ERROR/DEBUG` 四级；扫描/解析/标题/组件/索引/MENU 统计、失败原因汇总、逐条 DIAG（file/line/title/component/candidate/stage/reason）。文件>0 但路由=0 时默认输出 WARN 及主要原因。
- 新增配置：`routerJump.titleFields`、`routerJump.titleFallback`、`routerJump.aliases`（显式别名，优先级最高）、`routerJump.projectRoot`（显式项目根）。
- 菜单文件 watcher（create/change/delete，300ms 防抖自动重扫）；菜单 JSON 损坏时保留上次结果并标记 `menuStale`，修复后恢复；文件修复/组件新增后自动恢复。

### Improved（兼容性及性能优化）

- 路由导出：解除对 `export const routes` 命名限制（任意名称，按路由特征判定防误识别）；支持 `export { routeList }`、`export { routeList as default }`。
- 数组展开 `SpreadElement`（同文件/跨文件）、跨文件 `import`（默认/命名/重命名/命名空间）、`export { x } from`、`export * from`；深度上限 5，循环引用检测并记录诊断。
- 组件：`defineAsyncComponent(() => import(...))`、`require.ensure([...], cb)`；无法静态确定的动态路径降级到路由定义。
- 标题：静态字符串常量、简单插值模板串、字符串拼接；i18n key（`menu.user`）不误当标题；可选回退字段（`meta.name`/`name`，默认关闭）。
- 项目根识别：从只认 `package.json` 扩展为 `package.json` / `vue.config.js` / `vite.config.*` / `webpack.config.*` / `tsconfig.json` / `jsconfig.json` / `config|build` 子目录配置，回退到最深 workspace folder；支持多 workspace 与 monorepo；不再使用 `workspaceFolders[0]`；支持 `routerJump.projectRoot`。
- 别名：新增 `vite.config.mts/.cjs`、`config/vite.config.*`、`webpack.config.ts`、`config/webpack.*.js`、`vue.config.js` 的 `chainWebpack().alias.set()` 静态提取、顶层常量引用与字符串拼接；优先级统一为 用户显式 > 构建配置 > ts/js 配置 > 兜底。
- 索引：`id` 改为 `projectRoot::sourceFile::line::routePath::absoluteFile`；同名中文标题全部保留；仅完全重复（同 id）去重；hybrid 合并同项目+同 URL+同组件（`source='merged'`，标题进 `altTitles`）。
- 监听与刷新：配置/组件/菜单变更防抖后自动重扫（此前组件标脏后要等下次命令）；忽略 `node_modules/dist/build/out/.git`；扫描 generation 防旧结果覆盖；`deactivate`/配置变更释放并重建 watcher。
- 解析器启用 `decorators-legacy`，装饰器语法文件不再整文件失败。
- 跨文件模块在单次扫描内共享缓存（避免重复读盘/重复 AST 解析）。

### Fixed（问题修复）

- 修复 `export const constantRoutes/asyncRoutes`、`[...a, ...b]`、跨文件 `import routes` 导致整文件 0 条的问题。
- 修复组件路径解析失败导致整条路由被静默丢弃的问题（改为降级保留）。
- 修复无 `package.json` 项目别名配置读不到、所有 `@/` 组件解析失败的问题。
- 修复 `logger.setDebug` 从未调用、debug 日志永不输出的问题。
- 修复 `扫描到文件但 0 条路由` 无可诊断信息的问题。
- 修复项目根为 `vite.config.mts`/`chainWebpack`/变量引用别名时丢失的问题。

### Compatibility（兼容性范围）

- 保持命令 `router-jump.jumpByTitle`、快捷键 `ctrl+alt+p` / `cmd+alt+p`、配置 `routerJump.routerGlobs` / `routerJump.exclude` 不变。
- 新增 16 个 `routerJump.*` 配置项（见 README §13），均有合理默认值且默认行为与 1.0.0 兼容（`indexMode` 默认 `hybrid`，无菜单文件时等价于纯静态）。
- 已通过 `npm run check`（lint + typecheck + 125 用例，含 1.0.0 原 61 用例 + 新增 63 用例）。
- Extension Host 内的 UI / watcher / 命令运行时行为仍未在本环境实测（详见 docs/COMPATIBILITY.md §12）。

### Known Limitations（仍然存在的限制）

- 不支持 `router.addRoute`、工厂函数/`defineRoutes([...])`、`import.meta.glob`/`require.context` 展开。
- 不执行 i18n 翻译函数；i18n key 不当作标题。
- 动态拼接组件路径只能降级，不猜测组件文件。
- 外部菜单仅本地读取：不请求接口、不自动登录；约定式查找只在配置目录下固定模式匹配，不盲搜。
- 多个疑似菜单数组必须显式配置 `routerJump.menuRoot`。
- Windows/Linux 未在真实 Extension Host 实测。

## [1.0.0] — 企业级重构

一次面向大型 Vue2/Vue3 项目的全面重构：解析全部基于 AST、别名自动解析、
拼音/路径/组件多维搜索、增量索引与文件监听，并补齐测试、类型检查、打包与文档。
**命令 id、快捷键、配置键保持不变，向下兼容。**

### ✨ 新增功能

- **AST 路由解析（插件化）**：以 `@babel/parser` + `@babel/traverse` 取代正则，
  兼容 Vue3 `createRouter`、Vue2 `new Router`/`new VueRouter`、`export default`、
  `module.exports`、`export const routes`、`children` 递归、`meta.title`、`redirect`、
  懒加载 `import()`、`resolve => require([...])`、普通 `require`、静态 `component` 标识符、
  `import.meta.glob`、`require.context`、TypeScript 语法。
- **别名自动解析**：聚合 `vite.config.*` / `webpack*.js` / `vue.config.js` /
  `tsconfig.json` / `jsconfig.json`（含 `extends`、`baseUrl`、`paths`），静态求值
  `path.resolve(__dirname,…)`、`fileURLToPath(new URL(…))` 等目标写法。**无需手动配置项目路径**。
- **智能搜索**：中文 / 全拼 / 首字母 / Router Path / 组件路径 / 文件名 / 多词 AND，
  分档评分排序（title 完全 > 前缀 > 包含 > 全拼 > 首字母 > 路径 > 文件名 > 组件）。
- **拼音索引**：建索引时用 `pinyin-pro` 预生成全拼/首字母/音节，搜索零转换。
- **增量索引 + 文件监听**：`FileSystemWatcher` 监听路由/配置/组件文件，按文件增量更新，
  mtime 缓存跳过未变文件。
- **QuickPick 体验**：`alwaysShow` 关闭内置 label 过滤，改由搜索引擎完全掌控候选与排序，
  修复「输入拼音被内置过滤隐藏」。

### ⚡ 性能

- 首次扫描惰性触发（激活零开销）；1000 路由约 75ms、3000 路由约 150ms（一次性、可缓存）。
- 搜索 3000 路由级仍 < 2ms（目标 100ms）。
- 增量更新单文件约 2–3ms。
- 移除旧 `findFiles` 200 条上限；别名/项目根解析改为整根一次并缓存（原为每路由重复读盘）。

详见 `PERFORMANCE.md`。

### ♻️ 重构

- 单文件 463 行 → 31 个高内聚模块（总 ~2280 行），`extension.js` 降到 61 行（仅装配接线）。
- 彻底解开旧 `parseRouterFile` 的「解析 + 解析路径 + 建索引 + 组装」四合一耦合。
- 解析层插件化（`parser/plugins` + `parser/extractors`）、别名来源可扩展（`resolver/loaders`），
  遵循开闭原则：新增框架/构建工具只加文件，不改既有代码。

### 🧪 质量

- 引入 `node:test`（61 用例全绿）、ESLint 扁平配置、`tsc --checkJs` 类型检查、esbuild 打包。
- 详见 `TEST_REPORT.md` 与 `ARCHITECTURE.md`。

### 🔧 涉及文件与原因

| 文件 | 变更 | 原因 |
|---|---|---|
| `extension.js`（根） | 删除 | 由 `src/extension.js` + 分层模块取代 |
| `src/**`（新增 31 模块） | 新增 | 分层实现解析/解析/索引/搜索/监听/UI |
| `package.json` | 改 | 加 babel 依赖、脚本、`main` 指向打包产物；vsce 移入 devDeps；版本 1.0.0 |
| `esbuild.js` / `tsconfig.json` / `eslint.config.js` | 新增 | 打包 / 类型检查 / lint |
| `tests/**` / `scripts/bench.js` | 新增 | 单元与集成测试、性能基准 |
| `.vscode/tasks.json` / `launch.json` | 改 | F5 调试挂 esbuild watch |
| `.vscodeignore` / `README.md` | 改 | 发布裁剪 / 文档更新 |

### ⚠️ 已知范围

- `import.meta.glob` / `require.context` 已被解析识别，但**尚未展开为逐文件可搜索条目**
  （宿主 Node 版本差异下的文件系统 glob 展开留待后续迭代）。
- 组件文件监听仅响应 create/delete（忽略编辑期 change），批量增删防抖后于下次打开生效。
