import axios from 'axios'
import { utils, write } from 'xlsx'
import { applicationFields, employeeArrayFields, SUCCESS, whitelistHttp, whitelistUrls } from '../api/whitelist'
import { APPROVAL, FLOW, FLAG, currentUser, employees, insurers, plans, products, settings } from '../config/whitelist'
import {
  attachmentError, codeAndName, dictionaryText, discardError, displayDate, expiryDate, formatDate,
  hasOrgAccess, isApprovalUsable, maskCustomerName, pathToOrganization, premiumError, queryPayload,
  remarkError, resolveApplicationProduct, restartError, salespersonError, trim, validateQuery,
  validateSelections, whitelistFlag
} from '../utils/whitelist'

const employeeById = id => employees.find(employee => employee.userId === id)
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

function samplePdf(label) {
  const stream = 'BT /F1 15 Tf 40 105 Td (' + label + ') Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 160] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'
  ]
  let text = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = text.length
    text += (index + 1) + ' 0 obj\n' + object + '\nendobj\n'
    return String(offset).padStart(10, '0') + ' 00000 n \n'
  })
  const xref = text.length
  text += 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'
  return new Blob([text], { type: 'application/pdf' })
}

function productFields(insurer, product, plan) {
  return {
    insCorpCode: insurer.code, insCorpName: insurer.name,
    insPrdCode: product.code, insPrdName: product.name,
    insPrdPlanCode: plan ? plan.code : '', insPrdPlanName: plan ? plan.name : ''
  }
}

function employeeFields(seller, applicant) {
  const path = pathToOrganization(seller.orgCode)
  const [branch, subbranch, outlet] = path
  return {
    salePersonId: seller.userId, salePersonName: seller.userName,
    salePersonCode: seller.orgCode, salePersonOrgName: path[path.length - 1].name,
    applyId: applicant.userId, applyName: applicant.userName,
    branchCode: branch.code, branchName: branch.name,
    subbranchCode: subbranch ? subbranch.code : '', subbranchName: subbranch ? subbranch.name : '',
    outletCode: outlet ? outlet.code : '', outletName: outlet ? outlet.name : ''
  }
}

function initialRecords() {
  const now = new Date()
  const names = ['张三', '欧阳小明', '王小明', '陈静', '赵兰', '何明远', '顾晓华', '林晓平', '程']
  const statuses = Object.values(APPROVAL)
  const sellers = ['000201', '000202', '000203', '000202', '000299', '000203']
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(now)
    date.setDate(date.getDate() - (index < 32 ? index % 28 : index + 3))
    const createDate = formatDate(date)
    const serial = 'WL' + createDate + String(index + 1).padStart(5, '0')
    const approvalStatus = statuses[index % statuses.length]
    const transType = index % 7 === 6 ? FLOW.DISCARDED : FLOW.NORMAL
    const used = index % 8 === 7
    const product = products[index % products.length]
    const plan = plans.find(item => item.productCode === product.code)
    const applicant = employeeById(((index % 5 === 0 && index !== 0) || index === 8) ? '000102' : currentUser.userId)
    return {
      applySerialNo: serial, createDate,
      createTime: '09:' + String(index).padStart(2, '0') + ':00',
      phName: names[index % names.length], phCustNo: String(71000 + index).padStart(10, '0'),
      age: used ? 65 + index % 14 : null,
      ...productFields(insurers.find(item => item.code === product.corpCode), product, plan),
      premium: 10000 + index * 15250,
      ...employeeFields(employeeById(sellers[index % sellers.length]), applicant),
      approvalStatus, transType, expiryDate: expiryDate(date),
      isInsured: used ? FLAG.YES : FLAG.NO,
      prePolicyId: used ? String(780000 + index).padStart(17, '0') : '',
      remark: '非实时高龄购买模拟申请',
      approvalIds: ['000301'], acceptIds: ['000302'],
      attachment: index % 3 === 1 ? null : { name: '白名单申请-' + serial + '.pdf', blob: samplePdf('Whitelist application ' + serial) }
    }
  })
}

const records = initialRecords()
const sending = new Set()
const excelApprovals = []
let sequence = 10000
let nextSendSucceeds = true
let lastPaperlessRequest = null

