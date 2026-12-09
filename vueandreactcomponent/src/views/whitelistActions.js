import {
  discardApplication, downloadAttachment, downloadWhitelist, postWhitelist, restartApplication, whitelistUrls
} from '../api/whitelist'
import { APPROVAL, FLOW, settings } from '../config/whitelist'
import { discardError, downloadFile, queryPayload, restartError, validateQuery } from '../utils/whitelist'

export default {
  data() {
    return {
      applyVisible: false,
      excelBusy: false,
      attachmentBusy: false,
      rowAction: null,
      queryBusy: false
    }
  },
  methods: {
    discardError,
    restartError,
    showRestart(row) {
      return row.approvalStatus === APPROVAL.DRAFT && row.transType === FLOW.NORMAL
    },
    rowLoading(name, row) {
      return Boolean(this.rowAction && this.rowAction.name === name && this.rowAction.id === row.applySerialNo)
    },
    async exportExcel(form, { url = whitelistUrls.excel, approvalUrl = whitelistUrls.excelApproval } = {}) {
      if (this.excelBusy) return
      const query = queryPayload(form)
      const error = validateQuery(query)
      if (error) return this.$message.warning(error)
      this.excelBusy = true
      try {
        if (settings.excelDownloadNeedApproval) {
          const { approvalNo } = await postWhitelist(approvalUrl, query)
          this.$message.success('Excel下载审批申请已提交，申请编号 ' + approvalNo)
        } else {
          const file = await downloadWhitelist(url, query, '非实时高龄购买白名单.xlsx')
          downloadFile(file.blob, file.name)
        }
      } catch (error) {
        this.$message.error(error.message)
      } finally {
        this.excelBusy = false
      }
    },
    async downloadFiles(rows) {
      if (this.attachmentBusy) return
      if (!rows.length) return this.$message.warning('请选择需要下载附件的数据。')
      const available = rows.filter(row => row.hasAttachment)
      if (!available.length) return this.$message.warning('请勾选包含附件的数据。')
      this.attachmentBusy = true
      try {
        let downloaded = 0
        let lastError
        for (const row of available) {
          try {
            const file = await downloadAttachment(row.applySerialNo)
            downloadFile(file.blob, file.name)
            downloaded += 1
          } catch (error) {
            lastError = error
          }
        }
        if (lastError) {
          const prefix = downloaded ? '已下载 ' + downloaded + ' 个附件，部分附件下载失败。' : ''
          this.$message.error(prefix + lastError.message)
        }
      } finally {
        this.attachmentBusy = false
      }
    },
    async runRowAction(name, row) {
      if (this.queryBusy || this.rowAction) return
      const discarding = name === 'discard'
      const error = discarding ? discardError(row) : restartError(row)
      if (error) return this.$message.warning(error)
      this.rowAction = { name, id: row.applySerialNo }
      try {
        if (discarding) {
          try {
            await this.$confirm('确认废弃该笔审批流程吗？废弃后不可恢复。', '废弃确认', {
              type: 'warning', confirmButtonText: '确认废弃', cancelButtonText: '取消', closeOnClickModal: false
            })
          } catch {
            return
          }
          await discardApplication(row.applySerialNo)
          this.$message.success('审批流程已废弃')
        } else {
          const result = await restartApplication(row.applySerialNo)
          if (result.paperlessSent) this.$message.success('审批已重新发起')
          else this.$message.warning('去纸化发送失败，申请记录已保存，仍为待发起')
        }
        if (!this._isDestroyed) await this.refreshList()
      } catch (error) {
        this.$message.error(error.message)
      } finally {
        this.rowAction = null
      }
    }
  }
}
