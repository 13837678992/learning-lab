<template>
  <section class="whitelist-element" aria-label="白名单独立管理">
    <el-form class="query-form" :model="filters" label-width="110px" size="small" @submit.native.prevent="search">
      <el-form-item v-for="field in queryFields" :key="field.prop" :label="field.label" :prop="field.prop">
        <el-input v-if="field.type === 'input'" :id="field.prop" v-model="filters[field.prop]"
          :placeholder="'请输入' + field.label" clearable />
        <el-select v-else-if="field.type === 'select'" :id="field.prop" v-model="filters[field.prop]"
          :placeholder="'请选择' + field.label" filterable clearable>
          <el-option v-for="option in field.selectList || dictionaries[field.tcKey]" :key="option.key"
            :label="option.val" :value="option.key" />
        </el-select>
        <OrganizationSelect v-else-if="field.type === 'selectTree'" :id="field.prop" v-model="filters[field.prop]" />
        <el-date-picker v-else :id="field.prop" v-model="filters[field.prop]" :placeholder="'请选择' + field.label"
          type="date" value-format="yyyyMMdd" :picker-options="dateOptions(field.prop)" clearable />
      </el-form-item>
    </el-form>

    <div class="query-buttons">
      <el-button type="primary" size="small" :loading="queryBusy" :disabled="listBusy" @click="search">查询</el-button>
      <el-button size="small" :disabled="listBusy" @click="reset">重置</el-button>
      <el-button size="small" :disabled="listBusy" @click="applyVisible = true">新增</el-button>
      <el-button size="small" :loading="excelBusy" @click="exportExcel(filters)">下载Excel</el-button>
      <el-button size="small" :loading="attachmentBusy" @click="downloadFiles(selected)">下载附件</el-button>
    </div>

    <el-table ref="table" v-loading="queryBusy" :data="rows" row-key="applySerialNo"
      size="small" border @selection-change="selected = $event">
      <el-table-column type="selection" align="center" width="55" />
      <el-table-column v-for="column in listColumns" :key="column.prop" :prop="column.prop" :label="column.label"
        :min-width="column.minWidth" align="center" show-overflow-tooltip>
        <template slot-scope="{ row }">{{ cellText(column, row) }}</template>
      </el-table-column>
      <el-table-column label="操作" fixed="right" width="212" align="center">
        <template slot-scope="{ row }">
          <el-button type="text" size="mini" :disabled="listBusy" :loading="rowLoading('discard', row)"
            :class="{ 'unavailable-action': discardError(row) }" :title="discardError(row)"
            @click="runRowAction('discard', row)">废弃</el-button>
          <el-button type="text" size="mini" :disabled="!row.hasAttachment || attachmentBusy"
            @click="downloadFiles([row])">附件下载</el-button>
          <el-button v-if="showRestart(row)" type="text" size="mini" :disabled="listBusy"
            :loading="rowLoading('restart', row)" :class="{ 'unavailable-action': restartError(row) }"
            :title="restartError(row)" @click="runRowAction('restart', row)">重新发起</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="pagination">
      <el-pagination
        :current-page="pageNo" :page-sizes="[10, 20, 50]" :page-size="pageSize" :total="total"
        :disabled="listBusy" background layout="total, sizes, prev, pager, next, jumper"
        @current-change="changePage" @size-change="changeSize"
      />
    </div>
    <WhitelistApplyDialog :visible.sync="applyVisible" @saved="refreshList" />
  </section>
</template>

<script>
import OrganizationSelect from '../components/OrganizationSelect.vue'
import WhitelistApplyDialog from '../components/WhitelistApplyDialog.vue'
import { queryWhitelist } from '../api/whitelist'
import { dictionaries } from '../config/whitelist'
import { defaultQuery, dictionaryText, listColumns, queryDateOptions, queryFields, queryPayload, validateQuery } from '../utils/whitelist'
import actions from './whitelistActions'

export default {
  name: 'WhitelistElement',
  components: { OrganizationSelect, WhitelistApplyDialog },
  mixins: [actions],
  data() {
    return {
      dictionaries, queryFields, listColumns,
      filters: defaultQuery(), applied: null, rows: [], selected: [],
      pageNo: 1, pageSize: 10, total: 0
    }
  },
  computed: {
    listBusy() { return this.queryBusy || Boolean(this.rowAction) }
  },
  mounted() {
    this.search()
  },
  methods: {
    dateOptions(prop) {
      return queryDateOptions(this.filters, prop === 'applyStartDate')
    },
    cellText(column, row) {
      if (column.format) return column.format(row) || '-'
      const value = column.needGetVal ? dictionaryText(column.tcKey, row[column.prop]) : row[column.prop]
      return value === '' || value == null ? '-' : value
    },
    search() {
      if (!this.listBusy) return this.load(this.filters, 1)
    },
    reset() {
      if (this.listBusy) return
      this.filters = defaultQuery()
      return this.search()
    },
    refreshList() {
      return this.load(this.applied || this.filters, this.pageNo)
    },
    changePage(page) {
      if (!this.listBusy && page !== this.pageNo) return this.load(this.applied, page)
    },
    changeSize(size) {
      if (!this.listBusy && size !== this.pageSize) return this.load(this.applied, 1, size)
    },
    async load(form, pageNo, pageSize = this.pageSize) {
      if (this.queryBusy || !form) return
      const query = queryPayload(form)
      const error = validateQuery(query)
      if (error) return this.$message.warning(error)
      this.queryBusy = true
      try {
        const result = await queryWhitelist({ ...query, pageNo, pageSize })
        if (this._isDestroyed) return
        this.applied = query
        this.pageSize = pageSize
        this.pageNo = pageNo
        this.rows = result.records
        this.total = result.total
        this.$refs.table.clearSelection()
      } catch (error) {
        if (!this._isDestroyed) this.$message.error(error.message)
      } finally {
        this.queryBusy = false
      }
    }
  }
}
</script>

<style scoped>
.whitelist-element {
  min-width: 0;
}
.query-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 265px), 1fr));
  gap: 0 16px;
}
.query-form .el-form-item {
  min-width: 0;
  margin-bottom: 12px;
}
.query-form .el-select,
.query-form .el-date-editor {
  width: 100%;
}
.query-buttons {
  margin: 4px 0 14px;
}
.pagination {
  margin-top: 14px;
  overflow-x: auto;
}
.unavailable-action:not(:hover) {
  color: #6b7788;
}
</style>
