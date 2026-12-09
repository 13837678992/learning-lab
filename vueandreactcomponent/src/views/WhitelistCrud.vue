<template>
  <section class="app-container" aria-label="白名单配置式管理">
    <Crud ref="crud" :crud-config="crudConfig" @query-loading="queryBusy = $event" />
    <WhitelistApplyDialog :visible.sync="applyVisible" @saved="refreshList" />
  </section>
</template>

<script>
import Crud from '../components/Crud/index.vue'
import OrganizationSelect from '../components/OrganizationSelect.vue'
import WhitelistApplyDialog from '../components/WhitelistApplyDialog.vue'
import { postWhitelist, whitelistUrls } from '../api/whitelist'
import { dictionaries } from '../config/whitelist'
import { defaultQuery, listColumns, queryDateOptions, queryFields, queryPayload, validateQuery, visibleOrgTree } from '../utils/whitelist'
import actions from './whitelistActions'

export default {
  name: 'WhitelistCrud',
  components: { Crud, WhitelistApplyDialog },
  mixins: [actions],
  data() {
    const queryUrlConfig = {
      url: whitelistUrls.paging,
      type: 'post',
      validate: validateQuery,
      request: ({ pageNo, pageSize, ...form }) => postWhitelist(queryUrlConfig.url, { ...queryPayload(form), pageNo, pageSize })
    }
    const downloadUrlConfig = { url: whitelistUrls.excel, type: 'post', approvalUrl: whitelistUrls.excelApproval }
    const queryDisabled = () => this.queryBusy || Boolean(this.rowAction)
    return {
      crudConfig: {
        dictionaries,
        formConfig: {
          queryFormConfig: {
            defaultForm: defaultQuery(),
            responsive: true,
            size: 'small',
            labelWidth: 110,
            buttonShowList: [
              {
                name: 'query', buttonName: '查询', buttonType: 'primary',
                disabled: queryDisabled, loading: () => this.queryBusy,
                method: () => this.$refs.crud.submit()
              },
              { name: 'reset', buttonName: '重置', disabled: queryDisabled, method: () => this.$refs.crud.resetQuery() },
              { name: 'add', buttonName: '新增', disabled: queryDisabled, method: () => { this.applyVisible = true } },
              {
                name: 'download', buttonName: '下载Excel', showMethod: () => true,
                loading: () => this.excelBusy, disabled: () => this.excelBusy,
                method: data => this.exportExcel(data, downloadUrlConfig)
              },
              {
                name: 'attachments', buttonName: '下载附件', loading: () => this.attachmentBusy,
                disabled: () => this.attachmentBusy, method: () => this.downloadFiles(this.$refs.crud.multipleSelection)
              }
            ],
            formList: queryFields.map(field => {
              const control = { ...field, width: '100%', showWordLimit: false }
              if (field.type === 'selectTree') {
                control.control = OrganizationSelect
                control.controlProps = {
                  treeData: visibleOrgTree, labelProp: 'name', childrenProp: 'children', nodeKey: 'code', showKey: true
                }
              }
              if (field.type === 'date') {
                control.isStartDate = field.prop === 'applyStartDate'
                control.startDateProp = 'applyStartDate'
                control.endDateProp = 'applyEndDate'
                control.datePickerOptions = form => queryDateOptions(form, control.isStartDate)
              }
              return control
            })
          }
        },
        tableConfig: {
          rowKey: 'applySerialNo',
          needTableMul: true,
          reserveSelection: false,
          showIndex: false,
          size: 'small',
          paginationDisabled: () => Boolean(this.rowAction),
          needTableButton: true,
          operationWidth: 212,
          tableButtonList: [
            {
              name: 'common', buttonName: '废弃', reason: this.discardError, disabled: queryDisabled,
              loading: row => this.rowLoading('discard', row), method: row => this.runRowAction('discard', row)
            },
            {
              name: 'common', buttonName: '附件下载',
              disabled: row => !row.hasAttachment || this.attachmentBusy,
              method: row => this.downloadFiles([row])
            },
            {
              name: 'common', buttonName: '重新发起', showMethod: this.showRestart, reason: this.restartError,
              disabled: queryDisabled, loading: row => this.rowLoading('restart', row), method: row => this.runRowAction('restart', row)
            }
          ],
          tableColumns: listColumns.map(column => ({
            ...column, showOverflowTooltip: true,
            render: column.format ? (h, { row }) => h('span', column.format(row) || '-') : undefined
          }))
        },
        urlConfig: { queryUrlConfig, downloadUrlConfig }
      }
    }
  },
  methods: {
    refreshList() {
      return this.$refs.crud.queryTableData()
    }
  }
}
</script>

<style scoped>
.app-container {
  min-width: 0;
}
</style>
