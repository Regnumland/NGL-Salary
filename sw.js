// NGL-Salary — офлайн-кеш: спершу мережа, без інтернету — збережена копія.
const CACHE = 'ngl-salary-v8';
const FILES = ['./', 'index.html', 'style.css', 'i18n.js', 'i18n/en.js', 'i18n/ru.js', 'i18n/pl.js', 'i18n/et.js', 'firebase-config.js', 'calc.js', 'cloud.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== location.origin) return; // Firebase та інші сервіси — напряму
  // Спершу мережа (щоб оновлення приходили одразу), без інтернету — кеш.
  // cache: 'no-cache' — завжди питаємо сервер про нову версію, а не беремо стару з кешу браузера
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))));
});
