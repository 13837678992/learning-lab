<template>
  <el-dialog
    title="新增非实时高龄购买白名单申请"
    :visible="visible"
    width="min(900px, 94vw)"
    top="5vh"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    @update:visible="$emit('update:visible', $event)"
  >
    <el-form ref="applyForm" :model="form" :rules="rules" :disabled="submitting"
      class="apply-form" label-width="112px" size="small" @submit.native.prevent>
      <el-form-item label="客户姓名" prop="phName" for="apply-phName">
        <el-input id="apply-phName" v-model="form.phName" clearable />
      </el-form-item>
      <el-form-item label="客户号" prop="phCustNo" for="apply-phCustNo">
        <el-input id="apply-phCustNo" v-model="form.phCustNo" clearable />
      </el-form-item>
      <p class="customer-note full-row">客户信息为重要录入信息，影响客户购买资质，请确认客户信息是否准确。</p>

      <el-form-item label="保险公司代码" prop="insCorpCode" for="apply-insCorpCode">
        <el-select id="apply-insCorpCode" v-model="form.insCorpCode" filterable clearable
          placeholder="请选择保险公司" @change="changeInsurer">
          <el-option v-for="option in insurers" :key="option.code" :label="label(option)" :value="option.code" />
        </el-select>
      </el-form-item>
      <el-form-item label="保险公司名称" for="apply-insCorpName">
        <el-input id="apply-insCorpName" :value="form.insCorpName" disabled />
      </el-form-item>
      <el-form-item label="产品代码" prop="insPrdCode" for="apply-insPrdCode" :error="productMessage">
        <el-select id="apply-insPrdCode" v-model="form.insPrdCode" :disabled="!form.insCorpCode" filterable clearable
          placeholder="产品和产品计划至少选择一项" @change="changeProduct">
          <el-option v-for="option in productOptions" :key="option.code" :label="label(option)" :value="option.code" />
        </el-select>
      </el-form-item>
      <el-form-item label="产品名称" for="apply-insPrdName">
        <el-input id="apply-insPrdName" :value="form.insPrdName" disabled />
      </el-form-item>
      <el-form-item label="产品计划代码" for="apply-insPrdPlanCode">
        <el-select id="apply-insPrdPlanCode" v-model="form.insPrdPlanCode" :disabled="!form.insCorpCode" filterable clearable
          placeholder="请选择产品计划" @change="changePlan">
          <el-option v-for="option in planOptions" :key="option.code" :label="label(option)" :value="option.code" />
        </el-select>
      </el-form-item>
      <el-form-item label="产品计划名称" for="apply-insPrdPlanName">
        <el-input id="apply-insPrdPlanName" :value="form.insPrdPlanName" disabled />
      </el-form-item>

      <el-form-item label="申请保费限额" prop="premium" for="apply-premium" :error="premiumMessage">
        <el-input id="apply-premium" v-model="form.premium" inputmode="numeric" placeholder="请输入1至10位正整数"
          @input="inputPremium">
          <span slot="append">元</span>
        </el-input>
      </el-form-item>
      <el-form-item label="营销人工号" prop="salePersonId" for="apply-salePersonId" :error="sellerMessage">
        <el-input id="apply-salePersonId" v-model="form.salePersonId" clearable
          @input="scheduleSeller" @blur="lookupSeller" @keyup.enter.native.prevent="lookupSeller">
          <i v-if="sellerBusy" slot="suffix" class="el-icon-loading" aria-label="正在查询营销人"></i>
        </el-input>
      </el-form-item>
      <el-form-item label="营销人姓名" for="apply-salePersonName">
        <el-input id="apply-salePersonName" :value="form.salePersonName" disabled />
      </el-form-item>
      <el-form-item label="申请简述" prop="remark" class="full-row" for="apply-remark">
        <el-input id="apply-remark" v-model="form.remark" type="textarea" :rows="2" :maxlength="100"
          show-word-limit placeholder="请输入申请简述" />
      </el-form-item>

      <el-form-item label="附件资料" prop="uploadFile" class="full-row" :error="fileMessage">
        <div class="attachment-line">
          <el-upload ref="upload" action="#" :auto-upload="false" :accept="attachmentAccept"
            :limit="1" :show-file-list="false" :on-change="selectFile" :on-exceed="exceedFile">
            <el-button size="small" :disabled="submitting || Boolean(form.uploadFile)">选择文件</el-button>
          </el-upload>
          <template v-if="form.uploadFile">
            <span class="attachment-name" :title="form.uploadFile.name">{{ form.uploadFile.name }}</span>
            <el-button type="text" @click="downloadLocalFile">下载附件</el-button>
            <el-button type="text" @click="removeFile">删除</el-button>
          </template>
        </div>
        <div class="field-note">最多1个文件，大小不超过2MB。支持 doc、docx、pdf、jpg、jpeg、rar、png。</div>
      </el-form-item>

      <el-form-item v-for="group in groups" :key="group.prop" :label="group.label" :prop="group.prop"
        :for="'apply-' + group.prop" :error="group.message">
        <el-select :id="'apply-' + group.prop" v-model="form[group.prop]" multiple filterable remote
          :multiple-limit="3" :remote-method="query => searchEmployee(group, query)" :loading="group.loading"
          placeholder="输入完整员工号查询" no-data-text="请输入完整员工号查询" @change="group.message = ''">
          <el-option v-for="option in employeeOptions(group)" :key="option.userId"
            :value="option.userId" :label="codeAndName(option.userId, option.userName)" />
        </el-select>
      </el-form-item>
    </el-form>

    <div slot="footer">
      <el-button :disabled="submitting" @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">提交</el-button>
    </div>
  </el-dialog>