function fail(message, code = '400000') {
  throw Object.assign(new Error(message), { businessCode: code })
}

function recordFor(applySerialNo) {
  const row = records.find(item => item.applySerialNo === applySerialNo)
  if (!row) fail('审批记录不存在', '404000')
  if (!hasOrgAccess(row.salePersonCode)) fail('无权访问该机构的审批记录', '403000')
  return row
}

function toListRow(record) {
  const {
    applySerialNo, createDate, phName, phCustNo, age, insPrdCode, insPrdName,
    insPrdPlanCode, insPrdPlanName, premium, salePersonId, salePersonName, salePersonCode, salePersonOrgName,
    applyId, applyName, approvalStatus, transType, expiryDate, isInsured, prePolicyId, attachment
  } = record
  return {
    applySerialNo, createDate, phName: maskCustomerName(phName), phCustNo, age,
    insPrdCode, insPrdName, insPrdPlanCode, insPrdPlanName, premium,
    salePersonId, salePersonName, salePersonCode, salePersonOrgName, applyId, applyName,
    approvalStatus, transType, isWhitelistCustomer: whitelistFlag(record), expiryDate, isInsured, prePolicyId,
    hasAttachment: Boolean(attachment), approvalUsable: isApprovalUsable(record)
  }
}

const includes = (value, keyword) => String(value).toLowerCase().includes(keyword.toLowerCase())
function matchingRecords(body) {
  const query = queryPayload(body)
  const error = validateQuery(query)
  if (error) fail(error)
  const exactFields = ['phCustNo', 'approvalStatus', 'transType', 'salePersonId', 'isInsured', 'prePolicyId']
  return records.filter(row =>
    hasOrgAccess(row.salePersonCode) &&
    exactFields.every(field => !query[field] || row[field] === query[field]) &&
    (!query.isWhitelistCustomer || whitelistFlag(row) === query.isWhitelistCustomer) &&
    (!query.salePersonCode || hasOrgAccess(row.salePersonCode, query.salePersonCode)) &&
    includes(row.phName, query.phName) && includes(row.salePersonName, query.salePersonName) &&
    includes(codeAndName(row.insPrdCode, row.insPrdName), query.insPrdCode) &&
    includes(codeAndName(row.insPrdPlanCode, row.insPrdPlanName), query.insPrdPlanCode) &&
    (!query.applyStartDate || (row.createDate >= query.applyStartDate && row.createDate <= query.applyEndDate))
  ).sort((a, b) => b.applySerialNo.localeCompare(a.applySerialNo))
}

function paging(body) {
  const matches = matchingRecords(body)
  const pageSize = Number(body.pageSize === undefined ? 10 : body.pageSize)
  const pageNo = Number(body.pageNo === undefined ? 1 : body.pageNo)
  if (!Number.isSafeInteger(pageNo) || pageNo < 1 || ![10, 20, 50].includes(pageSize)) fail('分页参数无效')
  const start = (pageNo - 1) * pageSize
  return { records: matches.slice(start, start + pageSize).map(toListRow), total: matches.length }
}

function readApplication(data) {
  if (!(data instanceof FormData)) fail('新增申请须使用 FormData')
  const form = {}
  applicationFields.forEach(field => {
    const value = data.get(field)
    if (field === 'uploadFile') {
      form[field] = value
    } else if (employeeArrayFields.includes(field)) {
      try {
        form[field] = JSON.parse(value)
      } catch {
        fail('审批人或受理人数据格式错误')
      }
    } else {
      if (value !== null && typeof value !== 'string') fail('申请字段格式错误')
      form[field] = trim(value)
    }
  })
  // 保费格式和简述长度均以原始输入校验。
  form.premium = data.get('premium') || ''
  form.remark = data.get('remark') || ''
  return form
}

async function sendPaperless(row) {
  if (sending.has(row.applySerialNo)) fail('审批正在发送，请勿重复操作', '409000')
  sending.add(row.applySerialNo)
  try {
    const sent = nextSendSucceeds
    nextSendSucceeds = true
    lastPaperlessRequest = {
      applySerialNo: row.applySerialNo, phName: maskCustomerName(row.phName), phCustNo: row.phCustNo,
      insPrdCode: row.insPrdCode, insPrdName: row.insPrdName, premium: row.premium,
      salePersonId: row.salePersonId, salePersonName: row.salePersonName,
      remark: row.remark, uploadFile: row.attachment && row.attachment.blob
    }
    await delay(220)
    row.approvalStatus = sent ? APPROVAL.PENDING : APPROVAL.DRAFT
    row.transType = FLOW.NORMAL
    return { applySerialNo: row.applySerialNo, approvalStatus: row.approvalStatus, paperlessSent: sent }
  } finally {
    sending.delete(row.applySerialNo)
  }
}

