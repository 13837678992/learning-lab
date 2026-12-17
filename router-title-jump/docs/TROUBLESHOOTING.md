# 异常排查指南（TROUBLESHOOTING）

本文档基于 router-title-jump **1.1.0** 的实际源码编写，用于定位“插件能激活但搜不到路由 / 能搜到但跳不了 / 索引不更新”等问题。
文中所有日志文本、配置键、源码位置均与当前版本一致；**现有日志不足以定位的部分已明确标注**，请勿假设存在不存在的日志。

---

## 0. 先看日志：怎么打开、能看到什么

1. VS Code 菜单 **查看 → 输出（View → Output）**。
2. 右上角下拉框选择 **Router Jump**（`extension.js:20` 创建的输出通道名）。
3. 触发一次命令（`Ctrl+Alt+P` / macOS `Cmd+Alt+P`，或命令面板执行“根据路由 Title 跳转”），观察输出。

### 1.1.0 日志格式

前缀统一为 `[router-jump][LEVEL][CATEGORY]`，LEVEL ∈ `INFO / WARN / ERROR / DEBUG`，CATEGORY ∈ `INFO/SCAN/PARSE/ROUTE/TITLE/COMPONENT/INDEX/MENU/STATS/DIAG/WATCH/PERF`。

**始终输出（INFO/WARN/ERROR，无论 debug 开关）：**

| 日志文本 | 级别 | 含义 |
|---|---|---|
| `Router Jump 已激活（v1.1.0，mode=hybrid，debug=false）` | INFO | 激活成功 + 生效模式 |
| `刷新索引（手动刷新）：mode=... debug=... version=...` | INFO | 手动刷新开始 |
| `扫描完成：X 条路由 / Y 个路由文件（mode，Zms）` | INFO | 本次扫描最终入库 X 条、扫到 Y 个文件 |
| `扫描到 N 个路由文件但有效路由为 0。解析失败文件=A，RawRoute=B，有效标题=C，组件解析成功=D。主要失败原因：reason×count, ...` | WARN | **路由为 0 时的关键诊断**，无需 debug 即可看到失败阶段与原因汇总 |
| `菜单文件解析失败：<路径> — json-parse-error: ...` / `ambiguous-menu-array: ...` | WARN | 外部菜单文件错误 |
| `error: 解析失败 <文件> — <错误>` / `遍历失败` / `扫描失败` / `打开失败` | ERROR | 对应阶段异常 |
| `routerJump 配置变更 → 已重置索引，下次执行命令时重扫` | INFO | 配置变更 |

**开启 `routerJump.debug: true` 后额外输出（DEBUG）：**

```
[router-jump][DEBUG][STATS] [SCAN] 发现文件=3 读取成功=3 读取失败=0 解析成功=3 解析失败=0
[router-jump][DEBUG][STATS] [ROUTE] RawRoute=12 有效标题=10 无标题=2
[router-jump][DEBUG][STATS] [COMPONENT] 解析成功=8 解析失败=4
[router-jump][DEBUG][STATS] [INDEX] 正常组件=8 降级定义=4 过滤=0 重复=0 最终=12
[router-jump][DEBUG][STATS] 失败原因汇总：component:component-not-found×4, title:empty-title×2
[router-jump][DEBUG][DIAG] 诊断 file=src/router/index.js line=5 title="产品信息" component="@/views/nope.vue" stage=component reason=component-not-found candidate=/proj/src/views/nope.vue
[router-jump][DEBUG][SCAN] workspace: /path/to/project
[router-jump][DEBUG][SCAN] 配置：routerGlobs=[...] exclude=...
[router-jump][DEBUG][COMPONENT] 别名规则(/proj): @->src(vite.config.js), ~->src(fallback)
[router-jump][DEBUG][WATCH] 文件变更 → 自动重扫
```

诊断行字段：`file`（路由/菜单来源文件）、`line`（定义行号）、`title`、`component`（组件原始说明符）、`stage`（`parse / import / spread / title / component / filter / menu-title / menu-component`）、`reason`（如 `component-not-found`、`missing-component`、`empty-title`、`i18n-key-suspected:meta.title`、`no-title-and-no-component`、`unresolved-import:./x`、`cyclic-import:y.js`、`conflict:convention`）、`candidate`（解析到的候选路径）。
最多输出 50 条诊断明细，避免大项目日志爆炸；汇总始终完整。**不输出源码全文、密钥、Token、接口响应原文。**

### 开启方式

`.vscode/settings.json`：

```json
{ "routerJump.debug": true }
```

