export function setupOffline() {
  const status = document.querySelector('#offline-status')
  const guide = document.querySelector('#install-guide')
  document.querySelector('#app-version').textContent = __APP_VERSION__
  document.querySelector('#camera-support').textContent = navigator.mediaDevices?.getUserMedia ? '支持' : '不可用'
  if (!document.querySelector('link[rel=manifest]') || location.protocol === 'file:') {
    guide.hidden = true
    status.textContent = '单文件版，资源已内联。'
    return
  }
  if (import.meta.env.DEV || !navigator.serviceWorker || !window.isSecureContext) {
    status.textContent = '离线安装需要 HTTPS 或 localhost 上的生产版本。'
    return
  }

  const sw = navigator.serviceWorker
  const scope = new URL('./', location.href).href
  let timer
  function fail(reason) {
    clearTimeout(timer)
    status.textContent = '离线准备失败：' + reason
  }
  function check() {
    const worker = sw.controller
    if (worker?.scriptURL !== scope + 'sw.js') return
    if (worker.state === 'activating') {
      worker.addEventListener('statechange', check, { once: true })
      return
    }
    if (worker.state !== 'activated') return
    const channel = new MessageChannel()
    channel.port1.onmessage = ({ data }) => {
      channel.port1.close()
      if (worker !== sw.controller) return
      clearTimeout(timer)
      if (!data.ok) return fail(data.error)
      status.textContent = '离线资源已就绪，可以断网使用。'
    }
    worker.postMessage('verify', [channel.port2])
  }
  timer = setTimeout(() => fail('等待安装或缓存校验超时，请检查网络和存储空间。'), 90000)
  sw.addEventListener('message', event => {
    if (event.source?.scriptURL === scope + 'sw.js' && event.data?.installError) {
      fail(event.data.installError)
    }
  })
  sw.addEventListener('controllerchange', check)
  sw.register('./sw.js', { scope, updateViaCache: 'none' })
    .then(() => check())
    .catch(error => fail(error.message))
}
