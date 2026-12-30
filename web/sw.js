const CACHE = 'radar-v1';
const ARCHIVOS = ['./', 'app.js', 'motor.js', 'catalogo.js', 'secop.js', 'almacen.js', 'config.js', 'estilos.css', 'icono-192.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('radar-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// Red primero; la copia guardada solo se usa sin conexión.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copia))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* mensaje sin contenido */ }
  e.waitUntil(self.registration.showNotification(m.titulo ?? 'Radar de Procesos', { body: m.texto ?? 'Hay novedades para ti.', icon: 'icono-192.png', badge: 'icono-192.png', data: { url: m.url ?? './' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url ?? './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (cs) => {
    if (!cs.length) return self.clients.openWindow(url);
    cs[0].postMessage({ ir: new URL(url).hash });
    return cs[0].focus();
  }));
});
