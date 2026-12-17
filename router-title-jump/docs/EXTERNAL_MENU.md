# 外部菜单索引模式（External Menu）

本功能用于适配**没有完整静态 router 文件、登录后通过权限接口动态获取菜单**的项目
（常见于 Vue 2 / Vue 3 后台权限管理系统、Hui、qiankun、single-spa 微前端）。
它与原有静态路由扫描并存，统一进入同一个索引与 QuickPick 搜索界面。

> 当前版本：1.1.0。插件**不**自动登录、**不**请求后端接口、**不**执行项目代码；菜单数据完全来自你手动保存的本地 JSON 文件。

---

## 1. 适用项目场景

- 菜单由后端接口返回（如 `/api/menu/list`、`/api/user/routes`），前端按菜单树渲染页面。
- 项目里没有 `src/router/index.js` 这类静态路由文件，或静态路由只有登录/首页等少量路由。
- 微前端（qiankun / single-spa）子应用菜单 URL 带应用前缀（如 `/front-ocr/form/extract`）。
- 页面组件与 URL 没有一一对应规则，但有一条 `component` 字段或可配置映射。

## 2. 如何获取菜单接口 JSON

1. 浏览器登录业务系统，打开 DevTools → **Network**（XHR/Fetch）。
2. 刷新页面或重新登录，找到返回菜单/路由/权限的接口（响应通常形如 `{ code: 200, data: { menus: [...] } }`）。
3. 右键该请求 → **Copy → Copy response**，把响应的 JSON 原样保存为文件。
4. 把文件保存到项目根目录下的默认路径：

   ```
   <项目根>/.vscode/router-title-jump.menu.json
   ```

5. 无需修改字段：插件会按常见字段名自动识别（`name/title/menuName/label/text`、`url/path/menuUrl/routePath/href`、`children/childList/menus/subMenus/items`、`component/componentPath/viewPath`）。

> **安全提醒**：菜单文件可能含企业内部系统名称、权限结构、内部 URL。建议把它加入业务项目的 `.gitignore`（插件不会自动修改 `.gitignore`）：
> ```
> .vscode/router-title-jump.menu.json
> ```
> 插件只读取本地文件，不上传、不发网络请求、不读取登录凭证。

## 3. 最简单的零配置使用方式

标准 `name + url + children` 结构，保存到默认文件即可：

```json
[
  {
    "name": "系统管理",
    "children": [
      { "name": "用户管理", "url": "/system/user" },
      { "name": "角色管理", "url": "/system/role" }
    ]
  },
  {
    "name": "业务管理",
    "children": [
      { "name": "产品管理", "children": [{ "name": "产品信息", "url": "/product/info" }] }
    ]
  }
]
```

无需任何 `settings.json` 配置，触发命令（`Ctrl+Alt+P` / `Cmd+Alt+P`）或执行 **“刷新路由索引”** 即可：

- 组件路径按约定式查找：`src/views/system/user.vue`、`src/views/system/user/index.vue`、`src/pages/...`（只有真实存在的文件才会被选中）。
- 找不到组件时：**保留该菜单的中文搜索索引**，结果中标注“组件未定位”，回车打开菜单 JSON 中对应节点的行。
- 外部 `http(s)://` 菜单：标记为外部地址，不当作本地文件，回车复制 URL。

## 4. 索引模式

配置项 `routerJump.indexMode`，取值：

| 值 | 行为 |
| --- | --- |
| `static` | 仅静态路由扫描（与 1.0.0 行为一致） |
| `menu` | 仅外部菜单文件；不扫描 router 文件 |
| `hybrid`（默认） | 静态路由 + 外部菜单合并；没有菜单文件时自动退化为纯静态 |

## 5. 完整配置项说明

所有配置均在 `package.json` 的 `routerJump.*` 命名空间下，修改后下次命令/刷新时生效。