修改后自动生效（会输出 `配置变更 → 已重置索引`）。命令行查看：输出面板选择 **Router Jump**。

> 1.0.0 中 debug 日志从未启用；1.1.0 已通过 `routerJump.debug` 正式开放。

---

## 1. 通用排查前检查

- **确认插件已安装并启用**：扩展面板搜索 “路由标题跳转” / `router-title-jump`，状态为“已启用”，版本 1.0.0。
- **确认命令存在**：`Cmd/Ctrl+Shift+P` 输入“路由”，应出现“根据路由 Title 跳转”。快捷键 `Ctrl+Alt+P` / `Cmd+Alt+P` 未冲突。
- **确认版本与源码一致**：本仓库的 `dist/extension.js` 与用当前 `src/` 重新 esbuild 的产物逐字节一致，VSIX 内 `extension/dist/extension.js` 与 `dist/extension.js` 一致（已用 `cmp` 验证）。若你本地改过源码但未 `npm run build`，安装的仍是旧产物。
- **确认工作区**：VS Code 打开的文件夹必须包含路由文件；路由文件必须匹配 `routerJump.routerGlobs`。

---

## 2. 决策树：扫描文件数 > 0，但路由数 = 0

按顺序执行，每一步给出“看什么 / 改哪个变量 / 如何判定”。

```
扫描完成：0 条路由 / N 个路由文件（N > 0）
│
├─[0] 先看是否已输出 WARN「扫描到 N 个路由文件但有效路由为 0。…主要失败原因：…」→ 直接看原因汇总定位阶段；
│     再按需开启 routerJump.debug=true 看逐条 DIAG。
│
├─[A] 输出里有没有 `error: 解析失败 <file>`？
│     ├─ 有 → 该文件语法超出 babel 解析能力（如装饰器 @decorator）。
│     │       判定：解析阶段失败。处理：去掉装饰器语法，或见 §9 建议。
│     └─ 无 → 进入 [B]
│
├─[B] N 个文件是不是“真正的路由定义文件”？
│     · 在终端确认：`git ls-files | grep -E 'router|routes'`，或看 VS Code 搜索结果。
│     · 默认 glob 只匹配 **/router/**、**/routers/**、**/src/router/** 下的 .js/.ts/.jsx/.tsx。
│     · 若路由在 src/routes/ 或 src/router.ts（文件而非目录）→ 不会被扫到。
│     · 判定：N>0 说明至少有一个文件命中 glob；确认 N 是否等于你期望的路由文件数。
│     · 修改测试变量：把 routerJump.routerGlobs 设为 ["**/你的路径/*.js"]，重新触发命令，
│       看 N 是否变化。
│     └─ 若 N 明显不对 → 扫描阶段问题（glob / 目录名 / 文件扩展名 / 是否在工作区外）。
│
├─[C] 打开一个被扫到的路由文件，检查“路由数组容器”写法：
│     支持：createRouter({ routes: [...] 或 routes }) / new Router({routes}) /
│           new VueRouter({routes}) / export default [...] / export default routes /
│           export default { routes: [...] } / module.exports = [...] /
│           export const routes = [...]
│     · 1.1.0 已支持：任意命名 export const、export {x}、数组展开、跨文件 import、defineAsyncComponent。
│     · 仍会 0 条的写法：
│         - router.addRoute({...})
│         - 工厂函数 defineRoutes([...]) / createRoutes()
│         - import.meta.glob / require.context 展开
│     · 判定：路由容器识别阶段失败。
│     · 验证：把该文件复制成最小样例（见 §6），只保留 `export default [...]` 一条，
│       若 1 条出现 → 确认是容器写法问题。
│     └─ 容器写法 OK → 进入 [D]
│
├─[D] 每条路由对象是否有可静态解析的 component 且文件真实存在？
│     · 1.1.0 起：组件解析失败**不会丢弃**——只要标题有效，会保留为降级记录（jumpType=router，
│       跳转路由定义行）。所以 0 条不再由“组件找不到”引起；若真的 0 条，说明连标题也没有。
│     · 仍会导致 0 条的：全部路由既无有效标题、component 又解析不到（被过滤）。
│     · 逐条检查：
│         - component：import()/require()/require.ensure/静态 import 标识符/字符串/defineAsyncComponent；
│           动态模板字符串 / Promise.then(require) 不支持 → 有标题时降级。
│         - 别名是否被识别 → 未识别时组件解析失败但降级保留。
│     · 判定：标题阶段失败（全部 empty-title / i18n-key-suspected）。
│     · 修改测试变量：给一条路由加 meta.title='测试'，若出现 1 条 → 确认是标题提取问题。
│     └─ 有路由但想恢复组件跳转 → 进入 [E] 修复别名/项目根
│
└─[E] 别名 / 项目根是否正确？
      · 插件从“路由文件所在目录向上找最近含 package.json 的目录”作为项目根。
      · 别名只读项目根下的固定文件：
          vite.config.js / vite.config.ts / vite.config.mjs /
          webpack.config.js / webpack.common.js /
          build/webpack.base.conf.js / config/webpack.common.js / vue.config.js /
          tsconfig.json / jsconfig.json
        （vite.config.mts、config/vite.config.js 不在列表）
      · 别名值必须可静态求值：字符串、path.resolve(__dirname,...)、path.join、
        fileURLToPath(new URL(...))；引用中间变量、拼接表达式会失败。
      · 兜底：若项目根存在 src/ 目录，会自动把 @ 与 ~ 指向 src。
      · 判定：项目根或别名阶段失败。
      · 验证：
          1. 确认路由文件向上最近的 package.json 位置（终端 `ls ..` 逐级查看）。
          2. 确认别名配置文件在“该 package.json 所在目录”，而不是子目录/父目录。
          3. 若没有 package.json（或 package.json 在更上层 monorepo 根），
             把路由文件组件改成相对路径测试；若相对路径能出 1 条 → 确认是项目根/别名问题。
```

