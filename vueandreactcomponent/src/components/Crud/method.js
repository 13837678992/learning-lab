import axios from 'axios'

const headers = {}
const jsonHeaders = { 'Content-Type': 'application/json' }
const request = axios

//下载表格公共方法
export function commonDownload(url, type, query, timeout) {
  if (['put', 'post'].includes(type)) {
    return request({
      headers: jsonHeaders,
      url: url,
      method: type,
      responseType: 'blob',
      data: query,
      params: {},
      timeout,
    })
  } else {
    return request({
      headers,
      url: url,
      method: type,
      responseType: 'blob',
      params: query,
      timeout,
    })
  }
}
//请求公共方法
export function commonRequest(url, type, data, isNeedRequestHeader, timeout) {
  if (['put', 'post'].includes(type)) {
    //判断是否需要放在请求头里
    if (isNeedRequestHeader === true) {
      return request({
        headers,
        url: url,
        method: type,
        params: data,
        timeout,
      })
    } else {
      return request({
        headers: jsonHeaders,
        url: url,
        method: type,
        data,
        timeout,
      })
    }
  } else {
    //判断是否需要放在请求头里
    if (isNeedRequestHeader === false && isNeedRequestHeader !== '') {
      return request({
        headers: jsonHeaders,
        url: url,
        method: type,
        data,
        timeout,
      })
    } else {
      return request({
        headers,
        url: url,
        method: type,
        params: data,
        timeout,
      })
    }
  }
}
// 删除日期中的横线
export function delDate(params) {
  return params.toString().replace(/-/g, '')
}
//添加日期中的横线
export function addDate(params) {
  if (params == ' ') {
    return
  }
  let date = params.toString().trim()
  if (date.length >= 8) {
    let year = date.slice(0, 4)
    let month = date.slice(4, 6)
    let day = date.slice(6, 8)
    return year + '-' + month + '-' + day
  } else {
    return params
  }
}
//对时间添加:
export function addTime(params) {
  if ([' ', ''].includes(params)) {
    return
  }
  //存在需要补0情况
  let len = 6 - params.toString().length
  let time = params.toString()
  if (len > 0) {
    for (let i = 1; i <= len; i++) {
      time = '0' + time
    }
  }
  let time1 = time.slice(0, 2)
  let time2 = time.slice(2, 4)
  let time3 = time.slice(4, 6)
  return time1 + ':' + time2 + ':' + time3
}
//补0
export function addZero(params, length) {
  //存在需要补0情况
  let len = length - params.toString().length
  let time = params.toString()
  if (len > 0) {
    for (let i = 1; i <= len; i++) {
      time = '0' + time
    }
  }
  return time
}
export function getVal(list, data) {
  if (!Array.isArray(list)) return ''
  const values = typeof data === 'string' ? data.split(/[,.]/) : [data]
  return values.map(value => list.find(item => item.key == value)?.val || '').filter(Boolean).join(' | ')
}

export function getCode(list, code) {
  return (Array.isArray(list) && list.find(item => item.val == code)?.key) || code
}
//日期格式化(根据时间戳获取日期)
export function getDate(params, isOnlyDate) {
  let date = new Date(params)
  if (isOnlyDate) {
    let year = date.getFullYear()
    let mon =
      (date.getMonth() + 1).toString().length > 2
        ? (date.getMonth() + 1).toString()
        : '0' + (date.getMonth() + 1).toString()
    let day =
      date.getDate().toString().length > 2 ? date.getDate() : '0' + date.getDate().toString()
    return year + '-' + mon + '-' + day
  } else {
    let str =
      date.getUTCFullYear() +
      '-' +
      (date.getMonth() + 1 > 9 ? date.getMonth() + 1 : '0' + (date.getMonth() + 1)) +
      '-' +
      (date.getDate() > 9 ? date.getDate() : '0' + date.getDate()) +
      ' ' +
      (date.getHours() > 9 ? date.getHours() : '0' + date.getHours()) +
      ':' +
      (date.getMinutes() > 9 ? date.getMinutes() : '0' + date.getMinutes()) +
      ':' +
      (date.getSeconds() > 9 ? date.getSeconds() : '0' + date.getSeconds())
    return str
  }
}
/**
 * 字符串脱敏处理公共方法
 * @param {string} data - 要处理的字符串
 * @param {string} type - 脱敏类型：'name' | 'tel' | 'card' | undefined
 * @returns {string} 脱敏后的字符串
 */
export function desMethods(data, type) {
  console.log(data, type)
  // 转为字符串，防止传入数字
  const str = String(data || '').trim()

  // 如果为空，直接返回
  if (!str) return ''

  // 默认：全部替换为 *
  if (!type) {
    return '*'.repeat(str.length) || '*'
  }

  switch (type) {
    // 姓名脱敏
    case 'name': {
      const len = str.length
      if (len === 1) return '*'
      if (len === 2) return str[0] + '*'
      return str[0] + '*' + str[len - 1]
    }

    // 手机号脱敏
    case 'tel': {
      if (str.length === 11) {
        return str.slice(0, 3) + '****' + str.slice(7)
      }
      // 非11位：保留首尾，中间打码
      const len = str.length
      return len <= 1
        ? '*'
        : str[0] + '*'.repeat(len - 2 > 4 ? 4 : len - 2) + str[str.length - 1]
    }

    // 身份证脱敏
    // case "card": {
    //   if (str.length === 18) {
    //     return str.slice(0, 4) + "*".repeat(14) + str.slice(18 - 2)
    //   }
    //   // 非18位：保留首尾，中间打码
    //   return str.length <= 1 ? "*" : str[0] + "*".repeat(len - 2 > 4 ? 4 : len - 2) + str[str.length - 1]
    // }

    // 其他类型，按默认处理
    default:
      return '*'.repeat(str.length)
  }
}
