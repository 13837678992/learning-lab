import { APPROVAL, FLOW, FLAG, currentUser, dictionaries, insurers, organizations, plans, products, settings } from '../config/whitelist'

export const trim = value => String(value == null ? '' : value).trim()

export function maskCustomerName(name) {
  const characters = Array.from(trim(name))
  if (characters.length < 2) return characters.length ? '*' : ''
  return characters[0] + '*'.repeat(characters.length - 1)
}

const pad = value => String(value).padStart(2, '0')

export function formatDate(date) {
  return String(date.getFullYear()).padStart(4, '0') + pad(date.getMonth() + 1) + pad(date.getDate())
}

export function displayDate(value) {
  return value ? value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : ''
}

function parseBusinessDate(value) {
  if (!/^\d{8}$/.test(value)) return null
  const date = new Date(0)
  date.setHours(0, 0, 0, 0)
  date.setFullYear(Number(value.slice(0, 4)), Number(value.slice(4, 6)) - 1, Number(value.slice(6)))
  return formatDate(date) === value ? date : null
}

function shiftMonths(date, months) {
  const shifted = new Date(date)
  shifted.setDate(1)
  shifted.setMonth(shifted.getMonth() + months)
  const lastDay = new Date(shifted.getFullYear(), shifted.getMonth() + 1, 0).getDate()
  shifted.setDate(Math.min(date.getDate(), lastDay))
  return shifted
}

const identifyingFields = ['phName', 'phCustNo', 'prePolicyId']
const hasIdentifier = form => identifyingFields.some(field => trim(form[field]))

export function validateQueryDates(form) {
  const start = trim(form.applyStartDate)
  const end = trim(form.applyEndDate)
  if (!start && !end) return hasIdentifier(form) ? '' : '客户姓名、客户号及投保单号均为空时，请填写申请起始日期和结束日期'
  if (!start || !end) return '请同时填写申请起始日期和结束日期'
  const startDate = parseBusinessDate(start)
  if (!startDate || !parseBusinessDate(end)) return '请输入有效的申请日期（YYYYMMDD）'
  if (start > end) return '申请起始日期不能晚于结束日期'
  if (!hasIdentifier(form) && end > formatDate(shiftMonths(startDate, settings.maxQueryYears * 12))) {
    return '申请日期查询跨度不能超过' + settings.maxQueryYears + '年'
  }
  return ''
}

export function queryDateOptions(form, isStart) {
  return {
    disabledDate(date) {
      const candidate = formatDate(date)
      const other = isStart ? form.applyEndDate : form.applyStartDate
      // 对方日期为空时仅做可选态放行，必填规则由查询提交时统一校验，
      // 否则用户清空一端后将无法重新选择任何日期。
      if (!other) return false
      const start = isStart ? candidate : other
      const end = isStart ? other : candidate
      return Boolean(validateQueryDates({ ...form, applyStartDate: start, applyEndDate: end }))
    }
  }
}

export function expiryDate(date, days = settings.approvalValidDays) {
  const result = new Date(date)
  result.setDate(result.getDate() + days)
  return formatDate(result)
}

export const queryFields = [
  { type: 'input', prop: 'phName', label: '客户姓名' },
  { type: 'input', prop: 'phCustNo', label: '客户号' },
  { type: 'select', prop: 'insPrdCode', label: '产品名称', selectList: products.map(option => ({ key: option.code, val: codeAndName(option.code, option.name) })) },
  { type: 'select', prop: 'insPrdPlanCode', label: '产品计划', selectList: plans.map(option => ({ key: option.code, val: codeAndName(option.code, option.name) })) },
  { type: 'select', prop: 'approvalStatus', label: '审批状态', tcKey: 'B_SPZT' },
  { type: 'select', prop: 'transType', label: '流程状态', tcKey: 'B_PAPERLESS_TRANSTYPE' },
  { type: 'select', prop: 'isWhitelistCustomer', label: '是否白名单客户', tcKey: 'B_FLAG' },
  { type: 'input', prop: 'salePersonId', label: '营销人工号' },
  { type: 'input', prop: 'salePersonName', label: '营销人姓名' },
  { type: 'selectTree', prop: 'salePersonCode', label: '营销人机构' },
  { type: 'select', prop: 'isInsured', label: '是否已投保', tcKey: 'B_FLAG' },
  { type: 'input', prop: 'prePolicyId', label: '投保单号' },
  { type: 'date', prop: 'applyStartDate', label: '申请起始日期' },
  { type: 'date', prop: 'applyEndDate', label: '申请结束日期' }
]

export function defaultQuery(now = new Date()) {
  const form = {}
  queryFields.forEach(({ prop }) => { form[prop] = '' })
  form.applyStartDate = formatDate(shiftMonths(now, -1))
  form.applyEndDate = formatDate(now)
  return form
}

export function validateQuery(form) {
  return validateQueryDates(form) ||
    (trim(form.salePersonCode) && !hasOrgAccess(trim(form.salePersonCode)) ? '营销人机构须为本级或下级机构，请核对机构代码' : '')
}

export function queryPayload(form) {
  const data = {}
  queryFields.forEach(({ prop }) => { data[prop] = trim(form[prop]) })
  return data
}

export function dictionaryText(key, value) {
  const entry = (dictionaries[key] || []).find(item => item.key === value)
  return entry ? entry.val : ''
}

export const premiumError = value => /^[1-9]\d{0,9}$/.test(String(value)) ? '' : '保费限额须为1至10位正整数'
export const remarkError = value => !trim(value) ? '请输入申请简述' : String(value).length > 100 ? '申请简述不能超过100个字符' : ''