**如何判断故障所处阶段（速查）**：

| 观察 | 结论 |
|---|---|
| `扫描完成：0 条路由 / 0 个路由文件` | 扫描阶段（glob 不匹配 / 工作区外 / 扩展名 / 目录名） |
| 有 `error: 解析失败` | 语法解析阶段（整文件失效） |
| 把文件换成最小 `export default [{path,meta:{title},component:()=>import('./x.vue')}]` 且 x.vue 存在后变 1 条 | 原文件容器写法/数组展开/导出命名问题 |
| 最小样例相对路径能出、别名路径不能出 | 别名/项目根阶段 |
| 最小样例组件文件不存在时 0 条 | 正常行为（组件解析门槛），补文件或改路径 |
| 标题为空但路由数 > 0 | 标题提取阶段（变量引用 / i18n / 插值模板串），路由仍可搜文件名/路径 |

---

## 3. 各问题排查

### 3.1 插件未激活

1. **现象**：输出面板没有 “Router Jump” 通道，或没有 `Router Jump 已激活`。
2. **可能原因**：未安装/未启用；扩展宿主加载失败；VS Code 版本低于 1.70；`main` 指向的 `dist/extension.js` 缺失。
3. **源码触发条件**：`activationEvents` 只有 `onCommand:router-jump.jumpByTitle`（`package.json:13-15`），**不执行命令就不会激活**（没有 `onStartupFinished`）。所以“打开项目没日志”本身是正常设计。
4. **日志查看**：执行一次命令后再看 “Router Jump” 通道；加载错误看 “扩展宿主 (Extension Host)” 通道。
5. **排查流程**：扩展面板确认已启用 → 命令面板确认命令存在 → 执行命令 → 看输出。
6. **解决**：重新安装 VSIX（`code --install-extension router-title-jump-1.0.0.vsix --force`）并重载窗口。
7. **需提供**：扩展列表截图、扩展宿主日志、VS Code 版本。

### 3.2 插件命令不存在

1. **现象**：命令面板搜不到“根据路由 Title 跳转”，快捷键无反应。
2. **可能原因**：未安装；VSIX 损坏；`package.json` 的 `contributes.commands` 未生效（版本不匹配）。
3. **源码触发条件**：命令 `router-jump.jumpByTitle`、标题“根据路由 Title 跳转”、快捷键 `ctrl+alt+p` / `mac: cmd+alt+p`（`package.json:31-42`）。
4. **日志查看**：扩展宿主日志中的激活错误。
5. **排查流程**：`code --list-extensions | grep router` → 无则安装；有则卸载重装；检查快捷键是否被占用（键盘快捷方式里搜 `router-jump.jumpByTitle`）。
6. **解决**：重装 VSIX；或 F5 调试时确认打开了 Extension Development Host 窗口。
7. **需提供**：`code --list-extensions --show-versions` 输出。

### 3.3 扫描文件数量为 0

