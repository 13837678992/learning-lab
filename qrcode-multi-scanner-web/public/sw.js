const scope = self.registration.scope
const prefix = 'qms-web-' + scope + '|'
const version = prefix + '__BUILD_ID__'
const resources = __PRECACHE__

async function verify(cache) {
  for (const path of Object.keys(resources)) {
    if (!await cache.match(path)) throw new Error('缓存缺少 ' + path)
  }
}

async function install() {
  let path = ''
  try {
    const cache = await caches.open(version)
    for (path of Object.keys(resources)) {
      const response = await fetch(path, { cache: 'reload', integrity: resources[path] })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      await cache.put(path, response)
    }
    await verify(cache)
  } catch (error) {
    const clients = await self.clients.matchAll({ includeUncontrolled: true })
    for (const client of clients) {
      if (client.url.startsWith(scope)) client.postMessage({ installError: path + ' ' + error.message })
    }
    await caches.delete(version)
    throw error
  }
}

// 让新版本等待旧页面全部关闭，保留正在进行的扫描任务。
self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix) && key !== version) await caches.delete(key)
  }
  await self.clients.claim()
})()))

self.addEventListener('message', event => {
  if (event.data !== 'verify' || !event.ports.length) return
  event.waitUntil(caches.open(version).then(verify).then(
    () => event.ports[0].postMessage({ ok: true }),
    error => event.ports[0].postMessage({ error: error.message }),
  ))
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return
  const relative = new URL(request.url).pathname.slice(new URL(scope).pathname.length)
  const path = './' + (relative || 'index.html')
  if (!resources[path]) return
  event.respondWith(caches.open(version).then(async cache => {
    const hit = await cache.match(path)
    if (hit) return hit
    const response = await fetch(request, { integrity: resources[path] })
    if (response.ok) await cache.put(path, response.clone())
    return response
  }))
})
