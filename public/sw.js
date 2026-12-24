/* ТЕНТАКЛИ service worker: offline app shell, without caching API responses.
 * Важный момент: response.clone() вызывается сразу после fetch, а не внутри
 * отложенного .then(). Иначе браузер успевает занять body и clone() падает.
 */
const VERSION = 'tentacles-shell-v3';
const SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icons/tentacles-logo.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/fonts/unbounded-600.ttf',
  '/fonts/unbounded-700.ttf',
  '/fonts/unbounded-800.ttf',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Отдельно: absence of one optional asset must not break installation.
    await Promise.all(SHELL.map((url) => cache.add(url).catch(() => undefined)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

function cacheResponse(event, request, response, key = request) {
  if (!response.ok) return response;
  // Clone synchronously, before returning the original response to the browser.
  const copy = response.clone();
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.put(key, copy))
      .catch(() => undefined),
  );
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/realtime')) return;

  const isStatic = url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/fonts/');
  if (isStatic) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        return cacheResponse(event, request, response);
      } catch {
        return new Response('Ресурс недоступен офлайн', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        return cacheResponse(event, request, response, '/');
      } catch {
        const cached = await caches.match('/');
        return cached || new Response('Нет соединения с сервером. Откройте приложение, когда сеть вернётся.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })());
  }
});