1. **现象**：`扫描完成：0 条路由 / 0 个路由文件`。
2. **可能原因**：
   - 路由文件不在 `**/router/**`、`**/routers/**`、`**/src/router/**` 下（例如 `src/routes/`、`src/router.ts`）。
   - 文件扩展名不是 `.js/.ts/.jsx/.tsx`（`.mjs`、`.cjs`、`.vue` 不被扫）。
   - 文件在打开的 workspace 文件夹之外。
   - 被 `routerJump.exclude` 或 VS Code `search.exclude` 排除。
   - `routerJump.routerGlobs` 被用户级/工作区级配置覆盖成空数组或错误 glob。
3. **源码触发条件**：`ConfigService.js:6-10` 默认 glob；`WorkspaceScanner.js:65-74` 逐个 glob `findFiles` 并合并。
4. **日志查看**：看 `扫描完成` 行的文件数。
5. **排查流程**：
   - 在 `.vscode/settings.json` 写入 `"routerJump.routerGlobs": ["**/你的路由目录/**/*.{js,ts}"]`，重载/再次执行命令看数量。
   - 检查用户设置里是否覆盖了 `routerJump.routerGlobs`（设置界面搜 `routerJump`，看“用户/工作区”两个标签）。
   - 把文件移动到 `src/router/` 下测试。
6. **解决**：调整 glob 或移动/重命名文件；确保文件在 workspace 内。
7. **需提供**：路由文件相对路径、`routerJump.routerGlobs` 的实际生效值（用户级 + 工作区级）。

### 3.4 扫描文件数量大于 0，但路由数量为 0

见 §2 决策树。

1. **现象**：`扫描完成：0 条路由 / N 个路由文件`，命令弹出“未找到可跳转的路由页面。请确认 router 中有 title 与 component。”
2. **可能原因（按发生频率）**：
   - **P0** 路由容器写法不被识别（`export const constantRoutes/asyncRoutes`、`[...constantRoutes, ...asyncRoutes]`、跨文件 `import routes`、`addRoute`、工厂函数、glob）。
   - **P0** 组件路径解析失败（别名没识别 / 项目根判断错 / 文件不存在 / `defineAsyncComponent` / 动态路径）——整条被静默丢弃。
   - **P0** 文件语法错误导致整文件解析失败（有 `error: 解析失败` 日志）。
   - **P1** 路由文件在项目 B 中实际路径/文件名与 A 不同，导致组件相对路径或别名基准变化。
3. **源码触发条件**：`RouterParser.js:36-75`（只认 ObjectExpression 元素）、`plugins/exportDefault.js:49`（只认 `routes` 命名）、`nodeUtils.js:120-135`（不处理展开/调用/import）、`IndexBuilder.js:31-37`（component 必须解析到存在文件）。
4. **日志查看**：只有总数与解析错误；组件解析失败**无日志**。
5. **排查流程**：按 §2 的 A→E 顺序。
6. **解决**：见 §2 每步的处理；最常见是把路由改成 `export default [...]` 或 `export const routes = [...]`，并确保组件路径能解析。
7. **需提供**：路由文件完整内容（脱敏）、`扫描完成` 日志、目录树（`package.json`、`vite.config.*`/`vue.config.js`/`tsconfig.json` 所在位置）、`routerJump.routerGlobs` 实际值。

### 3.5 可以识别部分路由，但不能识别全部路由

1. **现象**：`扫描完成：M 条路由 / N 个路由文件`，M 小于预期。
2. **可能原因**：
   - 同一个文件里只识别了 `routes:` 直接引用的数组；同文件其它导出数组（`asyncRoutes`）丢失。
   - 数组里混有 `...spread` 元素被跳过。
   - 某些路由的 component 解析失败（别名、文件缺失、动态路径）被丢弃。
   - 某些路由文件在非 `router/routers` 目录下未被扫到。
   - 某个路由文件语法错误整文件失效。
3. **源码触发条件**：同 §3.4；另 `RouterParser.js:38-40` 跳过非对象元素。
4. **日志查看**：`扫描完成` 总数 + `error: 解析失败`。
5. **排查流程**：对照路由文件逐条检查 component 是否可解析；把可疑文件单独复制到最小样例测试。
6. **解决**：拆分/改写为受支持的容器；补全组件文件；修正别名。
7. **需提供**：预期路由数、实际路由数、可疑路由片段。

### 3.6 可以搜索到标题，但无法跳转

