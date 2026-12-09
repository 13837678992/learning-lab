<template>
  <div class="crud-container">
    <!-- 查询表单 -->
    <div class="form-container">
      <Form :formConfig="formConfig.queryFormConfig" :dictionaries="crudConfig.dictionaries"
        ref="queryForm" key="queryForm" />
    </div>
    <div class="table-container">
      <el-table
        v-loading="queryLoading"
        :size="tableConfig.size"
        :data="tableData"
        border
        ref="multipleTable"
        @selection-change="handleSelectionChange"
        :row-key="tableConfig.rowKey || ''"
        :style="tableConfig.needRowsDrap == true ? 'width: 100%;cursor:move' : 'width:100%'"
        :class="tableConfig.tableClass || ''"
        @expand-change="expandChange"
        :tree-props="{ children: 'children', hasChildren: 'hasChildren' }"
      >
        <el-table-column
          align="center"
          type="expand"
          width="55"
          fixed="left"
          v-if="tableConfig.needTableExpand && tableData.length > 0"
        >
          <template slot-scope="scope">
            <slot :name="tableConfig.expandName" :row="scope.row"></slot>
          </template>
        </el-table-column>
        <el-table-column
          align="center"
          type="selection"
          width="55"
          :reserve-selection="!!tableConfig.rowKey && tableConfig.reserveSelection !== false"
          v-if="tableConfig.needTableMul && tableData.length > 0"
        ></el-table-column>
        <el-table-column
          align="center"
          type="index"
          width="55"
          label="序号"
          fixed="left"
          v-if="tableConfig.showIndex !== false && tableData.length > 0"
        ></el-table-column>
        <el-table-column
          v-for="item in tableConfig.tableColumns"
          :key="item.prop"
          :prop="item.prop"
          :label="item.label"
          align="center"
          :sortable="item.sortable ? item.sortable : false"
          :show-overflow-tooltip="item.showOverflowTooltip"
          :min-width="
            item.minWidth
              ? item.minWidth
              : flexColumnWidth(
                  item.prop,
                  tableData,
                  item.label,
                  item.needGetVal,
                  item.tcKey || item.selectList,
                )
          "
          :fixed="item.fixed ? item.fixed : false"
        >
          <template slot-scope="scope">
            <render v-if="item.render" :render="item.render" :scope="scope"></render>
            <div
              v-else-if="item.expand"
              class="expandable-content"
              :style="{ '-webkit-box-orient': 'vertical' }"
            >
              <div
                :ref="item.prop + '_' + scope.row.id"
                :class="{
                  'content-collapse': !scope.row[`expand${item.prop}`],
                  'content-expanded': scope.row[`expand${item.prop}`],
                }"
              >
                {{ scope.row[item.prop] }}
              </div>
              <el-button
                v-if="scope.row[`${item.prop}Btn`]"
                type="text"
                size="mini"
                @click="toggleExpand(scope.row, item.prop)"
              >
                {{ scope.row[`expand${item.prop}`] ? '收起' : '展开' }}
              </el-button>
            </div>
            <span v-else :class="item.className ? item.className : ''">
              <span
                v-if="!!scope.row[`${item.prop}`] && scope.row[`${item.prop}`].toString().trim()"
              >
                <span v-if="item.needGetVal">
                  {{ getVal(item.tcKey || item.selectList, scope.row[`${item.prop}`]) }}
                </span>
                <span v-else-if="item.needAddDate">
                  {{ addDate(scope.row[`${item.prop}`]) }}
                </span>
                <span v-else-if="item.needAddTime">
                  {{ addTime(scope.row[`${item.prop}`]) }}
                </span>
                <span v-else-if="item.needGetDate">
                  {{ getDate(scope.row[`${item.prop}`]) }}
                </span>
                <span v-else-if="item.needGetDateTime">
                  {{ getDateTime(scope.row[`${item.prop}`]) }}
                </span>
                <span v-else>{{ scope.row[`${item.prop}`] }}</span>
              </span>
              <span v-else>-</span>
            </span>
          </template>
        </el-table-column>
        <el-table-column
          align="center"
          :label="tableConfig.tableConfigOpName || '操作'"
          :width="tableConfig.operationWidth"
          :min-width="getTableButtonWidth()"
          v-if="tableConfig.needTableButton"
          fixed="right"
        >
          <template slot-scope="scope">
            <span v-for="(item, index) in tableConfig.tableButtonList" :key="index">
              <el-button
                size="mini"
                type="text"
                style="margin-right: 5px"
                :disabled="buttonValue(item.disabled, scope.row)"
                :loading="buttonValue(item.loading, scope.row)"
                :class="{ 'unavailable-action': buttonValue(item.reason, scope.row) }"
                :title="buttonValue(item.reason, scope.row) || ''"
                v-if="!!item.showMethod ? item.showMethod(scope.row) : true"
                @click="buttonList[item.name || item].method(item, scope.row, scope.$index)"
              >
                {{
                  item.buttonName ||
                  (item.name && buttonList[item.name].name) ||
                  buttonList[item].name
                }}
              </el-button>
            </span>
          </template>
        </el-table-column>
      </el-table>
    </div>
    <!-- 分页 -->
    <div class="pagination-container" v-if="tableConfig.needPage != false">
      <el-pagination
        :current-page="currentPage"
        :disabled="queryLoading || buttonValue(tableConfig.paginationDisabled)"
        :page-sizes="[10, 20, 50]"
        :page-size="pageSize"
        :total="total"
        background
        layout="total, sizes, prev, pager, next, jumper"
        @current-change="currentPageChange"
        @size-change="pageSizeChange"
      />
    </div>
    <!-- 上传 -->
    <el-dialog
      center
      title="上传"
      :visible.sync="uploadDialogVisible"
      width="520"
      :show-close="true"
      :close-on-click-modal="false"
      v-if="uploadDialogVisible"
      append-to-body
      modal-append-to-body
      custom-class="commonFormDialog"
      top="2vh"
    >
      <div style="text-align: center">
        <el-upload
          class="upload-demo"
          action
          :show-file-list="false"
          accept=".xlsx, .xls"
          :http-request="uploadFile"
        >
          <el-button size="small" type="primary">点击上传</el-button>
          <div slot="tip" class="el-upload__tip">只能上传xlsx/xls文件</div>
        </el-upload>
      </div>
      <div slot="footer" class="dialog-footer">
        <el-button type="primary" @click="uploadDialogVisible = false">取消</el-button>
      </div>
    </el-dialog>
    <!-- 公共表单 -->
    <el-dialog
      center
      :title="commonFormTitle"
      :visible.sync="commonFormDialog"
      width="75%"
      :show-close="true"
      :close-on-click-modal="false"
      v-if="commonFormDialog"
      append-to-body
      modal-append-to-body
      ref="commonFormDialog"
      custom-class="commonFormDialog"
      top="2vh"
    >
      <div>
        <Form
          v-if="commonFormConfig.isHaveSlot"
          :formConfig="commonFormConfig"
          ref="commonForm"
          key="commonForm"
        >
          <template
            :slot="x.slotName"
            slot-scope="scope"
            v-for="x in commonFormConfig.formList.filter(z => z.slotName)"
          >
            <slot :name="x.slotName" :row="scope.row"></slot>
          </template>
        </Form>
        <Form v-else :formConfig="commonFormConfig" ref="commonForm" key="commonForm"></Form>
      </div>

      <div slot="footer" class="dialog-footer">
        <el-button @click="commonFormDialog = false">取消</el-button>
        <el-button @click="reset" v-if="commonFormConfig.needReset == false">重置</el-button>
        <el-button
          type="primary"
          @click="commonFormSumbit"
          v-if="commonFormConfig.needSubmit != false"
          >确定</el-button
        >
      </div>
    </el-dialog>
  </div>
