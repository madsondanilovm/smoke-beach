/* SMOKE — service worker: deixa instalar o app e abre rápido (e até sem internet, com a última versão) */
const CACHE = 'smoke-v1';
const SHELL = ['/', '/manifest.webmanifest', '/img/logo-smoke.webp', '/img/icon-192.png', '/img/icon-512.png', '/img/fotos/foto-1.webp'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return; // pedidos, chat e cardápio sempre ao vivo
  if (r.mode === 'navigate') {
    // página: sempre tenta a versão nova; sem internet, mostra a última salva
    e.respondWith(fetch(r).then((res) => { const cp = res.clone(); caches.open(CACHE).then((c) => c.put('/', cp)); return res; }).catch(() => caches.match('/')));
    return;
  }
  if (/\.(?:png|jpe?g|webp|svg|woff2?)$/.test(u.pathname) || u.pathname.startsWith('/pimg/')) {
    // imagens: usa a salva e atualiza por trás
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(r);
      const net = fetch(r).then((res) => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
  }
});