1. **现象**：QuickPick 能看到条目，回车后报错或打开错误文件。
2. **可能原因**：目标组件文件在索引建立后被删除/移动（索引未刷新）；文件权限；`openTextDocument` 失败。
3. **源码触发条件**：`QuickPickProvider.js:53-62` 调 `JumpService.openFile(record.absoluteFile)`；失败时 `error: 打开失败 <路径>` 并弹“无法打开目标文件。”。
4. **日志查看**：`error: 打开失败 <绝对路径> — <错误>`。
5. **排查流程**：确认该绝对路径文件是否存在；若已移动，修改路由文件触发 watcher 重扫，或执行命令重新扫描（见 §3.10）。
6. **解决**：恢复文件或更新路由引用；重载窗口重新建索引。
7. **需提供**：报错日志中的绝对路径、文件实际位置。

### 3.7 组件文件路径解析失败

1. **现象**：某条路由不出现在搜索结果（标题已写但搜不到）。
2. **可能原因**：
   - 别名配置文件不在项目根（最近 `package.json` 所在目录）。
   - 别名配置文件不在读取列表（如 `vite.config.mts`、`config/vite.config.js`、`chainWebpack().set()`）。
   - 别名值引用中间变量/表达式，静态求值失败。
   - 文件不存在（大小写、扩展名、`index.vue` 实际为 `Index.vue`）。
   - 无 `package.json` 的项目，项目根回退到路由文件所在目录，别名读不到。
   - 组件写法为 `defineAsyncComponent` / `Promise.resolve().then(require)` / 动态模板串。
3. **源码触发条件**：`ProjectRootResolver.js:18-37`、`AliasResolver.js:12-22`、`staticEval.js`、`FileResolver.js`、`IndexBuilder.js:36`。
4. **日志查看**：**无日志**（静默丢弃）。
5. **排查流程**：按 §2 [D][E]；把 component 改为相对路径做对照实验。
6. **解决**：把别名写进受支持文件且用可静态求值的表达式；或改路由为相对路径；补文件。
7. **需提供**：路由文件片段、别名配置文件内容与位置、`package.json` 位置、组件文件真实路径。

### 3.8 同一个路由文件在不同项目中的表现不一致（项目 A/B 差异诊断）

1. **现象**：A 项目可用（组件跳转），B 项目复制同一 router 文件后：1.1.0 下至少会保留标题+降级记录；若 B 仍完全搜不到 → 标题/扫描阶段问题。
2. **可能原因及 1.1.0 下的表现**：
   - **项目根不同**：项目根按“最近的项目标识”判定（`package.json` / `vue.config.*` / `vite.config.*` / `webpack.config.*` / `tsconfig.json` / `jsconfig.json` / `config` 子目录下的配置）；都不存在时回退到包含文件的 workspace folder。→ 组件解析失败时 B 会降级（记录仍在，但 `jumpType=router`）。
   - B 缺少别名配置或用了无法静态求值的写法（复杂表达式/动态计算）→ 降级。可用 `routerJump.aliases` 显式配置或 `routerJump.projectRoot` 显式指定根。
   - B 中组件文件不存在 / 大小写不同 → 降级。
   - B 设置覆盖了 `routerJump.routerGlobs` / `exclude` / `indexMode`（用户级设置会覆盖默认）。
   - B 工作区只打开子目录或父目录且文件不在 workspace（若子目录无任何项目标识会回退到 workspace folder）。
   - B 安装的是旧 VSIX（1.0.0 会静默丢弃组件失败路由，表现为“B 搜不到”）。
   - B 的 router 文件被 `search.exclude` 排除。
3. **源码触发条件**：`ProjectRootResolver.js`（ROOT_MARKERS / CONFIG_DIR_MARKERS / workspaceRoots 回退）、`AliasResolver.js`、`IndexBuilder.js`（降级）。
4. **日志查看**：开启 `routerJump.debug`，对比 A/B 的：
   `[DEBUG][SCAN] workspace: ...`、`[DEBUG][COMPONENT] 别名规则(...)`、`[DEBUG][STATS]` 统计行、`[DEBUG][DIAG]` 逐条诊断（`stage=component reason=component-not-found candidate=...`）。
5. **排查流程**：
   - 先看 B 的 `扫描完成` 行（文件数是否 >0）与 routJump.debug 统计。
   - 看 B 的别名规则日志：`@->src(vite.config.js)` 是否存在、目标目录是否对。
   - 用 `[DIAG]` 的 `candidate` 确认解析到的路径是否真实存在。
   - 若项目根判断不对：配置 `routerJump.projectRoot` 为 B 的子包目录；或补 `package.json`/`vite.config.js`；或在 B 的子包 `package.json` 所在目录放别名配置。
   - 若别名写法不支持：用 `routerJump.aliases` 显式兜底。
