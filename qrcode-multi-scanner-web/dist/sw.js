/* 离线 Service Worker（占位符由 scripts/build.mjs 替换为构建产物列表） */
const CACHE_VERSION = 'qms-web-5e80b4056e'
const PRECACHE_URLS = ["./assets/index-BzKnE3y_.css","./assets/index-Rkj5ZUJr.js","./icons/icon-192.png","./icons/icon-512.png","./index.html","./manifest.webmanifest"]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('qms-web-') && key !== CACHE_VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // 缓存优先：资源都已预缓存，离线时直接命中；未命中时尝试网络并顺手缓存。
  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true })
      if (cached) return cached
      try {
        const response = await fetch(req)
        if (response && response.ok) {
          cache.put(req, response.clone())
        }
        return response
      } catch {
        // 离线回退：导航请求返回 index.html
        if (req.mode === 'navigate') {
          const fallback = await cache.match('./index.html')
          if (fallback) return fallback
        }
        return new Response('离线不可用', { status: 503, headers: { 'Content-Type': 'text/plain;charset=utf-8' } })
      }
    }),
  )
})
