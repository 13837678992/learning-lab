// Run with node --test tests/whitelist.mock.js.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { File } = require('node:buffer')
const { test } = require('node:test')
const babel = require('@babel/core')
const { read, utils } = require('xlsx')

const modules = new Map()
function load(filename) {
  if (modules.has(filename)) return modules.get(filename).exports
  const loaded = new Module(filename, module)
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  modules.set(filename, loaded)
  const originalRequire = loaded.require.bind(loaded)
  loaded.require = name => name.startsWith('.') ? load(path.resolve(path.dirname(filename), name + '.js')) : originalRequire(name)
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    configFile: false,
    babelrc: false,
    plugins: ['@babel/plugin-transform-modules-commonjs']
  }).code
  loaded._compile(code, filename)
  return loaded.exports
}

const src = name => load(path.resolve(__dirname, '../src', name + '.js'))
const api = src('api/whitelist')
const business = src('utils/whitelist')
const { whitelistMock } = src('mock/whitelist')
const { APPROVAL, FLOW, FLAG, currentUser } = src('config/whitelist')
const query = business.defaultQuery()
const form = (fields = {}) => ({
  phName: '欧阳小明', phCustNo: '0000009001', insCorpName: '华安人寿', insCorpCode: 'IC01',
  insPrdName: '安享终身寿险', insPrdCode: 'P100', insPrdPlanName: '', insPrdPlanCode: '',
  premium: '9999999999', salePersonId: '000202', remark: '客户申请保费限额',
  uploadFile: new File(['真实附件内容'], '证明.PDF', { type: 'application/pdf' }),
  approvalIds: ['000301'], acceptIds: ['000302'], ...fields
})
const serial = index => 'WL' + business.expiryDate(new Date(), -(index < 32 ? index % 28 : index + 3)) + String(index + 1).padStart(5, '0')
const findByCustomer = async phCustNo => (await api.queryWhitelist({ phCustNo })).records