6. **解决**：对齐别名配置/组件文件/项目根标识；或使用 `routerJump.aliases` / `routerJump.projectRoot`。
7. **需提供**：A/B 的目录结构（router 文件到根）、项目标识文件位置、别名配置、debug 日志（STATS+DIAG+别名规则行）、设置项、插件版本。

### 3.9 复制 router 文件后无法识别

1. **现象**：把 A 的 router 文件复制到 B 后仍搜不到。
2. **可能原因**：同 §3.8；另：复制后的文件若不在 glob 匹配目录（如放到 `src/routes/`）则扫描数也不增加；若 watcher 未触发 create（跨盘/外部工具复制），索引未更新，但下次执行命令时 `ensureScanned` 不会重扫（`scanned` 仍为 true，见 §3.10）。
3. **源码触发条件**：`WorkspaceScanner.js:34-39`（已扫描后直接返回）；`RouterWatcher.js:38-43` 的 create 监听按 glob 创建。
4. **日志查看**：看 `扫描完成` 是否重新出现、文件数是否变化。
5. **排查流程**：复制后执行一次“开发人员: 重新加载窗口”再触发命令；看文件数是否 +1。
6. **解决**：重载窗口或触发配置变更（改一下 `routerJump` 配置保存）来 reset。
7. **需提供**：复制后文件路径、输出日志。

### 3.10 修改路由/菜单后索引未更新（1.1.0 更新）

1. **现象**：改了路由文件或菜单 JSON，搜索结果不变。
2. **可能原因**：
   - 文件不在 `routerJump.routerGlobs`（路由）或 `routerJump.menuFiles`（菜单）匹配范围 → watcher 不监听。
   - 组件文件 `change` 仍被忽略（仅 create/delete 触发防抖重扫），编辑组件内容本身不改变索引。
   - watcher 防抖延迟未到（路由文件不走防抖；配置文件/组件/菜单 300–500ms）。
   - 菜单 JSON 内容错误 → 保留旧索引并标 stale（看 WARN）。
3. **源码触发条件**：`RouterWatcher.js`（路由 create/change/delete 增量；配置/组件/菜单 `scheduleDirty` 防抖后自动 `ensureScanned`）、`WorkspaceScanner.scanGeneration`（防旧结果覆盖）。
4. **日志查看**：开启 debug 后看 `[DEBUG][WATCH] 文件变更 → 自动重扫` 与 `[DEBUG][SCAN] 索引 <file>: N 条`。
5. **排查流程**：
   - 修改后等约 1 秒，再次执行命令。
   - 执行命令 **“刷新路由索引”**（`router-jump.refreshIndex`）强制重建。
   - 仍不更新：检查文件是否匹配 glob / menuFiles；检查是否在 `node_modules/dist/build/out/.git` 下（这些被忽略）。
6. **解决**：调整 glob/menuFiles 或用刷新命令/重载窗口。
7. **需提供**：文件路径、`routerJump.routerGlobs`、`routerJump.menuFiles`、debug 日志。

### 3.15 工作区识别失败（项目根 / 多工作区 / Monorepo）

1. **现象**：别名没识别、组件都降级、或子包路由被关联到错误项目根。
2. **可能原因**：子包没有 `package.json` 且别名配置在子包（项目根会取到仓库根）；多 workspace 只打开父目录；`.code-workspace` 文件夹未包含该子包；共享同一 `package.json` 的微前端子应用共享别名规则。
3. **源码触发条件**：`ProjectRootResolver.findProjectRoot`（最近项目标识；否则 `workspaceRoots` 中最深的包含目录；否则文件所在目录）；配置 `routerJump.projectRoot` 可显式覆盖（菜单模式下菜单文件所在根按最深 workspace / projectRoot 判定）。
4. **日志查看**：`[DEBUG][SCAN] workspace: ...`、`[DEBUG][COMPONENT] 别名规则(root): ...`；菜单模式 `[MENU] 菜单加载：... root=...`。
5. **排查流程**：
   - debug 下看 `别名规则(...)` 里的 root 是否等于你期望的子包目录。
   - 不等于 → 在子包补 `package.json` 或配置 `routerJump.projectRoot`。
   - 多 workspace：确认文件位于某个 workspace folder 内（`findFiles` 只在 workspace 内搜索）。
6. **解决**：补项目标识文件；或配置 `routerJump.projectRoot`（单值，适用于当前聚焦项目）/`routerJump.aliases` 显式别名。
7. **需提供**：目录树、`.code-workspace`、debug 日志中 workspace/别名规则行。

