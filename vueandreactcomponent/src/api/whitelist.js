import axios, { AxiosHeaders } from 'axios'

const BASE_URL = '/nebula-free-api/bxdx/manage/fssPaperlessInfo'
export const whitelistUrls = Object.freeze({
  paging: BASE_URL + '/paging',
  add: BASE_URL + '/add',
  discard: BASE_URL + '/discard',
  restart: BASE_URL + '/restartAdd',
  employees: BASE_URL + '/selHr',
  excel: BASE_URL + '/download',
  attachment: BASE_URL + '/fileDownload',
  excelApproval: '/nebula-free-api/bxdx/manage/applyPaperLess/approval'
})

export const whitelistHttp = axios.create({ timeout: 15000 })
export const SUCCESS = '000000'
export const applicationFields = [
  'phName', 'phCustNo', 'insCorpName', 'insCorpCode', 'insPrdName', 'insPrdCode',
  'insPrdPlanName', 'insPrdPlanCode', 'premium', 'salePersonId', 'remark',
  'uploadFile', 'approvalIds', 'acceptIds'
]
export const employeeArrayFields = ['approvalIds', 'acceptIds']

export function unwrapWhitelist(payload) {
  if (!payload || payload.errorCode !== SUCCESS) {
    throw new Error((payload && payload.errorMsg) || '请求失败，请稍后重试')
  }
  return payload.data
}

export async function postWhitelist(url, data) {
  const response = await whitelistHttp.post(url, data)
  return unwrapWhitelist(response.data)
}

export const queryWhitelist = data => postWhitelist(whitelistUrls.paging, data)
export const discardApplication = applySerialNo => postWhitelist(whitelistUrls.discard, { applySerialNo })
export const restartApplication = applySerialNo => postWhitelist(whitelistUrls.restart, { applySerialNo })
export const lookupEmployees = hrArray => postWhitelist(whitelistUrls.employees, { hrArray })
export const requestExcelApproval = data => postWhitelist(whitelistUrls.excelApproval, data)

export function addApplication(form) {
  const data = new FormData()
  applicationFields.forEach(field => {
    data.append(field, employeeArrayFields.includes(field) ? JSON.stringify(form[field]) : form[field])
  })
  return postWhitelist(whitelistUrls.add, data)
}

async function downloadError(response) {
  const data = response && response.data
  if (data instanceof Blob && /json/i.test(data.type || AxiosHeaders.from(response.headers).get('content-type') || '')) {
    let payload
    try {
      payload = JSON.parse(await data.text())
    } catch {
      throw new Error('下载接口返回了无法识别的错误')
    }
    unwrapWhitelist(payload)
  } else if (data instanceof Blob === false && data && typeof data === 'object') {
    unwrapWhitelist(data)
  }
  throw new Error('下载失败，请稍后重试')
}

export async function downloadWhitelist(url, data, fallbackName) {
  let response
  try {
    response = await whitelistHttp.post(url, data, { responseType: 'blob' })
  } catch (error) {
    if (error.response) return downloadError(error.response)
    throw error
  }
  const headers = AxiosHeaders.from(response.headers)
  const disposition = headers.get('content-disposition') || ''
  if (!(response.data instanceof Blob) || (/json/i.test(headers.get('content-type') || response.data.type) && !disposition)) {
    return downloadError(response)
  }
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  const plain = disposition.match(/filename="?([^";]+)/i)
  let name = plain ? plain[1].trim() : fallbackName
  if (encoded) {
    try {
      name = decodeURIComponent(encoded[1])
    } catch {
      // 保留普通文件名。
    }
  }
  return { blob: response.data, name }
}

export const downloadAttachment = applySerialNo => downloadWhitelist(whitelistUrls.attachment, { applySerialNo }, applySerialNo + '附件')