test('白名单 Axios Mock 业务验收', async t => {
  let visible
  let draft
  let savedRequest

  await t.test('查询、分页、历史产品、机构权限、脱敏和日期组合', async () => {
    const firstPage = await api.queryWhitelist(query)
    visible = (await api.queryWhitelist({ ...query, pageSize: 50 })).records
    const page2 = await api.queryWhitelist({ ...query, pageNo: 2 })
    assert.equal(firstPage.records.length, 10)
    assert.equal(visible.length, firstPage.total)
    assert.ok(visible.length > 20)
    assert.notEqual(firstPage.records[0].applySerialNo, page2.records[0].applySerialNo)
    assert.deepEqual(new Set(visible.map(row => row.approvalStatus)), new Set(Object.values(APPROVAL)))
    assert.ok(visible.every(row => ['0110', '0111', '0112'].includes(row.salePersonCode)))
    assert.ok(visible.every(row => /^[^*]?\*+$/.test(row.phName)))
    assert.ok(visible.every(row => !('attachment' in row) && !('remark' in row)))
    assert.equal(visible.find(row => row.applySerialNo === serial(0)).phName, '张*')
    assert.equal((await api.queryWhitelist({ phName: '欧阳' })).records[0].phName, '欧***')
    assert.deepEqual(await findByCustomer('0000071004'), [])
    assert.equal((await api.queryWhitelist({ ...query, insPrdCode: '安享定期', insPrdPlanCode: 'PL090' })).records[0].insPrdCode, 'P090')
    assert.ok((await api.queryWhitelist({ ...query, salePersonCode: '0111' })).records.every(row => row.salePersonCode === '0111'))
    await assert.rejects(api.queryWhitelist({ ...query, salePersonCode: '0121' }), /本级或下级/)
    await assert.rejects(api.queryWhitelist({ ...query, salePersonCode: '0100' }), /本级或下级/)
    await assert.rejects(api.queryWhitelist({}), /均为空/)
    await assert.rejects(api.queryWhitelist({ phName: '张', applyStartDate: '20260101' }), /同时/)
    await assert.rejects(api.queryWhitelist({ applyStartDate: '20260102', applyEndDate: '20260101' }), /晚于/)
    await assert.rejects(api.queryWhitelist({ applyStartDate: '20240230', applyEndDate: '20240301' }), /有效/)
    await assert.rejects(api.queryWhitelist({ applyStartDate: '20240229', applyEndDate: '20250301' }), /跨度/)
    await api.queryWhitelist({ applyStartDate: '20240229', applyEndDate: '20250228' })
    await api.queryWhitelist({ phName: '张', applyStartDate: '20240229', applyEndDate: '20270101' })
    assert.equal(business.expiryDate(new Date(2026, 10, 19)), '20261129')
    assert.equal(business.maskCustomerName('程'), '*')
    assert.equal(business.maskCustomerName(null), '')
  })

  await t.test('新增接口独立校验必填、全套产品、营销人、保费、简述、附件与人员组', async () => {
    const invalid = [
      [{ phCustNo: ' ' }, /客户姓名和客户号/],
      [{ insPrdCode: '', insPrdPlanCode: '' }, /至少选择一项/],
      [{ insCorpCode: 'IC02', insPrdPlanCode: 'PL1001' }, /不匹配/],
      [{ insPrdCode: 'P090' }, /在售/],
      [{ insPrdPlanCode: 'PL1000' }, /在售/],
      [{ salePersonId: '000299' }, /本级或下级/],
      [{ salePersonId: '999999' }, /员工不存在/],
      ...['0', '-1', '1.5', '1e5', '0001', '10000000000', ' 100 '].map(premium => [{ premium }, /正整数/]),
      [{ remark: ' '.repeat(4) }, /请输入申请简述/],
      [{ remark: '字'.repeat(101) }, /不能超过100/],
      [{ uploadFile: new File(['xx'], 'bad.exe') }, /仅支持/],
      [{ uploadFile: new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.pdf') }, /2MB/],
      [{ approvalIds: [] }, /1至3名审批人/],
      [{ approvalIds: ['000301', '000302', '000303', '000304'] }, /1至3名审批人/],
      [{ acceptIds: ['000301', '000302', '000303', '000304'] }, /1至3名受理人/],
      [{ acceptIds: ['000301', '000301'] }, /不能重复/],
      [{ acceptIds: ['999999'] }, /不存在/]
    ]
    for (const [fields, error] of invalid) await assert.rejects(api.addApplication(form(fields)), error)
    const employees = await api.lookupEmployees(['000299', '000202', '000202', '999999'])
    assert.deepEqual(employees.map(employee => [employee.userId, employee.inScope]), [['000299', false], ['000202', true]])
  })

  await t.test('去纸化失败仍保存原记录，仅选计划解析产品，重复检查覆盖并行与过期记录', async () => {
    whitelistMock.nextPaperlessFailure()
    const fields = { insPrdCode: '', insPrdName: '', insPrdPlanCode: 'PL1001' }
    const results = await Promise.allSettled([api.addApplication(form(fields)), api.addApplication(form({ ...fields, phName: '改名' }))])
    const success = results.find(result => result.status === 'fulfilled').value
    assert.equal(success.paperlessSent, false)
    assert.match(results.find(result => result.status === 'rejected').reason.message, /已审批未使用/)
    const [row] = await findByCustomer('0000009001')
    draft = row
    assert.equal(row.applySerialNo, success.applySerialNo)
    assert.equal(row.approvalStatus, APPROVAL.DRAFT)
    assert.equal(row.transType, FLOW.NORMAL)
    assert.equal(row.insPrdCode, 'P100')
    assert.equal(row.insPrdPlanCode, 'PL1001')
    assert.equal(row.applyId, currentUser.userId)
    assert.equal(row.expiryDate, business.expiryDate(new Date()))
    savedRequest = whitelistMock.lastPaperlessRequest()
    assert.equal(savedRequest.phName, row.phName)
    assert.match(savedRequest.phName, /\*/)
    assert.equal(await savedRequest.uploadFile.text(), '真实附件内容')
    const [expiredOnSale] = await findByCustomer('0000071018')
    assert.ok(expiredOnSale.expiryDate < business.formatDate(new Date()))
    await assert.rejects(api.addApplication(form({
      phCustNo: expiredOnSale.phCustNo, phName: '另一姓名', insCorpCode: 'IC02',
      insPrdCode: expiredOnSale.insPrdCode, salePersonId: expiredOnSale.salePersonId
    })), /已审批未使用/)
    const [blocking] = await findByCustomer('0000071012')
    assert.ok(blocking.expiryDate < business.formatDate(new Date()))
    await assert.rejects(api.addApplication(form({
      phCustNo: blocking.phCustNo, insPrdCode: blocking.insPrdCode, salePersonId: blocking.salePersonId
    })), /在售/)
    const [archivedExpired] = await findByCustomer('0000071011')
    assert.equal(archivedExpired.approvalStatus, APPROVAL.ARCHIVED)
    assert.equal(archivedExpired.prePolicyId, '')
    assert.ok(archivedExpired.expiryDate < business.formatDate(new Date()))
    await assert.rejects(api.addApplication(form({
      phCustNo: archivedExpired.phCustNo, phName: '另一姓名', insPrdCode: archivedExpired.insPrdCode, salePersonId: archivedExpired.salePersonId
    })), /已审批未使用/)
  })

  await t.test('重发权限、重复点击、失败及成功，验证原内容和原有效期', async () => {
    await assert.rejects(api.restartApplication(serial(4)), /无权/)
    await assert.rejects(api.restartApplication(serial(8)), /本人/)
    const edit = await api.whitelistHttp.patch(api.whitelistUrls.restart, { applySerialNo: draft.applySerialNo, remark: '编辑' })
    assert.equal(edit.data.errorCode, '405000')
    whitelistMock.nextPaperlessFailure()
    const result = await api.restartApplication(draft.applySerialNo)
    assert.equal(result.paperlessSent, false)
    whitelistMock.nextPaperlessSuccess()
    const attempts = await Promise.allSettled([
      api.restartApplication(draft.applySerialNo), api.restartApplication(draft.applySerialNo)
    ])
    assert.equal(attempts.filter(attempt => attempt.status === 'fulfilled').length, 1)
    assert.equal(attempts.find(attempt => attempt.status === 'fulfilled').value.paperlessSent, true)
    const [updated] = await findByCustomer(draft.phCustNo)
    assert.equal(updated.applySerialNo, draft.applySerialNo)
    assert.equal(updated.expiryDate, draft.expiryDate)
    assert.equal(updated.approvalStatus, APPROVAL.PENDING)
    assert.deepEqual(whitelistMock.lastPaperlessRequest(), savedRequest)
  })

  await t.test('归档已使用和废弃可重新申请，废弃限制和字段更新', async () => {
    const [used] = await findByCustomer('0000071007')
    assert.equal(used.isWhitelistCustomer, FLAG.YES)
    assert.equal(used.approvalUsable, false)
    await assert.rejects(api.discardApplication(used.applySerialNo), /已关联投保单号/)
    await assert.rejects(api.discardApplication(serial(5)), /本人/)
    await assert.rejects(api.discardApplication(serial(4)), /无权/)
    await assert.rejects(api.discardApplication(serial(6)), /已废弃/)
    const reapply = await api.addApplication(form({
      phCustNo: '0000071015', insPrdCode: 'P100', salePersonId: '000202'
    }))
    assert.equal(reapply.paperlessSent, true)
    const saved = await api.discardApplication(draft.applySerialNo)
    assert.equal(saved.transType, FLOW.DISCARDED)
    assert.equal(saved.approvalStatus, APPROVAL.PENDING)
    assert.equal(saved.isWhitelistCustomer, FLAG.NO)
    await assert.rejects(api.discardApplication(draft.applySerialNo), /已废弃/)
    assert.equal((await api.addApplication(form())).paperlessSent, true)
  })

  await t.test('附件与 Excel 真实二进制、完整结果、前导零、审批模式', async () => {
    const { name, blob } = await api.downloadAttachment(draft.applySerialNo)
    assert.equal(name, '证明.PDF')
    assert.equal(await blob.text(), '真实附件内容')
    assert.match(await (await api.downloadAttachment(serial(0))).blob.text(), /^%PDF-1\.4/)
    await assert.rejects(api.downloadAttachment(serial(4)), /无权/)
    await assert.rejects(api.downloadAttachment(serial(1)), /没有可下载/)
    const excel = await api.downloadWhitelist(api.whitelistUrls.excel, { ...query, pageNo: 2, pageSize: 10 })
    const workbook = read(await excel.blob.arrayBuffer())
    const sheet = workbook.Sheets[workbook.SheetNames[0]]
    const rows = utils.sheet_to_json(sheet, { header: 1 })
    assert.match(excel.name, /\.xlsx$/)
    assert.equal(rows.length, (await api.queryWhitelist(query)).total + 1)
    assert.equal(rows[0].length, 23)
    assert.equal(rows[0][1], '申请时间')
    assert.equal(rows[0][22], '营销人所在分行名称')
    assert.ok(rows.slice(1).every(row => /^[^*]?\*+$/.test(row[2])))
    for (const column of ['D', 'I', 'K', 'Q', 'R', 'T', 'V']) {
      const cells = rows.slice(1).map((_, index) => sheet[column + (index + 2)]).filter(cell => cell && cell.v)
      assert.ok(cells.length && cells.every(cell => cell.t === 's' && cell.v.startsWith('0')))
    }
    await assert.rejects(api.downloadWhitelist(api.whitelistUrls.excel, {}), /均为空/)
    whitelistMock.setExcelApproval(true)
    try {
      await assert.rejects(api.downloadWhitelist(api.whitelistUrls.excel, query), /须先提交/)
      await assert.rejects(api.requestExcelApproval({}), /均为空/)
      const request = await api.requestExcelApproval(query)
      assert.match(request.approvalNo, /^EX/)
      assert.equal(request.total, rows.length - 1)
    } finally {
      whitelistMock.setExcelApproval(false)
    }
  })

  await t.test('白名单展示独立于有效期与投保状态，投保、撤单、承保失败', async () => {
    const active = visible.find(row => row.approvalUsable)
    assert.ok(active)
    assert.equal(business.isApprovalUsable(active, active.expiryDate), true)
    const expired = visible.find(row => row.isWhitelistCustomer === FLAG.YES && !row.prePolicyId && !row.approvalUsable)
    assert.ok(expired)
    assert.throws(() => whitelistMock.simulateInsurance('accepted', { applySerialNo: expired.applySerialNo, age: 71, prePolicyId: '00001' }), /不能用于投保/)
    const data = { applySerialNo: active.applySerialNo, age: 71, prePolicyId: '00000000000000001' }
    const accepted = whitelistMock.simulateInsurance('accepted', data)
    assert.equal(accepted.age, 71)
    assert.equal(accepted.isInsured, FLAG.YES)
    assert.equal(accepted.isWhitelistCustomer, FLAG.YES)
    assert.equal(accepted.approvalUsable, false)
    const failed = whitelistMock.simulateInsurance('underwritingFailed', data)
    assert.equal(failed.prePolicyId, data.prePolicyId)
    assert.equal(failed.isInsured, FLAG.YES)
    const cancelled = whitelistMock.simulateInsurance('cancelled', data)
    assert.equal(cancelled.isInsured, FLAG.NO)
    assert.equal(cancelled.age, null)
    assert.equal(cancelled.prePolicyId, '')
    assert.equal(cancelled.approvalUsable, true)
  })
})
