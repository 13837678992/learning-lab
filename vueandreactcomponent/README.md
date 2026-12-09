# vueandreactcomponent

本项目是 Vue 2 + Element UI 的业务模拟工程，用于页面展示和后续正式项目迁移参考。当前新增「非实时高龄购买白名单管理」功能，包含 Crud 配置式与 Element 独立实现两套页面。

## 启动与验证

```bash
npm install
npm run serve       # 本地开发
npm run lint        # 代码检查
npm run build       # 生产构建
node --test tests/whitelist.mock.js   # Mock 接口业务测试
```

项目实际使用 `@vue/cli-service 5`（Webpack 5）与 Vue 2.6、Element UI 2.15。本次开发保持现有构建环境不变，未升级技术栈，未引入路由、Vuex 或新的 Mock 依赖。

## 两套页面的区别

- `src/views/WhitelistCrud.vue`：复用项目已有的 `src/components/Crud` 配置式组件，通过 `crudConfig.formConfig / tableConfig / urlConfig` 配置查询项、按钮、表格列、字典和接口。查询、分页、勾选、刷新均通过 Crud 对外方法完成。
- `src/views/WhitelistElement.vue`：完全使用 Element UI 原生组件手写查询、表格、分页、多按钮与勾选，不依赖 Crud 组件。
- 两套页面共用同一份 Mock 数据、API、业务工具、新增审批弹窗和机构选择组件；切换 Tab 后重新查询，新增或废弃的数据会立即体现在另一页面。
- `App.vue` 默认展示 Crud 配置式页面。为不影响原有功能，保留了既有的「月度策略报告」Tab。

## Mock 数据与模拟权限

Mock 实现位于 `src/mock/whitelist.js`，数据保存在模块内存中，浏览器刷新后恢复初始 42 条记录。数据覆盖全部审批状态、正常/废弃流程、已投保/未投保、已归档已用/未用、不同申请人、不同机构权限、有效/过期审批、真实附件、在售/停售产品及多保险公司/产品/计划/机构/员工。

当前模拟登录用户：`000101 沈经办`，所属机构 `0110 城中支行`。

- 可查询/下载：本级 `0110` 及下级 `0111 人民路网点`、`0112 滨江网点`。
- 无权限机构：`0121 高新网点` 及上级 `0100 华东分行`，查询、下载和越权营销人选择均会被 Mock 拒绝。
- 可看到机构范围内其他申请人（如 `000102 顾经办`）发起的审批，但废弃和重新发起仅限申请人本人。
- 机构树默认只展示当前用户本级及下级节点。

## 调试开关

调试开关独立于业务按钮，在浏览器控制台使用：

```js
whitelistMock.nextPaperlessFailure()          // 下一次新增/重新发起的去纸化发送失败
whitelistMock.nextPaperlessSuccess()          // 恢复下一次发送成功
whitelistMock.setExcelApproval(true)          // 切换为 Excel 下载审批申请模式
whitelistMock.setExcelApproval(false)         // 恢复直接下载
whitelistMock.lastPaperlessRequest()          // 查看最近一次去纸化请求（姓名已脱敏）
whitelistMock.simulateInsurance('accepted', { applySerialNo, prePolicyId, age })
whitelistMock.simulateInsurance('cancelled', { applySerialNo, prePolicyId })
whitelistMock.simulateInsurance('underwritingFailed', { applySerialNo })
```

去纸化失败用于验证「申请记录已保存、状态仍为待发起、允许后续重新发起」：先执行 `nextPaperlessFailure()`，再新增或重新发起，页面会明确提示记录已保存。

Excel 审批模式也可直接修改 `src/config/whitelist.js` 中的 `settings.excelDownloadNeedApproval`。开关为 `true` 时提交下载申请并返回申请编号，后续审批及文件领取流程不在本模拟范围内。

## 正式接口替换位置

- `src/api/whitelist.js`：集中定义 `BASE_URL` 与 `whitelistUrls`，所有页面仅通过该文件调用接口；统一响应解包 `unwrapWhitelist` 和 Blob 错误处理也在该文件。
- `src/mock/whitelist.js`：移除该文件在 `src/main.js` 中的导入即可停用模拟拦截，无需修改页面。
- `src/config/whitelist.js`：字典、系统参数、机构树、员工、产品和计划集中配置。
- FormData 数组字段 `approvalIds`、`acceptIds` 采用 `JSON.stringify` 序列化，Mock 按相同方式解析；对接正式接口时只需保持或统一修改这一约定。
- 分页请求为 `pageNo/pageSize`，响应为 `{ errorCode, errorMsg, data: { records, total } }`，属于模拟约定。

