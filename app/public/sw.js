// RedSala · caché de la aplicación para usarla sin conexión estable (pabellón).
// Estrategia: red primero; si hay conexión se sirve lo último y se guarda copia; si no, se sirve la copia guardada.
// Solo guarda archivos de la propia aplicación (mismo origen). Los datos de RedSala no pasan por aquí: viven en el navegador.
const CACHE = 'redsala-app-v2'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('redsala-') && k !== CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', (e) => {
  const r = e.request
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return
  e.respondWith((async () => {
    try {
      const res = await fetch(r)
      if (res.ok) { const c = await caches.open(CACHE); c.put(r, res.clone()) }
      return res
    } catch (err) {
      const guardado = (await caches.match(r)) || (r.mode === 'navigate' ? (await caches.match(self.registration.scope)) || (await caches.match(self.registration.scope + 'index.html')) : null)
      if (guardado) return guardado
      throw err
    }
  })())
})
