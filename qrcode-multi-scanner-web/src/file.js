/**
 * 文件导出与本地图片二维码读取。
 *
 * 全部在浏览器本地完成，不发任何网络请求。
 */

const encoder = new TextEncoder()

export const TXT_MIME = 'text/plain;charset=utf-8'

/** 生成导出文件名：沿用 Android 端 `二维码扫描_YYYYMMDD_HHmmss.txt` 格式。 */
export function txtFileName(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `二维码扫描_${stamp}.txt`
}

/** 把文本转成 Blob（UTF-8，不添加 BOM）。 */
export function textBlob(text) {
  return new Blob([encoder.encode(text)], { type: TXT_MIME })
}

/** 把字节转成 Blob。 */
export function bytesBlob(bytes, type = 'application/octet-stream') {
  return new Blob([bytes], { type })
}

/**
 * 触发浏览器下载。使用 Object URL + <a download>，兼容 Chrome/Edge/Firefox/Safari。
 * @returns {Promise<void>}
 */
export function downloadBlob(blob, fileName) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.rel = 'noopener'
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    // 给浏览器一点时间开始下载再回收 URL。
    setTimeout(() => {
      URL.revokeObjectURL(url)
      resolve()
    }, 1500)
  })
}

/** 是否支持 Web Share（文件分享）。 */
export function canShareFiles() {
  return typeof navigator !== 'undefined' && !!(navigator.canShare && navigator.share)
}

/**
 * 尝试通过系统分享面板分享文件；不支持或用户取消时返回 false，由调用方回退到下载。
 */
export async function shareBlob(blob, fileName) {
  if (!canShareFiles()) return false
  try {
    const file = new File([blob], fileName, { type: blob.type || 'text/plain' })
    if (navigator.canShare && !navigator.canShare({ files: [file] })) return false
    await navigator.share({ files: [file], title: fileName })
    return true
  } catch (err) {
    // AbortError = 用户取消分享，不算失败但要回退吗？取消时不应再弹下载。
    if (err && err.name === 'AbortError') return true
    return false
  }
}

/** 复制文本到剪贴板，返回是否成功（非安全上下文可能失败）。 */
export async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 走回退路径
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

/**
 * 把一张本地图片解码成 ImageData，供解码器使用。
 * 使用图片的原始像素尺寸（不缩小），以保证高密度二维码每个 module 的像素数。
 *
 * @param {Blob|File} file
 * @param {{maxSide?: number}} [options] maxSide 仅在图片特别大（默认 6000px）时限制，
 *   避免一次申请过多内存。
 */
export async function imageFileToImageData(file, options = {}) {
  const maxSide = options.maxSide || 6000
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    // iOS Safari 旧版对 createImageBitmap 支持有限，退回 <img> 解码。
    bitmap = await loadImageElement(file)
  }
  const srcW = bitmap.width
  const srcH = bitmap.height
  let w = srcW
  let h = srcH
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH))
  if (scale < 1) {
    w = Math.max(1, Math.round(srcW * scale))
    h = Math.max(1, Math.round(srcH * scale))
  }
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  // 白底：透明 PNG 上的黑色二维码如果直接画到透明 canvas 上，alpha 会被当黑色处理。
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  if (bitmap.close) bitmap.close()
  return ctx.getImageData(0, 0, w, h)
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('图片无法解码'))
    }
    img.src = url
  })
}

/** 给图片生成缩略预览（dataURL），列表里展示用。 */
export async function makeThumbnail(file, size = 72) {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bitmap, 0, 0, w, h)
    if (bitmap.close) bitmap.close()
    return canvas.toDataURL('image/png')
  } catch {
    return ''
  }
}