export const attachmentAccept = '.doc,.docx,.pdf,.jpg,.jpeg,.rar,.png'
export function attachmentError(file) {
  if (!(file instanceof Blob) || typeof file.name !== 'string') return '请选择附件资料'
  if (!/\.(docx?|pdf|jpe?g|rar|png)$/i.test(file.name)) return '附件仅支持 doc、docx、pdf、jpg、jpeg、rar、png 格式'
  if (file.size > 2 * 1024 * 1024) return '附件大小不能超过 2MB'
  if (!file.size) return '附件内容不能为空'
  return ''
}

export function pathToOrganization(code, tree = organizations) {
  for (const node of tree) {
    if (node.code === code) return [node]
    if (node.children) {
      const path = pathToOrganization(code, node.children)
      if (path.length) return [node, ...path]
    }
  }
  return []
}

export const visibleOrgTree = [pathToOrganization(currentUser.orgCode).slice(-1)[0]]

export function hasOrgAccess(code, ancestor = currentUser.orgCode) {
  return pathToOrganization(code).some(node => node.code === ancestor)
}

export function salespersonError(employee) {
  if (!employee) return '员工不存在，请核对营销人工号'
  return hasOrgAccess(employee.orgCode) ? '' : '营销人须属于当前申请人的本级或下级机构'
}

export function validateSelections(ids, role, lookup) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 3) return '请选择1至3名' + role
  if (new Set(ids).size !== ids.length) return role + '不能重复'
  if (ids.some(id => typeof id !== 'string' || !lookup(id))) return role + '包含不存在的员工'
  return ''
}

export function resolveApplicationProduct(form) {
  const insurer = insurers.find(item => item.code === form.insCorpCode)
  if (!insurer) return { error: '请选择保险公司' }
  if (!form.insPrdCode && !form.insPrdPlanCode) return { error: '产品和产品计划至少选择一项' }
  const plan = plans.find(item => item.code === form.insPrdPlanCode)
  const product = products.find(item => item.code === (form.insPrdCode || (plan && plan.productCode)))
  if (!product || product.corpCode !== insurer.code ||
    (form.insPrdPlanCode && (!plan || plan.productCode !== product.code))) {
    return { error: '保险公司、产品和产品计划不匹配' }
  }
  if (!product.onSale || (plan && !plan.onSale)) return { error: '只能选择正常在售的产品和产品计划' }
  return { insurer, product, plan }
}

export function whitelistFlag(row) {
  return row.approvalStatus === APPROVAL.ARCHIVED && row.transType === FLOW.NORMAL ? FLAG.YES : FLAG.NO
}

export function isApprovalUsable(row, today = formatDate(new Date())) {
  return whitelistFlag(row) === FLAG.YES && !row.prePolicyId && Boolean(row.expiryDate && row.expiryDate >= today)
}

export function discardError(row) {
  if (!hasOrgAccess(row.salePersonCode)) return '无权操作该机构的审批流程'
  if (row.transType === FLOW.DISCARDED) return '该审批流程已废弃'
  if (row.approvalStatus === APPROVAL.ARCHIVED && row.prePolicyId) return '已归档且已关联投保单号的审批流程不可废弃'
  return row.applyId === currentUser.userId ? '' : '审批流程仅限申请人本人发起'
}

export function restartError(row) {
  if (!hasOrgAccess(row.salePersonCode)) return '无权操作该机构的审批流程'
  if (row.transType !== FLOW.NORMAL || row.approvalStatus !== APPROVAL.DRAFT) return '仅正常的待发起记录可以重新发起'
  return row.applyId === currentUser.userId ? '' : '审批流程仅限申请人本人发起'
}

export function codeAndName(code, name) {
  return [code, name].filter(Boolean).join(' - ')
}

export const listColumns = [
  { prop: 'applySerialNo', label: '申请流水号', minWidth: 165 },
  { prop: 'createDate', label: '申请日期', minWidth: 112, format: row => displayDate(row.createDate) },
  { prop: 'phName', label: '客户姓名', minWidth: 100 },
  { prop: 'phCustNo', label: '客户号', minWidth: 118 },
  { prop: 'age', label: '客户年龄', minWidth: 95 },
  { prop: 'insPrdCode', label: '产品名称', minWidth: 220, format: row => codeAndName(row.insPrdCode, row.insPrdName) },
  { prop: 'insPrdPlanCode', label: '产品计划', minWidth: 200, format: row => codeAndName(row.insPrdPlanCode, row.insPrdPlanName) },
  { prop: 'premium', label: '申请保费限额（元）', minWidth: 156, format: row => Number(row.premium).toLocaleString('zh-CN') },
  { prop: 'salePersonId', label: '营销人工号', minWidth: 108 },
  { prop: 'salePersonName', label: '营销人姓名', minWidth: 108 },
  { prop: 'salePersonCode', label: '营销人机构', minWidth: 168, format: row => codeAndName(row.salePersonCode, row.salePersonOrgName) },
  { prop: 'applyId', label: '经办人工号', minWidth: 108 },
  { prop: 'applyName', label: '经办人姓名', minWidth: 108 },
  { prop: 'approvalStatus', label: '审批状态', minWidth: 100, needGetVal: true, tcKey: 'B_SPZT' },
  { prop: 'transType', label: '流程状态', minWidth: 100, needGetVal: true, tcKey: 'B_PAPERLESS_TRANSTYPE' },
  { prop: 'isWhitelistCustomer', label: '是否白名单客户', minWidth: 135, needGetVal: true, tcKey: 'B_FLAG' },
  { prop: 'expiryDate', label: '有效期止日', minWidth: 112, format: row => displayDate(row.expiryDate) },
  { prop: 'isInsured', label: '是否已投保', minWidth: 108, needGetVal: true, tcKey: 'B_FLAG' },
  { prop: 'prePolicyId', label: '投保单号', minWidth: 175 }
]

export function downloadFile(blob, name) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