| 配置项 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `routerJump.indexMode` | `"static"\|"menu"\|"hybrid"` | `"hybrid"` | 索引来源模式 |
| `routerJump.menuFiles` | `string[]` | `[".vscode/router-title-jump.menu.json"]` | 菜单文件路径列表（相对 workspace 文件夹或绝对路径）；文件不存在不报错 |
| `routerJump.menuRoot` | `string` | `""` | 菜单数据根节点（`data`、`data.menus`、`result.list`…）；留空自动识别常见包装 |
| `routerJump.menuFields` | `object` | `{}` | 字段映射，覆盖默认候选：`{"title":["menuName"],"url":["menuUrl"],"children":["childList"],"component":["viewPath"],"id":["menuId"]}`；支持点路径如 `meta.title` |
| `routerJump.menuUrlPrefixes` | `string[]` | `[]` | 需从 URL 移除的微前端应用前缀（按完整路径边界匹配），如 `["/front-ocr"]` |
| `routerJump.menuUrlMap` | `object` | `{}` | 精确 URL → 组件路径，如 `{"/system/user":"src/views/system/User.vue"}`；优先级高于约定式查找 |
| `routerJump.menuViewsDir` | `string` | `"src/views"` | URL 模板转换（`viewsDir + URL`）默认目录 |
| `routerJump.menuComponentDirs` | `string[]` | `["src/views","src/pages"]` | 约定式路径查找目录 |
| `routerJump.menuExtensions` | `string[]` | `[".vue",".jsx",".tsx",".js",".ts"]` | 组件扩展名尝试顺序 |
| `routerJump.menuConvention` | `boolean` | `true` | 是否启用约定式组件路径查找 |
| `routerJump.menuFallback` | `boolean` | `true` | 组件无法定位时是否保留菜单索引并降级到菜单 JSON 节点 |

## 6. 不同菜单结构示例

### 6.1 接口原始返回（`data.menus` 包装）

```json
{
  "code": 200,
  "data": {
    "menus": [
      { "menuName": "用户管理", "menuUrl": "/system/user", "childList": [] }
    ]
  }
}
```

自动识别根节点为 `data.menus`；如自动识别失败，配置 `"routerJump.menuRoot": "data.menus"`。

### 6.2 多个疑似数组（歧义）

```json
{ "listA": [{ "name": "A", "url": "/a" }], "listB": [{ "name": "B", "url": "/b" }] }
```

插件**不会随意选择**：日志输出 `ambiguous-menu-array` 警告，索引为空。请显式配置 `"routerJump.menuRoot"`。
（若配置后仍为空，请检查是否真的是菜单数组。）

### 6.3 自定义字段

```json
[{ "zh": "角色管理", "link": "/system/role", "kids": [] }]
```

```json
{
  "routerJump.menuFields": {
    "title": ["zh"],
    "url": ["link"],
    "children": ["kids"]
  }
}
```

### 6.4 目录节点与带 URL 的父节点

- 既无 URL 也无组件路径的节点：视为目录，不索引，但保留其层级（用于子菜单的 `menuTrail`）。
- 父节点同时有 URL 与 children：**父节点也会被索引**（如 `/system` → `src/views/system/index.vue`）。

### 6.5 外部链接 / iframe

`https://...`、`//...`、`javascript:`、其他协议：标记 `componentStatus=external`，
搜索结果 description 显示“（外部地址）”，回车复制原始 URL，不打开本地文件。

## 7. URL 到组件文件的多级解析

按以下优先级执行，命中即止：

| 优先级 | 策略 | 说明 |
| --- | --- | --- |
| 1 | 菜单显式 `component` / `componentPath` / `viewPath` | 复用现有别名与组件解析 |
| 2 | `routerJump.menuUrlMap` 精确映射 | `{"规范化URL":"相对/项目根或别名路径"}` |
| 3 | 配置化 URL 转换 | `menuViewsDir + 规范化URL`，补 `menuExtensions` 与 `index.*`；多个候选文件时**报冲突**不选择 |
| 4 | 静态路由关联（hybrid） | 与静态路由同规范化 URL 且**唯一**同组件时复用；多个不同组件时报冲突 |
| 5 | 约定式查找 | `menuComponentDirs` 下补扩展名与 `index.*`；多个候选报冲突不选择 |

**冲突**（多个有效候选）时不猜测：记录 `componentStatus=conflict`，Debug 日志给出候选列表，索引降级到菜单 JSON 节点。