## Crud 配置模板兼容情况

`src/components/Crud` 为项目已有组件，本次未改动其通用实现。配置结构与需求一致：

```js
crudConfig = {
  dictionaries,
  formConfig: {
    queryFormConfig: {
      defaultForm,
      buttonShowList,
      formList
    }
  },
  tableConfig: {
    rowKey: 'applySerialNo',
    needTableMul: true,
    tableColumns
  },
  urlConfig: {
    queryUrlConfig,
    downloadUrlConfig
  }
}
```

- 查询项支持 `type / prop / label / selectList / tcKey / focusMethod / cache / required / class / width / multiple / collapseTags / isStartDate / startDateProp / endDateProp / disabledDateNum / dateUnit / labelProp / childrenProp / nodeKey / treeData` 等既有属性；本功能实际使用 `type / prop / label / selectList / tcKey / width / isStartDate / startDateProp / endDateProp`，机构控件通过 `control + controlProps` 复用 `OrganizationSelect`，日期联动通过 `datePickerOptions` 注入统一校验。
- 查询按钮通过 `buttonShowList` 配置，自定义按钮支持 `name / buttonName / method(data) / showMethod / disabled / loading`。
- 表格列支持 `prop / label / needGetVal / tcKey / minWidth / showOverflowTooltip / render`；操作列通过 `tableButtonList` 配置，支持 `showMethod / reason / disabled / loading / method`。
- `urlConfig.queryUrlConfig` 支持自定义 `request` 与 `validate`，用于复用共享 API 和日期校验。
- 对外方法：`submit()`、`resetQuery()`、`queryTableData()`；对外数据：`multipleSelection`。

## 原始需求歧义与模拟项目暂定规则

1. 日期必填：客户姓名、客户号、投保单号均为空时，起止日期必填；任一标识符存在时允许日期为空；填写一端则另一端必填；仅按日期查询时限一年，默认最近一个月。规则集中在 `validateQueryDates`。
2. 产品与计划：需求正文写“全部必填”，接口文档写“至少填写一种”，模拟项目按接口文档实现；仅选计划时由 Mock 根据计划所属产品解析产品代码用于重复校验。
3. 重复申请：同一客户号、产品代码、营销人工号下，只有「已归档且已关联投保单号」或「流程状态废弃」的历史记录允许再次发起；过期审批不自动放行。
4. 审批可用性：白名单展示只取“已归档 + 流程正常”，与是否仍在有效期、是否已投保区分；有效期止日按本地日期加 10 天计算，截止当天有效。
5. 重新发起：沿用原流水号和原有效期，不弹出可编辑表单；是否需要重算有效期待正式确认。
6. 申请简述的“100 个汉字”按 100 个字符实现；纯空格不允许提交。
7. 附件模拟真实 File/Blob，下载使用 Object URL 并及时释放；去纸化失败由调试开关控制，不使用随机失败。
8. 原始接口文档中删除接口与新增接口均为 `/add`，存在冲突，模拟项目暂用 `/discard`。
9. 错误信息 JSON 不会被当作附件内容下载；Excel 为真实 xlsx 文件，客户号、员工号、机构代码和投保单号按字符串导出。
10. 审批人与受理人两组之间是否允许重复未明确，模拟项目暂不限制；同组不可重复且每组 1 至 3 人。

## 文件结构

```
src/
├── api/whitelist.js                 接口地址与请求封装
├── config/whitelist.js              字典、参数、机构、员工、产品、计划
├── mock/whitelist.js                Axios 适配层 Mock 与调试开关
├── utils/whitelist.js               脱敏、校验、日期、权限、下载等公共方法
├── components/
│   ├── Crud/                        项目已有的配置式组件（本次复用）
│   ├── OrganizationSelect.vue       机构手工输入 + 树形选择
│   └── WhitelistApplyDialog.vue     共用新增审批弹窗
├── views/
│   ├── WhitelistCrud.vue            配置式页面
│   ├── WhitelistElement.vue         原生 Element 页面
│   └── whitelistActions.js          两页面共用的下载、废弃、重新发起动作
├── App.vue                          两个业务页面 Tab 接入
└── main.js                          注册 Element UI 并加载 Mock
```