</template>

<script>
import cloneDeep from 'lodash/cloneDeep'
import Form from './form.vue'
import render from './render.vue'
import { commonRequest, commonDownload, getVal, getDate, addDate, addTime } from './method'

const requestTimeout = 15000
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
export default {
  name: 'Crud',
  props: {
    crudConfig: {
      type: Object,
      required: true,
      default: () => {
        return {}
      },
    },
  },
  components: {
    render,
    Form,
  },
  watch: {
    crudConfig: {
      handler() {
        this.formConfig = cloneDeep(this.crudConfig.formConfig)
        this.tableConfig = cloneDeep(this.crudConfig.tableConfig)
        this.urlConfig = cloneDeep(this.crudConfig.urlConfig)
      },
      immediate: true,
      deep: true,
    },
    commonFormDialog: {
      handler(val) {
        if (val == false) {
          this.isMod = false
        }
      },
      immediate: true,
      deep: true,
    },
  },
  data() {
    return {
      formConfig: {},
      tableConfig: {},
      urlConfig: {},
      cloneDeepModData: {}, //克隆表格修改数据
      detailFormConfig: {}, //保存详情表单设置
      buttonList: {
        del: {
          name: '删除',
          method: (data, row, index) => {
            if (data.method) {
              data.method(row)
            } else {
              this.isMod = false
              this.currentTabaleIndex = index
              this.del(row)
            }
          },
        },
        mod: {
          name: '修改',
          method: (data, row, index) => {
            if (data.method) {
              data.method(row)
            } else {
              this.isMod = true
              this.currentTabaleIndex = index
              this.showCommonFormDialog('mod', data.buttonName || '修改', row)
            }
          },
        },
        detail: {
          name: '详情',
          method: (data, row, index) => {
            if (data.method) {
              data.method(row)
            } else {
              this.isMod = false
              this.currentTabaleIndex = index
              this.showCommonFormDialog('detail', data.buttonName || '详情', row)
            }
          },
        },
        common: {
          name: '默认',
          method: (data, row, index) => {
            if (data.method) {
              data.method(row)
            } else {
              this.isMod = false
              this.currentTabaleIndex = index
              this.$message.warning('默认按钮必须自定义方法')
            }
          },
        },
      },

      allModData: '', //保存修改所有参数
      detailData: '', //保存详情所有参数
      detailDialog: false, //新增弹窗显示
      commonFormDialog: false, //公共表单是否显示
      commonFormConfig: {}, //公共表单配置
      commonFormTitle: '', //公共表单标题
      currentCommonFormName: '', //公共表单配置名字
      currentTableIndex: '',
      currentCommonFormUrlName: '', //公共表单对应地址名字
      currentCommonFormDefaultForm: {}, //当前操作公共表单默认数据
      isMod: false, //当前公共表单操作是否是修改
      uploadDialogVisible: false, //上传弹窗配置
      multipleSelection: [], //表格多选数据
      tableData: [], //表格数据
      queryLoading: false,
      appliedQuery: null,
      currentPage: 1, // 当前页
      total: 0, // 总数
      pageSize: 10, //每页数量
    }
  },
  methods: {
    toggleExpand(row, field) {
      const expandField = `expand${field}`
      this.$set(row, expandField, !row[expandField])
    },
    //计算表格操作按钮宽度
    getTableButtonWidth() {
      let num = 0
      let sumStr = ''
      if ((this.tableConfig.tableButtonList || []).length > 0) {
        this.tableConfig.tableButtonList.forEach(item => {
          let str =
            item.buttonName ||
            (item.name && this.buttonList[item.name].name) ||
            this.buttonList[item].name
          sumStr = sumStr + str
        })

        num = sumStr.length * 19
      }
      return num + 20
    },

    //上传文件
    uploadFile(data) {
      console.log(data, 111)
      let fileType = ['xls', 'xlsx']
      if (!fileType.includes(data.file.name.split('.').reverse()[0])) {
        this.$message({
          message: '文件格式不正确,请重新上传',
          type: 'error',
        })
      } else {
        //获取地址和请求方式以及是否放在请求头
        if (!has(this.urlConfig, 'uploadUrlConfig')) {
          return this.$message.warning('请求配置不全,请核对')
        }
        let ruquestData = {} //请求配置
        let uploadUrlConfig = this.urlConfig.uploadUrlConfig
        let query = cloneDeep(this.$refs.queryForm.form)
        if (typeof this.urlConfig.uploadUrlConfig == 'function') {
          ruquestData = this.urlConfig.uploadUrlConfig(query)
        } else {
          ruquestData = {
            ...uploadUrlConfig,
            timeout: uploadUrlConfig.timeout || requestTimeout,
          }
        }
        if (!(ruquestData.url && ruquestData.type)) {
          return this.$message.warning('请求配置不全,请核对')
        }
        let params = new FormData()
        params.append(this.urlConfig.uploadUrlConfig.prop || 'file', data.file)
        commonRequest(
          ruquestData.url,
          ruquestData.type,
          params,
          ruquestData.needRequestHeader == true,
          ruquestData.timeout,
        )
          .then(res => {
            if (res.data.errorCode == '000000') {
              this.$message.success(res.data.errorMsg || '导入数据成功!')
              this.uploadDialogVisible = false
              this.queryTableData() //获取表格数据
            } else {
              this.$message.warning(res.data.errorMsg || '导入失败')
            }
          })
          .catch(error => this.$message.warning(error.message || '导入失败'))
      }
    },
    //计算表单宽度
    getCommonFormWidth(data) {
      if (data.width) {
        return data.width
      } else {
        let row = ((data.row && data.row > 3 ? 3 : data.row) || 2).toString()
        let newWidth = row * (Number(data.labelWidth) + 230 + 12) + 50 + 50 + 'px' //弹窗两个padding+表单一个padding
        console.log(newWidth)
        return newWidth
      }
    },
    //重置
    reset() {
      this.$refs.commonForm.$refs.form.resetFields()
    },
    //表格展开
    expandChange(row, expandedRows) {
      //判断是展开还是关闭
      if (expandedRows.length > 0) {
        // if (expandedRows.length > 1) {
        //   this.$nextTick(() => {
        //     this.$refs.multipleTable.toggleRowExpansion(expandedRows[0])
        //   })
        // }
        let key = this.tableConfig.rowKey
        let index = expandedRows.findIndex(x => x[key] == row[key])
        if (index >= 0) this.$emit('expandChange', row)
      }
    },
    //码值转码
    getVal(key, value) {
      const dictionaries = this.crudConfig.dictionaries || this.$store?.state?.common?.dictList || {}
      return getVal(Array.isArray(key) ? key : dictionaries[key], value)
    },
    buttonValue(value, row) {
      return typeof value === 'function' ? value(row) : value
    },

    //处理日期
    addDate(a) {
      return addDate(a)
    },
    //处理时间
    addTime(a) {
      return addTime(a)
    },
    //获取日期
    getDate(a) {
      return getDate(a, true)
    },
    //获取日期时间
    getDateTime(a) {
      return getDate(a)
    },

    // 自适应表格列宽
    flexColumnWidth(prop, tableData, label, needGetVal, data) {
      // prop为该列的字段名(传字符串);tableData为该表格的数据源
      prop = prop + ''
      if (!tableData || !tableData.length || tableData.length === 0 || tableData === undefined) {
        return
      }
      if (!prop || !prop.length || prop.length === 0 || prop === undefined) {
        return
      }
      // 获取该列中最长的数据(内容)
      let columnContent = (this.tableData[0][prop] && this.tableData[0][prop].toString()) || ''
      this.tableData.forEach(x => {
        let nowStr = x[prop] + ''
        if (x[prop] && !!needGetVal) {
          nowStr = this.getVal(data, x[prop]) + ''
        }
        if (nowStr.length > columnContent.length) {
          columnContent = nowStr
        }
      })
      let flexWidth = this.getContentWidth(columnContent)
      //判断表头大小
      flexWidth = label.length * 25 > flexWidth ? label.length * 25 : flexWidth
      if (flexWidth > 260) {
        // 设置最大宽度
        flexWidth = 260
      }
      if (flexWidth < 90) {
        // 设置最小宽度
        flexWidth = 90
      }
      return flexWidth + 'px'
    },
    //表格多选触发
    handleSelectionChange(val) {
      this.multipleSelection = val
    },
    //点击查询按钮触发
    submit() {
      if (this.urlConfig.queryUrlConfig?.request) {
        return this.runConfiguredQuery(this.$refs.queryForm.form, 1)
      }
      this.currentPage = 1
      this.queryTableData() //获取表格数据
      this.$nextTick(() => {
        this.multipleSelection = []
        this.$refs.multipleTable.clearSelection()
      })
    },
    //分页页数改变
    currentPageChange(val) {
      if (this.urlConfig.queryUrlConfig?.request) {
        if (val !== this.currentPage) return this.runConfiguredQuery(this.appliedQuery, val)
        return
      }
      this.currentPage = val
      this.queryTableData() //获取表格数据
    },
    //分页条数改变
    pageSizeChange(val) {
      if (this.urlConfig.queryUrlConfig?.request) {
        if (val !== this.pageSize) return this.runConfiguredQuery(this.appliedQuery, 1, val)
        return
      }
      this.pageSize = val
      this.currentPage = 1
      this.queryTableData() //获取表格数据
    },
    //表格上传按钮点击触发
    showUploadDialog() {
      this.uploadDialogVisible = true
    },
    //下载excel
    download() {
      if (!has(this.urlConfig, 'downloadUrlConfig')) {
        return this.$message.warning('请求配置不全,请核对')
      }
      let ruquestData = {} //请求配置
      let query = cloneDeep(this.$refs.queryForm.form)
      let downloadUrlConfig = this.urlConfig.downloadUrlConfig
      let queryFormConfig = this.formConfig.queryFormConfig
      if (typeof this.urlConfig.downloadUrlConfig == 'function') {
        ruquestData = this.urlConfig.downloadUrlConfig(query)
      } else {
        ruquestData = {
          ...downloadUrlConfig,
          timeout: downloadUrlConfig.timeout || requestTimeout,
        }
      }
      if (!(ruquestData.url && ruquestData.type)) {
        return this.$message.warning('请求配置不全,请核对')
      }
      this.$refs.queryForm.$refs.form.validate(valid => {
        if (valid) {
          this.$refs.queryForm.downButton = true
          //判断是否需要变成number类型
          if (queryFormConfig.needNumPropList && Array.isArray(queryFormConfig.needNumPropList)) {
            for (let key in query) {
              if (queryFormConfig.needNumPropList.includes(key)) {
                query[key] = query[key] ? Number(query[key]) : ''
              }
            }
          }
          //处理数组是否变成字符串
          if (queryFormConfig.formList && Array.isArray(queryFormConfig.formList)) {
            queryFormConfig.formList.forEach(x => {
              if (x.needString == true && ['select', 'checkBox'].includes(x.type)) {
                query[x.prop] = Array.isArray(query[x.prop]) ? query[x.prop].join(',') : ''
              }
            })
          }
          commonDownload(ruquestData.url, ruquestData.type, {
            ...query,
            ...(downloadUrlConfig.data || {}),
          })
            .then(() => {
              this.$refs.queryForm.downButton = false
            })
            .catch(() => {
              this.$refs.queryForm.downButton = false
            })
        } else {
          setTimeout(() => {
            let isError = document.getElementsByClassName('is-error')
            isError[0].scrollIntoView({
              block: 'center',
              behavior: 'smooth',
            })
          })
          return false
        }
      })
    },
    resetQuery() {
      if (this.queryLoading) return
      this.$refs.queryForm.getForm()
      this.$refs.queryForm.$refs.form.clearValidate()
      return this.submit()
    },
    async runConfiguredQuery(form, pageNo, pageSize = this.pageSize) {
      if (this.queryLoading || !form) return
      const { request, validate } = this.urlConfig.queryUrlConfig
      const conditions = cloneDeep(form)
      const error = validate && validate(conditions)
      if (error) {
        this.$message.warning(error)
        return
      }
      this.queryLoading = true
      this.$emit('query-loading', true)
      try {
        const result = await request({ ...conditions, pageNo, pageSize })
        if (this._isDestroyed) return
        this.appliedQuery = conditions
        this.pageSize = pageSize
        this.currentPage = pageNo
        this.tableData = result.records
        this.total = result.total
        this.$refs.multipleTable.clearSelection()
      } catch (error) {
        if (!this._isDestroyed) this.$message.error(error.message)
      } finally {
        this.queryLoading = false
        this.$emit('query-loading', false)
      }
    },
    // 公共查询接口
    queryTableData() {
      if (this.urlConfig.queryUrlConfig?.request) {
        return this.runConfiguredQuery(this.appliedQuery || this.$refs.queryForm.form, this.currentPage)
      }
      this.$nextTick(() => {
        if (!has(this.urlConfig, 'queryUrlConfig')) {
          return this.$message.warning('请求配置不全,请核对')
        }
        this.tableData = []
        let query = cloneDeep(this.$refs.queryForm.form)
        let ruquestData = {} //请求配置
        let queryUrlConfig = this.urlConfig.queryUrlConfig
        let queryFormConfig = this.formConfig.queryFormConfig
        if (typeof this.urlConfig.queryUrlConfig == 'function') {
          ruquestData = this.urlConfig.queryUrlConfig(query)
        } else {
          ruquestData = {
            ...queryUrlConfig,
            timeout: queryUrlConfig.timeout || requestTimeout,
          }
        }
        if (!(ruquestData.url && ruquestData.type)) {
          return this.$message.warning('请求配置不全,请核对')
        }
        //判断是否需要分页
        if (this.tableConfig.needPage != false) {
          query = {
            ...query,
            pageSize: this.pageSize,
            pageNum: this.currentPage,
          }
        }
        //判断是否需要变成number类型
        if (queryFormConfig.needNumPropList && Array.isArray(queryFormConfig.needNumPropList)) {
          for (let key in query) {
            if (queryFormConfig.needNumPropList.includes(key)) {
              query[key] = query[key] ? Number(query[key]) : ''
            }
          }
        }
        //处理数组是否变成字符串
        if (queryFormConfig.formList && Array.isArray(queryFormConfig.formList)) {
          queryFormConfig.formList.forEach(x => {
            if (x.needString == true && ['select', 'checkBox'].includes(x.type)) {
              query[x.prop] = Array.isArray(query[x.prop]) ? query[x.prop].join(',') : ''
            }
          })
        }
        commonRequest(
          ruquestData.url,
          ruquestData.type,
          query,
          ruquestData.needRequestHeader == true,
          ruquestData.timeout,
        )
          .then(res => {
            if (res.data.errorCode == '000000') {
              if (this.tableConfig.needPage != false) {
                this.total = res.data.total || 0
              }
              let data = Array.isArray(res.data.data) ? res.data.data : []
              if (data.length == 0) {
                this.$message.warning('查询为空')
              }
              if (queryFormConfig?.dataTran) {
                this.tableData = queryFormConfig.dataTran(data)
              } else {
                this.tableData = data
              }
              console.log(this.tableData, ' this.tableData')
              if (this.formConfig.queryFormConfig.mounMeth) {
                setTimeout(() => {
                  this.tableData = this.formConfig.queryFormConfig.mounMeth.call(
                    this,
                    this.tableData,
                  )
                }, 0)
              }

              // this.$message.success(res.data.message || res.data.errorMsg || "成功")
            } else {
              this.total = 0
              this.$message.error(res.data.message || res.data.errorMsg || '失败')
            }
          })
          .catch(() => {})
      })
    },
    //显示公共表单
    showCommonFormDialog(name, title, data, formList) {
      let { formConfig } = this
      let currentCommonFormName = name + 'FormConfig'
      if (!has(formConfig, currentCommonFormName)) {
        return this.$message.warning('未找到表单对应配置')
      }
      let obj = {} //保存表单配置
      this.commonFormTitle = title
      let labelWidth =
        formConfig[currentCommonFormName].labelWidth ||
        this.getCommonFormLabelWidth(formConfig[currentCommonFormName].formList)
      let defaultForm = cloneDeep({
        ...data,
        ...formConfig[currentCommonFormName].defaultForm,
      })
      for (let key in defaultForm) {
        defaultForm[key] = [undefined, null].includes(defaultForm[key]) ? '' : defaultForm[key]
      }
      //判断是否有默认值
      if (!(Object.keys(defaultForm).length === 0 && defaultForm.constructor === Object)) {
        this.currentCommonFormDefaultForm = cloneDeep(defaultForm)
        obj = {
          ...formConfig[currentCommonFormName],
          defaultForm,
          labelWidth: labelWidth.toString(),
        }
      } else {
        obj = {
          ...formConfig[currentCommonFormName],
          labelWidth: labelWidth.toString(),
        }
      }
      if (Array.isArray(formList) && formList.length > 0) {
        obj.formList = formList
      }
      if (name.includes('detail') || name.includes('Detail')) {
        obj.needSubmit = false
      }
      this.currentCommonFormName = currentCommonFormName
      this.currentCommonFormUrlName = name + 'UrlConfig'
      this.commonFormConfig = obj
      console.log(this.currentCommonFormName, this.currentCommonFormUrlName, obj, '公共表单')
      this.commonFormDialog = true
    },

    //公共表单提交
    commonFormSumbit() {
      this.$nextTick(() => {
        this.$refs.commonForm.$refs.form.validate(valid => {
          if (valid) {
            let query = cloneDeep(this.$refs.commonForm.form)
            let {
              currentCommonFormDefaultForm,
              currentCommonFormName,
              currentCommonFormUrlName,
              formConfig,
              urlConfig,
              tableConfig,
            } = this
            console.log(tableConfig.needCheckMod, this.isMod)
            //判断是否有初始值
            let bol =
              tableConfig.needCheckMod !== false &&
              this.isMod == true &&
              !(
                Object.keys(currentCommonFormDefaultForm).length == 0 &&
                currentCommonFormDefaultForm.constructor == Object
              )
            if (bol) {
              let results = true
              let list = formConfig[currentCommonFormName].formList
              //判断是否修改
              if (Array.isArray(list) && list.length > 0) {
                list.forEach(x => {
                  if (x.needString) {
                    if (
                      has(query, x.prop) &&
                      has(currentCommonFormDefaultForm, x.prop) &&
                      query[x.prop].join(',') != currentCommonFormDefaultForm[x.prop]
                    ) {
                      results = false
                    }
                  } else {
                    if (
                      has(query, x.prop) &&
                      has(currentCommonFormDefaultForm, x.prop) &&
                      query[x.prop] != currentCommonFormDefaultForm[x.prop]
                    ) {
                      results = false
                    }
                  }
                })
              }
              if (results) {
                return this.$message.warning('未修改数据,不需要提交')
              }
            }
            //判断是否需要变成number类型
            if (
              has(formConfig[currentCommonFormName], 'needNumPropList') &&
              Array.isArray(formConfig[currentCommonFormName].needNumPropList) &&
              formConfig[currentCommonFormName].needNumPropList.length > 0
            ) {
              for (let key in query) {
                if (formConfig[currentCommonFormName].needNumPropList.includes(key)) {
                  query[key] = query[key] ? Number(query[key]) : ''
                }
              }
            }
            if (
              has(formConfig[currentCommonFormName], 'formList') &&
              Array.isArray(formConfig[currentCommonFormName].formList) &&
              formConfig[currentCommonFormName].formList.length > 0
            ) {
              formConfig[currentCommonFormName].formList.forEach(x => {
                if (x.needString == true && ['select', 'checkBox'].includes(x.type)) {
                  query[x.prop] = Array.isArray(query[x.prop]) ? query[x.prop].join(',') : ''
                }
              })
            }
            if (
              has(formConfig[currentCommonFormName], 'submitMethod') &&
              typeof formConfig[currentCommonFormName].submitMethod == 'function'
            ) {
              return this.isMod == true
                ? formConfig[currentCommonFormName].submitMethod(query, this.currentTableIndex)
                : formConfig[currentCommonFormName].submitMethod(query)
            }
            if (!has(urlConfig, this.currentCommonFormUrlName)) {
              return this.$message.warning('请求配置不全,请核对')
            }

            //获取地址和请求方式等参数配置
            let ruquestData = {} //请求配置
            if (typeof urlConfig[currentCommonFormUrlName] == 'function') {
              ruquestData = urlConfig[currentCommonFormUrlName](query)
            } else {
              ruquestData = {
                ...urlConfig[currentCommonFormUrlName],
                timeout: urlConfig[currentCommonFormUrlName].timeout || requestTimeout,
              }
            }
            if (!(ruquestData.url && ruquestData.type)) {
              this.$message.warning('请求配置不全,请核对')
            }
            if (has(urlConfig[currentCommonFormUrlName], 'data')) {
              query = {
                ...query,
                ...urlConfig[currentCommonFormUrlName].data,
              }
            } else {
              query = cloneDeep(query)
            }
            commonRequest(
              ruquestData.url,
              ruquestData.type,
              query,
              ruquestData.needRequestHeader,
              ruquestData.timeout,
            )
              .then(res => {
                if (res.data.errorCode == '000000') {
                  this.$message.success(res.data.message || res.data.errorMsg || '成功')
                  this.queryTableData() //获取表格数据
                  this.commonFormDialog = false
                } else {
                  this.$message.error(res.data.message || res.data.errorMsg || '失败')
                }
              })
              .catch(() => {})
          } else {
            setTimeout(() => {
              let isError = document.getElementsByClassName('is-error')
              isError[0].scrollIntoView({
                block: 'center',
                behavior: 'smooth',
              })
            })
            return false
          }
        })
      })
    },
    //表格删除按钮
    del(data) {
      this.$confirm('是否确认删除？', '温馨提示', {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }).then(() => {
        if (!has(this.urlConfig, 'delUrlConfig')) {
          return this.$message.warning('请求配置不全,请核对')
        }
        const delUrlConfig = this.urlConfig.delUrlConfig
        let query = {}
        if (has(delUrlConfig, 'data')) {
          if (Array.isArray(delUrlConfig.data) && delUrlConfig.data.length > 0) {
            delUrlConfig.data.map(x => {
              query[x] = data[x] || ''
            })
          } else {
            query[delUrlConfig.data] = data[delUrlConfig.data] || ''
          }
        } else {
          query = cloneDeep(data)
        }
        const ruquestData = typeof delUrlConfig === 'function'
          ? delUrlConfig(query)
          : { ...delUrlConfig, timeout: delUrlConfig.timeout || requestTimeout }
        if (!(ruquestData.url && ruquestData.type)) {
          return this.$message.warning('请求配置不全,请核对')
        }
        commonRequest(
          ruquestData.url,
          ruquestData.type,
          query,
          ruquestData.needRequestHeader,
          ruquestData.timeout,
        ).then(res => {
          if (res.data.errorCode == '000000') {
            this.$message.success(res.data.message || res.data.errorMsg || '成功')
            this.queryTableData() //获取表格数据
          } else {
            this.$message.error(res.data.message || res.data.errorMsg || '失败')
          }
        })
      })
    },
    //获取公共表单labelwidth
    getCommonFormLabelWidth(list) {
      let labelWidth = 0
      if (list && Array.isArray(list)) {
        list.forEach(x => {
          let width = this.getContentWidth(x.label)
          labelWidth = width > labelWidth ? Math.floor(width) : labelWidth
        })
      }
      return labelWidth
    },
    //获取内容宽度
    getContentWidth(data) {
      if (!data) return 0
      let width = 0
      let str = data.toString().trim()
      for (let char of str) {
        //英文字符
        if ((char >= 'A' && char <= 'Z') || (char >= 'a' && char <= 'z')) {
          width += 12.5
        }
        //中文
        else if (char >= '\u4e00' && char <= '\u9fa5') {
          width += 19
        } else {
          width += 9
        }
      }
      return width
    },
  },
  mounted() {
    if (this.urlConfig.queryUrlConfig?.request || ['local'].includes(process.env.ENV_CONFIG)) {
      this.submit()
    }
    if (this.formConfig.queryFormConfig.mounMeth) {
      this.tableData = this.formConfig.queryFormConfig.mounMeth.call(this, this.tableData)
    }
  },
}
</script>
<style lang="scss" scoped>
@import './index.scss';
.pagination-container {
  margin-top: 14px;
  overflow-x: auto;
}
.unavailable-action:not(:hover) {
  color: #6b7788;
}
.table-container {
  .expandable-content {
    width: 100%;

    /* 折叠状态样式（明确类名） */
    .content-collapse {
      display: -webkit-box;
      -webkit-line-clamp: 3; /* 核心属性，必须带 -webkit- 前缀 */
      /*! autoprefixer: ignore next */ /* 防止构建工具删除下一行 */
      -webkit-box-orient: vertical !important;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: normal;
      word-wrap: break-word;
      /* line-clamp: 3;  <-- 请删除这一行，它不是标准属性 */
    }

    /* 展开状态样式 */
    .content-expanded {
      white-space: normal;
      word-wrap: break-word;
      overflow: visible;
      /* 确保展开后内容完全显示 */
    }

    /* 按钮样式优化 */
    .el-button {
      margin-top: 5px;
      color: #409eff;
    }
  }
}
</style>
