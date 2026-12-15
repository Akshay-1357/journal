const cachePrefix = 'dayleaf-shell-'
const cacheName = cachePrefix + 'dev-v1'
const scopedUrl = path => new URL(path, self.registration.scope).href
const home = scopedUrl('index.html')
const shellAssets = [
  'dayleaf.css',
  'dayleaf.js',
  'dayleaf.webmanifest',
  'dayleaf-180.png',
  'dayleaf-192.png',
  'dayleaf-512.png',
].map(scopedUrl)

self.addEventListener('install', event => {
  const requests = [home, ...shellAssets].map(url => new Request(url, { cache: 'reload' }))
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

async function cachedResponse(url) {
  const cache = await caches.open(cacheName)
  return cache.match(url)
}

async function journalPage(request) {
  try {
    // The local server may serve an archive or Telegram at the home URL.
    return await fetch(request)
  } catch {
    return (await cachedResponse(home)) || Response.error()
  }
}

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (request.mode === 'navigate' && (url.href.split('?')[0] === home || url.href.split('?')[0] === self.registration.scope)) {
    event.respondWith(journalPage(request))
  } else if (shellAssets.includes(url.href)) {
    event.respondWith(cachedResponse(url.href).then(response => response || fetch(request)))
  }
})