### 3.16 外部菜单模式排查（1.1.0）

1. **现象**：没有 router 文件的项目搜不到；或菜单加载后数量不对。
2. **可能原因**：
   - 菜单文件不在默认路径 `.vscode/router-title-jump.menu.json` 且未配置 `routerJump.menuFiles`。
   - `routerJump.indexMode` 为 `static`。
   - JSON 结构有多个疑似菜单数组（`ambiguous-menu-array`）→ 需配置 `routerJump.menuRoot`。
   - 字段名不在默认候选且未配 `routerJump.menuFields`。
   - URL 带微前端前缀未配 `routerJump.menuUrlPrefixes` → 组件定位失败（降级，不丢）。
   - 组件在自定义目录 → 配 `routerJump.menuComponentDirs` / `routerJump.menuUrlMap`。
   - JSON 语法错误 → WARN + 保留旧索引 stale。
3. **源码触发条件**：`WorkspaceScanner.scanAll`（菜单段）、`MenuBuilder.buildMenuRecords`、`MenuIndexer.parseMenuText`、`menu/urlUtils.normalizeMenuUrl`。
4. **日志查看**：开启 debug，看 `[INFO][MENU] 菜单文件发现`、`[INFO][MENU] 菜单加载 ... root= nodes= valid= dirs= resolved= fallback=`、`[DEBUG][STATS] [MENU] ...`、`[DEBUG][DIAG] stage=menu-component reason=...`；WARN 行看解析失败/歧义。
5. **排查流程**：
   - 确认文件存在且 `indexMode` 非 static。
   - 看 `[MENU] 菜单加载` 的 root 是否符合预期；如为 `(auto)` 且失败看 WARN 原因。
   - 用 `menuRoot` 显式指定，如 `data.menus`。
   - 看 `[DIAG]` 的 `reason=component-not-located` 对应节点，用 `menuUrlMap` 或 `menuFields.component` 修复。
6. **解决**：见 [docs/EXTERNAL_MENU.md](EXTERNAL_MENU.md)。
7. **需提供**：菜单 JSON 结构（脱敏，去掉敏感字段）、`routerJump.*` 菜单配置、debug 日志。**不要发送完整接口响应原文、Token、Cookie。**

### 3.11 路由标题重复

1. **现象**：QuickPick 中出现多条同名标题。
2. **可能原因**：设计上**不去重**；`id = routerFile::routePath::absoluteFile`（`RecordBuilder.js`），同标题不同路由会并存；父路由与子路由、或同组件多路由（`meta.title` 相同）都会出现。
3. **源码触发条件**：`RouterIndex.add` 按 `id` 存储；无标题去重。
4. **日志查看**：不适用。
5. **排查流程**：在 QuickPick 中看 description（routePath）与 detail（相对组件路径）区分。
6. **解决**：搜索时加路径/文件名关键词（如 `用户 /user`）区分；或修改标题。
7. **需提供**：重复标题示例与对应路由。

### 3.12 多工作区识别异常

1. **现象**：多根 workspace 下某些根的路由搜不到，或别名/根串了。
2. **可能原因**：`findFiles` 会遍历所有 workspace 文件夹（扫描应覆盖）；但 `findProjectRoot` 按“最近 package.json”判定，可能跨到 monorepo 根；别名缓存按 projectRoot 键，不同子包若共享同一 projectRoot 会复用同一份别名规则（后者先算先得）。
3. **源码触发条件**：`WorkspaceScanner.js:69`、`ProjectRootResolver.js:18-37`、`AliasResolver.js:27`。
4. **日志查看**：`扫描完成` 文件总数；无 per-folder 日志。
5. **排查流程**：确认每个子项目有自己的 `package.json`；把每个子项目作为独立 workspace folder 打开；单独打开子项目验证。
6. **解决**：为每个子包提供 `package.json` 与别名配置；或把子包单独打开。
7. **需提供**：`.code-workspace` 内容、各子包 `package.json` 位置、目录树。

### 3.13 用户级配置与工作区配置冲突