function add(data) {
  const form = readApplication(data)
  if (!form.phName || !form.phCustNo) fail('客户姓名和客户号必填')
  const product = resolveApplicationProduct(form)
  const seller = employeeById(form.salePersonId)
  const error = product.error || premiumError(form.premium) || salespersonError(seller) ||
    validateSelections(form.approvalIds, '审批人', employeeById) ||
    validateSelections(form.acceptIds, '受理人', employeeById) ||
    remarkError(form.remark) || attachmentError(form.uploadFile)
  if (error) fail(error)
  const blocked = records.some(row =>
    row.phCustNo === form.phCustNo && row.insPrdCode === product.product.code && row.salePersonId === form.salePersonId &&
    row.transType !== FLOW.DISCARDED && !(row.approvalStatus === APPROVAL.ARCHIVED && row.prePolicyId)
  )
  if (blocked) fail('该客户存在已审批未使用的申请（同营销人下），请先使用或废弃，后再发起申请。', '409000')

  const now = new Date()
  const createDate = formatDate(now)
  const row = {
    applySerialNo: 'WL' + createDate + String(++sequence).padStart(5, '0'), createDate,
    createTime: [now.getHours(), now.getMinutes(), now.getSeconds()].map(value => String(value).padStart(2, '0')).join(':'),
    phName: form.phName, phCustNo: form.phCustNo, age: null,
    ...productFields(product.insurer, product.product, product.plan),
    premium: Number(form.premium), ...employeeFields(seller, currentUser),
    approvalStatus: APPROVAL.DRAFT, transType: FLOW.NORMAL, expiryDate: expiryDate(now),
    isInsured: FLAG.NO, prePolicyId: '', remark: trim(form.remark),
    approvalIds: form.approvalIds, acceptIds: form.acceptIds,
    attachment: { name: form.uploadFile.name, blob: form.uploadFile }
  }
  records.push(row)
  return sendPaperless(row)
}

function discard(body) {
  const row = recordFor(body.applySerialNo)
  const error = discardError(row)
  if (error) fail(error)
  if (sending.has(row.applySerialNo)) fail('审批正在发送，请稍后操作', '409000')
  row.transType = FLOW.DISCARDED
  return toListRow(row)
}

function restart(body) {
  const row = recordFor(body.applySerialNo)
  const error = restartError(row)
  if (error) fail(error)
  return sendPaperless(row)
}

const excelHeaders = [
  '申请日期', '申请时间', '客户姓名', '客户号', '客户年龄', '产品名称（代码+名称）', '产品计划（代码+名称）',
  '申请保费限额', '营销人工号', '营销人姓名', '经办人工号', '经办人姓名', '审批状态', '是否白名单客户',
  '有效期止日', '是否投保', '投保单号', '营销人所在网点代码', '营销人所在网点名称',
  '营销人所在支行代码', '营销人所在支行名称', '营销人所在分行代码', '营销人所在分行名称'
]

function excel(body) {
  if (settings.excelDownloadNeedApproval) fail('当前须先提交Excel下载审批申请', '403000')
  const rows = matchingRecords(body).map(row => [
    displayDate(row.createDate), row.createTime, maskCustomerName(row.phName), row.phCustNo, row.age,
    codeAndName(row.insPrdCode, row.insPrdName), codeAndName(row.insPrdPlanCode, row.insPrdPlanName),
    row.premium, row.salePersonId, row.salePersonName, row.applyId, row.applyName,
    dictionaryText('B_SPZT', row.approvalStatus), dictionaryText('B_FLAG', whitelistFlag(row)),
    displayDate(row.expiryDate), dictionaryText('B_FLAG', row.isInsured), row.prePolicyId,
    row.outletCode, row.outletName, row.subbranchCode, row.subbranchName, row.branchCode, row.branchName
  ])
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, utils.aoa_to_sheet([excelHeaders, ...rows]), '高龄购买白名单')
  const blob = new Blob([write(workbook, { bookType: 'xlsx', type: 'array' })], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  })
  return { blob, name: '非实时高龄购买白名单-' + formatDate(new Date()) + '.xlsx' }
}

