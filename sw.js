const cacheName='relay-shell-v6'
self.oninstall=e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(['./','./index.html','./app.mjs','./plan.mjs','./jobs.mjs','./transfer.mjs','./folders.mjs','./manifest.webmanifest','./192.png','./512.png'])))
self.onfetch=e=>{
 if(!new URL(e.request.url).pathname.startsWith('/auth/')&&e.request.method==='GET'&&new URL(e.request.url).origin===location.origin)
 e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))
}
