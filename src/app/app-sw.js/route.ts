/**
 * Рабочий процесс приложения. Офлайн-оболочка целиком в public/sw.js, она подключается без изменений.
 * Здесь добавлены докачка файлов для офлайна и push. В push нет содержимого: текст ниже постоянный.
 */
const WORKER = `// Ответ 404 нужно закрыть самим: иначе несколько отсутствующих файлов занимают все соединения браузера, и установка зависает.
Cache.prototype.add = async function (request) {
  const response = await fetch(request);
  if (!response.ok) { if (response.body) await response.body.cancel(); throw new TypeError('HTTP ' + response.status); }
  await this.put(request, response);
};
importScripts('/sw.js');
self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'keep' || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(event.data.urls.slice(0, 400).map(async (raw) => {
      const url = new URL(raw, self.location.origin);
      if (url.origin !== self.location.origin || !/^\\/(_next\\/static|icons|fonts)\\//.test(url.pathname)) return;
      if (!(await cache.match(url.href))) await cache.add(url.href).catch(() => undefined);
    }));
    if (event.source) event.source.postMessage({ type: 'kept' });
  })());
});
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open.some((c) => c.focused)) return;
    await self.registration.showNotification('ТЕНТАКЛИ', { body: 'Вас упомянули. Откройте программу, чтобы прочитать.', tag: 'mention', renotify: true, lang: 'ru' });
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) await open.focus(); else await self.clients.openWindow('/');
  })());
});
`;
export const dynamic = 'force-static';
export const GET = () => new Response(WORKER, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' } });
