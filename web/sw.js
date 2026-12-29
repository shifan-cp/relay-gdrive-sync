const cacheName = 'relay-shell-v29'
self.onactivate = (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => /^relay-shell-v\d+$/.test(k) && k !== cacheName).map((k) => caches.delete(k))
        )
      )
  )
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open(cacheName)
      .then((c) =>
        c.addAll([
          './',
          './index.html',
          './app.css',
          './app.mjs',
          './drive.mjs',
          './plan.mjs',
          './jobs.mjs',
          './transfer.mjs',
          './limits.mjs',
          './queue.mjs',
          './mobile.mjs',
          './staging.mjs',
          './sha256.mjs',
          './folders.mjs',
          './manifest.webmanifest',
          './192.png',
          './512.png'
        ])
      )
  )
self.onfetch = (e) => {
  if (
    !new URL(e.request.url).pathname.startsWith('/auth/') &&
    e.request.method === 'GET' &&
    new URL(e.request.url).origin === location.origin
  )
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)))
}