1. **现象**：项目 A 正常、项目 B 不行，且 B 的设置文件看起来没改过。
2. **可能原因**：`vscode.workspace.getConfiguration('routerJump')` 按 VS Code 优先级合并（工作区 > 用户 > 默认）。用户级设置了 `routerJump.routerGlobs` 会覆盖默认值，工作区未设置时生效的是用户级值。
3. **源码触发条件**：`ConfigService.js:19-29`。
4. **日志查看**：无配置打印日志。
5. **排查流程**：设置界面搜 `routerJump`，分别查看“用户”和“工作区”标签；在 B 中把 `routerJump.routerGlobs` 显式写入 `.vscode/settings.json` 覆盖用户级。
6. **解决**：在工作区设置里显式声明两个配置项。
7. **需提供**：用户 `settings.json` 与工作区 `settings.json` 中 `routerJump.*` 的内容。

### 3.14 插件版本与源码不一致（1.1.0 更新）

1. **现象**：源码改了行为但 VS Code 里没变；或 `dist` 与源码不一致。
2. **可能原因**：改源码后未 `npm run build`；VSIX 未重新打包；安装了旧 VSIX；F5 调试窗口用的是旧产物。
3. **源码触发条件**：`package.json` 的 `main` 指向 `./dist/extension.js`；`vscode:prepublish` 会跑 `npm run build`。
4. **日志查看**：无版本日志。
5. **排查流程**：
   - 源码目录执行 `npm run build`，再 `npm run package`。
   - 对比：`cmp dist/extension.js <(unzip -p router-title-jump-1.1.0.vsix extension/dist/extension.js)`（1.1.0 打包后两者一致）。
   - 扩展面板看已安装版本号；输出面板激活日志会打印 `v1.1.0`。
6. **解决**：重新 build + package + 安装。
7. **需提供**：`git status`、`dist` 时间戳、已安装版本。

---

## 4. 最小复现项目（用于自行验证解析链路）

在任意临时目录创建（不依赖 VS Code，可用 `node` 直接跑 `src/index/IndexBuilder.js` 验证）：

```
tmp-project/
├── package.json                { "name": "demo" }
├── vite.config.js              export default { resolve: { alias: { '@': path.resolve(__dirname, 'src') } } }
├── src/
│   ├── router/index.js
│   └── views/home.vue          <template><div/></template>
```

`src/router/index.js`：

```js
export default [
  { path: '/', meta: { title: '首页' }, component: () => import('@/views/home.vue') },
];
```

最小验证脚本（仓库根目录执行）：

```bash
node -e "
const { buildRecordsForFile } = require('./src/index/IndexBuilder');
const path = require('path');
const root = '/tmp/tmp-project';
const rf = path.join(root, 'src/router/index.js');
const code = require('fs').readFileSync(rf, 'utf8');
console.log(buildRecordsForFile(code, rf, root).map(r => r.title));
"
```

输出 `['首页']` 说明解析/别名链路正常；输出 `[]` 则按 §2 决策树逐项排查。

---

## 5. 诊断信息清单（提交问题时请附上）

1. 插件版本（扩展面板）、VS Code 版本、操作系统。
2. “Router Jump” 输出面板完整日志（含 `扫描完成` 行与任何 `error:` 行）。
3. `routerJump.routerGlobs` 与 `routerJump.exclude` 的**实际生效值**（用户级 + 工作区级）。
4. 路由文件相对路径与完整内容（可脱敏）。
5. 路由文件向上最近的 `package.json` 位置；是否存在 `vite.config.*` / `vue.config.js` / `webpack*.js` / `tsconfig.json` / `jsconfig.json` 及其内容。
6. 组件文件的真实路径（确认存在与大小写）。
7. 若涉及多工作区：`.code-workspace` 内容与各子包 `package.json` 位置。

---

## 6. 诊断能力变化（1.1.0 已实现，1.0.0 中缺失）

1.0.0 中缺失的诊断项在 1.1.0 均已补齐：

- `routerJump.debug` 开关 + `setDebug` 在激活/配置变更时调用；级别 INFO/WARN/ERROR/DEBUG。
- 扫描汇总：发现文件、读取成功/失败、解析成功/失败、RawRoute、有效标题/无标题、组件解析成功/失败、正常/降级/过滤/重复/最终数量。
- failureSummary 按原因汇总（`component:component-not-found`、`title:empty-title`、`title:i18n-key-suspected:...`、`filter:no-title-and-no-component`、`dedup:duplicate-route`、`import:unresolved-import:...`、`import:cyclic-import:...`、`spread:unresolved-spread` 等）。
- 逐条 DIAG：file/line/title/component/candidate/stage/reason。
- 别名规则日志（前缀→目录 + 来源）。
- 菜单统计与菜单诊断。
- 激活日志含版本号/模式/debug 状态。
- `扫描到文件但有效路由为 0` 时无论 debug 与否都输出 WARN 及主要原因。
