export const APPROVAL = Object.freeze({ DRAFT: '0', PENDING: '1', ACCEPTANCE: '2', ARCHIVED: '3' })
export const FLOW = Object.freeze({ NORMAL: '0', DISCARDED: '1' })
export const FLAG = Object.freeze({ NO: '0', YES: '1' })

export const dictionaries = {
  B_SPZT: [
    { key: APPROVAL.DRAFT, val: '待发起' },
    { key: APPROVAL.PENDING, val: '待审批' },
    { key: APPROVAL.ACCEPTANCE, val: '待受理' },
    { key: APPROVAL.ARCHIVED, val: '已归档' }
  ],
  B_PAPERLESS_TRANSTYPE: [{ key: FLOW.NORMAL, val: '正常' }, { key: FLOW.DISCARDED, val: '废弃' }],
  B_FLAG: [{ key: FLAG.YES, val: '是' }, { key: FLAG.NO, val: '否' }]
}

export const settings = {
  approvalValidDays: 10,
  maxQueryYears: 1,
  excelDownloadNeedApproval: false
}

export const organizations = [
  {
    code: '0100', name: '华东分行', children: [
      {
        code: '0110', name: '城中支行', children: [
          { code: '0111', name: '人民路网点' },
          { code: '0112', name: '滨江网点' }
        ]
      },
      { code: '0120', name: '城西支行', children: [{ code: '0121', name: '高新网点' }] }
    ]
  }
]

export const currentUser = Object.freeze({ userId: '000101', userName: '沈经办', orgCode: '0110' })

export const employees = [
  currentUser,
  { userId: '000102', userName: '顾经办', orgCode: '0111' },
  { userId: '000201', userName: '周嘉', orgCode: '0110' },
  { userId: '000202', userName: '秦悦', orgCode: '0111' },
  { userId: '000203', userName: '罗晴', orgCode: '0112' },
  { userId: '000299', userName: '方元', orgCode: '0121' },
  { userId: '000301', userName: '许宁', orgCode: '0110' },
  { userId: '000302', userName: '梁晨', orgCode: '0110' },
  { userId: '000303', userName: '宋文', orgCode: '0111' },
  { userId: '000304', userName: '林舟', orgCode: '0112' },
  { userId: '000305', userName: '姜宜', orgCode: '0110' }
]

export const insurers = [
  { code: 'IC01', name: '华安人寿' },
  { code: 'IC02', name: '海岳养老' }
]

export const products = [
  { code: 'P100', name: '安享终身寿险', corpCode: 'IC01', onSale: true },
  { code: 'P110', name: '稳益年金保险', corpCode: 'IC01', onSale: true },
  { code: 'P090', name: '安享定期寿险（历史）', corpCode: 'IC01', onSale: false },
  { code: 'P200', name: '颐年养老投连保险', corpCode: 'IC02', onSale: true },
  { code: 'P210', name: '长乐养老年金保险', corpCode: 'IC02', onSale: true }
]

export const plans = [
  { code: 'PL1001', name: '安享标准计划', productCode: 'P100', onSale: true },
  { code: 'PL1002', name: '安享增强计划', productCode: 'P100', onSale: true },
  { code: 'PL1000', name: '安享旧版计划（历史）', productCode: 'P100', onSale: false },
  { code: 'PL1101', name: '稳益长期计划', productCode: 'P110', onSale: true },
  { code: 'PL0901', name: '安享定期计划（历史）', productCode: 'P090', onSale: false },
  { code: 'PL2001', name: '颐年稳健账户', productCode: 'P200', onSale: true },
  { code: 'PL2002', name: '颐年成长账户', productCode: 'P200', onSale: true },
  { code: 'PL2101', name: '长乐基础计划', productCode: 'P210', onSale: true }
]
