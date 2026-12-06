// NGL-Salary — офлайн-кеш: спершу мережа, без інтернету — збережена копія.
// Номер версії — такий самий, як VERSION в app.js. Нова версія = новий номер тут і там.
const VERSION = '0.0.2';
const CACHE = 'ngl-salary-v' + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'i18n.js', 'i18n/en.js', 'i18n/ru.js', 'i18n/pl.js', 'i18n/et.js', 'firebase-config.js', 'calc.js', 'cloud.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

// Сторінкам повідомляємо, скільки файлів нової версії вже завантажено
async function tell(msg) {
  const list = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  list.forEach((c) => c.postMessage({ ...msg, version: VERSION, total: FILES.length }));
}
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    let done = 0;
    await tell({ type: 'update-progress', done });
    try {
      for (const f of FILES) {
        const res = await fetch(f, { cache: 'no-cache' });
        if (!res.ok) throw new Error(f + ' ' + res.status);
        await c.put(f, res);
        await tell({ type: 'update-progress', done: ++done });
      }
    } catch (err) {
      await tell({ type: 'update-failed' });
      throw err;
    }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'version' && e.source) e.source.postMessage({ type: 'version', version: VERSION }); });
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