</template>

<script>
import { addApplication, lookupEmployees } from '../api/whitelist'
import { insurers, plans, products } from '../config/whitelist'
import {
  attachmentAccept, attachmentError, codeAndName, downloadFile, premiumError, remarkError,
  resolveApplicationProduct, trim, validateSelections
} from '../utils/whitelist'

function blankForm() {
  return {
    phName: '', phCustNo: '', insCorpCode: '', insCorpName: '', insPrdCode: '', insPrdName: '',
    insPrdPlanCode: '', insPrdPlanName: '', premium: '', salePersonId: '', salePersonName: '',
    remark: '', uploadFile: null, approvalIds: [], acceptIds: []
  }
}

function employeeGroups() {
  return [
    { prop: 'approvalIds', label: '审批人', request: 0, found: [], loading: false, message: '' },
    { prop: 'acceptIds', label: '受理人', request: 0, found: [], loading: false, message: '' }
  ]
}

const requiredText = message => ({ required: true, whitespace: true, message, trigger: 'blur' })
const checked = (validate, trigger) => ({
  required: true,
  trigger,
  validator(rule, value, callback) {
    const error = validate(value)
    callback(error ? new Error(error) : undefined)
  }
})

export default {
  name: 'WhitelistApplyDialog',
  props: { visible: Boolean },
  data() {
    return {
      form: blankForm(), groups: employeeGroups(), employeeCache: {}, insurers, attachmentAccept,
      submitting: false, premiumMessage: '', productMessage: '', sellerMessage: '', fileMessage: '',
      sellerBusy: false, sellerRequest: 0, sellerTimer: null, checkedSellerId: '', sellerAllowed: false,
      sellerLookup: null,
      rules: {
        phName: [requiredText('请输入客户姓名')],
        phCustNo: [requiredText('请输入客户号')],
        insCorpCode: [{ required: true, message: '请选择保险公司', trigger: 'change' }],
        premium: [checked(premiumError, 'blur')],
        salePersonId: [requiredText('请输入营销人工号')],
        remark: [checked(remarkError, 'blur')],
        uploadFile: [checked(attachmentError, 'change')],
        approvalIds: [{ required: true, type: 'array', min: 1, max: 3, message: '请选择1至3名审批人', trigger: 'change' }],
        acceptIds: [{ required: true, type: 'array', min: 1, max: 3, message: '请选择1至3名受理人', trigger: 'change' }]
      }
    }
  },
  computed: {
    productOptions() {
      return products.filter(item => item.onSale && item.corpCode === this.form.insCorpCode)
    },
    planOptions() {
      const codes = this.productOptions.filter(item => !this.form.insPrdCode || item.code === this.form.insPrdCode)
        .map(item => item.code)
      return plans.filter(item => item.onSale && codes.includes(item.productCode))
    }
  },
  watch: {
    visible(open) {
      if (open) {
        this.form = blankForm()
        this.groups = employeeGroups()
        this.employeeCache = {}
        this.premiumMessage = ''
        this.productMessage = ''
        this.fileMessage = ''
        this.clearSellerLookup()
        this.$nextTick(() => {
          if (this.$refs.applyForm) this.$refs.applyForm.clearValidate()
          if (this.$refs.upload) this.$refs.upload.clearFiles()
        })
      } else {
        this.clearSellerLookup()
        this.groups.forEach(group => { group.request += 1 })
      }
    }
  },
  beforeDestroy() {
    this.clearSellerLookup()
    this.groups.forEach(group => { group.request += 1 })
  },
  methods: {
    codeAndName,
    label(option) {
      return codeAndName(option.code, option.name)
    },
    changeInsurer() {
      const insurer = insurers.find(item => item.code === this.form.insCorpCode)
      this.form.insCorpName = insurer ? insurer.name : ''
      // 切换保险公司时产品和产品计划必须同时清空，避免旧计划残留。
      this.form.insPrdCode = ''
      this.form.insPrdPlanCode = ''
      this.changeProduct()
    },
    changeProduct() {
      const product = this.productOptions.find(item => item.code === this.form.insPrdCode)
      this.form.insPrdName = product ? product.name : ''
      if (!product || !this.planOptions.some(item => item.code === this.form.insPrdPlanCode)) this.form.insPrdPlanCode = ''
      this.changePlan()
    },
    changePlan() {
      const plan = this.planOptions.find(item => item.code === this.form.insPrdPlanCode)
      this.form.insPrdPlanName = plan ? plan.name : ''
      this.productMessage = ''
    },
    inputPremium(value) {
      // 保留原始输入，避免非法值被静默回退成上一次的合法值后再提交。
      this.premiumMessage = value ? premiumError(value) : ''
    },
    clearSellerLookup() {
      clearTimeout(this.sellerTimer)
      this.sellerRequest += 1
      this.sellerLookup = null
      this.sellerBusy = false
      this.checkedSellerId = ''
      this.sellerAllowed = false
      this.sellerMessage = ''
      this.form.salePersonName = ''
    },
    scheduleSeller() {
      this.clearSellerLookup()
      if (trim(this.form.salePersonId)) this.sellerTimer = setTimeout(this.lookupSeller, 260)
    },
    lookupSeller() {
      clearTimeout(this.sellerTimer)
      const id = trim(this.form.salePersonId)
      if (!id) return Promise.resolve(false)
      if (this.sellerLookup) return this.sellerLookup
      if (id === this.checkedSellerId) return Promise.resolve(this.sellerAllowed)

      const request = ++this.sellerRequest
      this.sellerBusy = true
      this.sellerLookup = lookupEmployees([id]).then(result => {
        if (request !== this.sellerRequest || id !== trim(this.form.salePersonId)) return false
        const employee = result.find(item => item.userId === id)
        this.checkedSellerId = id
        this.form.salePersonName = employee ? employee.userName : ''
        this.sellerAllowed = Boolean(employee && employee.inScope !== false)
        this.sellerMessage = !employee ? '员工不存在，请核对营销人工号' :
          (this.sellerAllowed ? '' : '营销人须属于当前申请人的本级或下级机构')
        return this.sellerAllowed
      }).catch(error => {
        if (request === this.sellerRequest) this.sellerMessage = error.message
        return false
      }).finally(() => {
        if (request === this.sellerRequest) {
          this.sellerBusy = false
          this.sellerLookup = null
        }
      })
      return this.sellerLookup
    },
    selectFile(upload) {
      this.fileMessage = attachmentError(upload.raw)
      if (this.fileMessage) {
        this.$message.warning(this.fileMessage)
        this.$refs.upload.clearFiles()
        return
      }
      this.form.uploadFile = upload.raw
      this.$refs.applyForm.clearValidate('uploadFile')
    },
    exceedFile() {
      this.$message.warning('只允许选择一个附件，请先删除已选文件')
    },
    downloadLocalFile() {
      const file = this.form.uploadFile
      if (file) downloadFile(file, file.name)
    },
    removeFile() {
      this.form.uploadFile = null
      this.fileMessage = ''
      this.$refs.upload.clearFiles()
      this.$refs.applyForm.clearValidate('uploadFile')
    },
    employeeOptions(group) {
      const ids = new Set([...this.form[group.prop], ...group.found])
      return Array.from(ids, id => this.employeeCache[id]).filter(Boolean)
    },
    async searchEmployee(group, value) {
      const id = trim(value)
      const request = ++group.request
      group.found = []
      group.message = ''
      group.loading = Boolean(id)
      if (!id) return
      try {
        const result = await lookupEmployees([id])
        if (request !== group.request) return
        result.forEach(employee => this.$set(this.employeeCache, employee.userId, employee))
        group.found = result.map(employee => employee.userId)
        if (!result.length) group.message = '员工不存在，请核对员工号'
      } catch (error) {
        if (request === group.request) group.message = error.message
      } finally {
        if (request === group.request) group.loading = false
      }
    },
    async submit() {
      if (this.submitting) return
      this.submitting = true
      try {
        const valid = await new Promise(resolve => this.$refs.applyForm.validate(resolve))
        if (!valid) return
        this.productMessage = resolveApplicationProduct(this.form).error || ''
        if (this.productMessage || this.premiumMessage || !await this.lookupSeller()) return
        for (const group of this.groups) {
          group.message = validateSelections(this.form[group.prop], group.label, id => this.employeeCache[id])
          if (group.message) return
        }
        this.fileMessage = attachmentError(this.form.uploadFile)
        if (this.fileMessage) return

        const result = await addApplication({
          ...this.form,
          phName: trim(this.form.phName), phCustNo: trim(this.form.phCustNo), salePersonId: trim(this.form.salePersonId)
        })
        if (result.paperlessSent) this.$message.success('申请已提交，等待审批')
        else this.$message.warning('去纸化发送失败，申请记录已保存。请在列表中点击重新发起。')
        this.$emit('update:visible', false)
        this.$emit('saved')
      } catch (error) {
        this.$message.error(error.message)
      } finally {
        this.submitting = false
      }
    }
  }
}
</script>

<style scoped>
.apply-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 16px;
  max-height: 68vh;
  overflow: auto;
  padding: 1px 4px;
}
.apply-form .el-form-item {
  min-width: 0;
  margin-bottom: 19px;
}
.apply-form .el-select {
  width: 100%;
}
.full-row {
  grid-column: 1 / -1;
}
.customer-note,
.field-note {
  color: #606a78;
  font-size: 12px;
  line-height: 1.5;
}
.customer-note {
  margin: 0 0 14px 112px;
}
.attachment-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 10px;
}
.attachment-line .el-button {
  margin: 0;
}
.attachment-name {
  max-width: 250px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
@media (max-width: 650px) {
  .apply-form {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