function excelApproval(body) {
  const total = matchingRecords(body).length
  const request = {
    approvalNo: 'EX' + formatDate(new Date()) + String(excelApprovals.length + 1).padStart(4, '0'),
    total, query: queryPayload(body), applyId: currentUser.userId
  }
  excelApprovals.push(request)
  return { approvalNo: request.approvalNo, total }
}

function attachment(body) {
  const row = recordFor(body.applySerialNo)
  if (!row.attachment) fail('该记录没有可下载的附件', '404000')
  return row.attachment
}

function lookup(body) {
  if (!Array.isArray(body.hrArray) || body.hrArray.some(id => typeof id !== 'string')) fail('员工查询参数无效')
  return Array.from(new Set(body.hrArray)).map(employeeById).filter(Boolean).map(({ userId, userName, orgCode }) => ({
    userId, userName, inScope: hasOrgAccess(orgCode)
  }))
}

const handlers = {
  [whitelistUrls.paging]: paging,
  [whitelistUrls.add]: add,
  [whitelistUrls.discard]: discard,
  [whitelistUrls.restart]: restart,
  [whitelistUrls.employees]: lookup,
  [whitelistUrls.excel]: excel,
  [whitelistUrls.attachment]: attachment,
  [whitelistUrls.excelApproval]: excelApproval
}

// 复用项目既有的 Axios adapter 拦截方式，白名单使用自己的 Axios 实例。
const originalAdapter = whitelistHttp.defaults.adapter
whitelistHttp.defaults.adapter = async config => {
  const handle = handlers[config.url]
  if (!Object.values(whitelistUrls).includes(config.url)) return axios.getAdapter(originalAdapter)(config)
  await delay(170)
  let data
  let headers = { 'content-type': 'application/json' }
  try {
    if (config.method !== 'post') fail('该接口仅支持 POST', '405000')
    const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data || {}
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('请求数据格式错误')
    const result = await handle(body)
    if (result && result.blob instanceof Blob) {
      data = result.blob
      headers = {
        'content-type': 'application/octet-stream',
        'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(result.name)
      }
    } else {
      data = { errorCode: SUCCESS, errorMsg: '', data: result }
    }
  } catch (error) {
    data = {
      errorCode: error.businessCode || (error instanceof SyntaxError ? '400000' : '500000'),
      errorMsg: error.businessCode ? error.message : (error instanceof SyntaxError ? '请求数据格式错误' : '模拟请求处理失败'),
      data: null
    }
  }
  return { data, headers, status: 200, statusText: 'OK', config }
}

export const whitelistMock = Object.freeze({
  nextPaperlessFailure() { nextSendSucceeds = false },
  nextPaperlessSuccess() { nextSendSucceeds = true },
  setExcelApproval(required) { settings.excelDownloadNeedApproval = Boolean(required) },
  lastPaperlessRequest() { return lastPaperlessRequest && { ...lastPaperlessRequest } },
  simulateInsurance(event, { applySerialNo, prePolicyId, age }) {
    const row = recordFor(applySerialNo)
    if (event === 'accepted') {
      if (!isApprovalUsable(row)) fail('该审批当前不能用于投保')
      if (typeof prePolicyId !== 'string' || !trim(prePolicyId) || !Number.isInteger(age) || age < 0) fail('请提供投保单号和有效客户年龄')
      Object.assign(row, { isInsured: FLAG.YES, prePolicyId: trim(prePolicyId), age })
    } else if (event === 'cancelled') {
      if (!row.prePolicyId || (prePolicyId && row.prePolicyId !== prePolicyId)) fail('该审批没有匹配的投保关联')
      Object.assign(row, { isInsured: FLAG.NO, prePolicyId: '', age: null })
    } else if (event !== 'underwritingFailed') {
      fail('未知投保事件')
    }
    return toListRow(row)
  }
})

if (typeof window !== 'undefined') window.whitelistMock = whitelistMock