## 8. URL 规范化

| 原始 URL | 规范化结果 |
| --- | --- |
| `/system/user` | `/system/user` |
| `system/user` | `/system/user` |
| `/system/user/` | `/system/user` |
| `#/system/user` | `/system/user`（保留 `raw`） |
| `/system/user?id=123` | `/system/user`（query 保留在 `raw`） |
| `/front-ocr/form/extract` + prefix `/front-ocr` | `/form/extract` |
| `/x/front-ocr/form` + prefix `/front-ocr` | `/x/front-ocr/form`（只按完整路径边界移除） |

## 9. qiankun / 微前端 URL 前缀配置

```json
{
  "routerJump.menuUrlPrefixes": ["/front-ocr", "/new-trade"]
}
```

- 前缀必须是完整路径段（`/front-ocr/...` 或恰好 `/front-ocr`），不会误删 URL 中间的相似字符串。
- 移除前缀后的路径用于组件匹配；原始 URL 仍保存在 `menuUrlRaw`，可搜索、可复制。

## 10. 组件无法解析时的处理

1. 保留中文搜索索引（可搜标题、层级、URL）。
2. QuickPick description 显示“（组件未定位 · 跳转菜单/定义位置）”。
3. 回车打开菜单 JSON 中该节点的**所在行**（不是第一行）。
4. Debug 日志输出 `stage=menu-component reason=component-not-located` 与原始组件说明符。
5. 修复方式：在 `menuUrlMap` 中配精确映射，或设置 `menuFields.component` 指定组件字段，或把文件放到约定目录。

## 11. 索引合并与去重（hybrid）

- **仅当** 同项目根 + 同规范化 URL + 同组件文件时才合并为 `source: "merged"`；静态标题为主，菜单标题进入 `altTitles`（可被搜索）。
- 同名不同 URL、不同项目同 URL、不同组件同名的菜单**全部保留**，不按标题去重。
- 同文件 + 同 URL + 同组件的重复菜单节点去重，标题合并为 `altTitles`。

## 12. 菜单更新与监听

- 菜单文件创建 / 修改 / 删除：watcher 300ms 防抖后自动重扫（含组件文件增删）。
- 组件文件新增：原先降级的菜单会自动恢复为组件跳转。
- 修改 `routerJump.menuFiles` / 字段映射 / URL 映射：配置变更后自动重置，下次命令或“刷新路由索引”生效。
- 也可随时执行命令 **“刷新路由索引”**（`router-jump.refreshIndex`）。
- **JSON 格式错误**：输出 WARN 错误日志；保留上一次成功解析的菜单索引并标记 `menuStale`；
  不影响静态路由索引；文件修复后自动恢复。

## 13. 日志

开启 `routerJump.debug` 后，输出统计（均来自真实数据）：

```
[router-jump][INFO][MENU] 菜单文件发现：1 个 → .vscode/router-title-jump.menu.json
[router-jump][INFO][MENU] 菜单加载：.vscode/router-title-jump.menu.json root=data.menus nodes=160 valid=120 dirs=40 resolved=100 fallback=20
[router-jump][DEBUG][STATS] [MENU] 菜单文件=1 节点=160 有效菜单=120 目录=40 无标题=0 组件解析=100 降级=20 冲突=0
[router-jump][DEBUG][DIAG] 诊断 file=... line=5 title="产品信息管理" component="" stage=menu-component reason=component-not-located
```

不记录接口响应全文、Token、Cookie、用户身份等敏感信息。

## 14. 功能边界

- 只做静态解析本地 JSON；不请求接口、不自动登录、不执行项目代码。
- 不展开 `import.meta.glob` / `require.context` 类动态路由。
- 菜单组件路径解析失败时只能降级到 JSON 节点（或 `menuUrlMap` 显式修复）；不会盲搜整个项目。
- 约定式查找只在配置的 `menuComponentDirs` 下按固定模式查找，不递归模糊搜索。
- 多个菜单文件路径分别解析，不合并成一个菜单树。
- 工作区外菜单文件需用绝对路径配置在 `menuFiles` 中。
