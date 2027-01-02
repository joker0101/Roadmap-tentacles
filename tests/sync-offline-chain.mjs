// 8.09 (П1, хвост 8.08). Цепочка rawFetch + офлайн-очередь + busy:
// нет сети (0) → повтор при восстановлении; 408 → повторы; 5xx → повторы; 400 → без повторов, баннер; 409 → баннер конфликта; 423 → повторы; потерь нет.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'chain'), d = await device();
await d.login(u); await d.create('Цепочка связи'); await d.openNode('Этап 1');

// Перехват на уровне страницы: режим ответа на PATCH карты и счётчик запросов.
await d.page.evaluate(() => {
  window.__mode = 'ok'; window.__patch = 0; window.__ok = 0;
  const real = window.fetch;
  window.fetch = async (input, init) => {
    const url = String(input), method = (init?.method || 'GET').toUpperCase();
    if (method === 'PATCH' && /\/api\/board\/projects\/[^/]+$/.test(url)) {
      window.__patch += 1;
      const mode = window.__mode;
      if (mode === 'net') throw new TypeError('network'); // нет сети: fetch падает
      if (mode === 'e400') return new Response(JSON.stringify({ error: 'Неверный запрос (тест)' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      if (mode === 'e500') return new Response(JSON.stringify({ error: 'Ошибка сервера (тест)' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      if (mode === 'e423') return new Response(JSON.stringify({ error: 'Карта занята другим участником (тест)' }), { status: 423, headers: { 'Content-Type': 'application/json' } });
      if (mode === 'e408') return new Response(JSON.stringify({ error: 'Таймаут (тест)' }), { status: 408, headers: { 'Content-Type': 'application/json' } });
      if (mode === 'e409') return new Response(JSON.stringify({ error: 'Конфликт версий (тест)' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
    }
    const r = await real(input, init);
    if (method === 'PATCH' && /\/api\/board\/projects\/[^/]+$/.test(url) && r.ok) window.__ok += 1;
    return r;
  };
});
const setMode = (m) => d.page.evaluate((v) => { window.__mode = v; }, m);
const patches = () => d.page.evaluate(() => window.__patch);
const status = () => d.page.evaluate(() => document.querySelector('[data-testid="sync-status"]')?.textContent ?? '');
const banner = () => d.page.evaluate(() => document.querySelector('[data-testid="sync-banner"]')?.dataset.kind ?? null);
const addTask = async (text) => { await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', text); await d.page.keyboard.press('Enter'); };
const waitStatus = (re, timeout = 20000) => d.page.waitForFunction((src) => new RegExp(src).test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? ''), re.source, { polling: 200, timeout });
const okCount = () => d.page.evaluate(() => window.__ok);
// Ждём, пока сервер примет хотя бы один PATCH после базы b; статус в меню не читаем (он виден только в открытом меню).
const saved = (b) => d.page.waitForFunction((b0) => window.__ok > b0, { polling: 200, timeout: 25000 }, b).catch((e) => { throw e; });

// 1. Нет сети (статус 0): правка в очереди, повторы идут, после восстановления уходит без потерь.
await setMode('net');
const n0 = await patches();
await addTask('Офлайн-правка');
await pause(4500);
const n1 = await patches();
const ok0 = await okCount();
assert.ok(n1 - n0 >= 2, `при отсутствии сети очередь не повторяет запрос: ${n0} → ${n1}`);
assert.equal(await banner(), null, 'при нет сети баннер паузы не должен появляться');
await setMode('ok');
await saved(ok0);

// 2. 400 (постоянная ошибка клиента): повторов нет, появляется баннер паузы, правка в черновике.
await setMode('e400');
await addTask('Правка при 400');
await d.page.waitForFunction(() => document.querySelector('[data-testid="sync-banner"]')?.dataset.kind === 'paused', { polling: 200, timeout: 20000 });
const p400a = await patches();
await pause(6000);
const p400b = await patches();
assert.equal(p400b - p400a, 0, `при 400 очередь повторяет запрос (${p400a} → ${p400b})`);
// «Повторить» после устранения причины — правка уходит на сервер.
await setMode('ok');
const ok2 = await okCount();
await d.tap('sync-retry');
await d.page.waitForFunction(() => !document.querySelector('[data-testid="sync-banner"]'), { polling: 200, timeout: 15000 });
await saved(ok2);

// 3. 500 (временная ошибка): очередь повторяет сама, баннера нет.
await setMode('e500');
const p500a = await patches();
await addTask('Правка при 500');
await pause(5000);
const p500b = await patches();
assert.ok(p500b - p500a >= 2, `при 500 очередь не повторяет (${p500a} → ${p500b})`);
assert.equal(await banner(), null, 'при 500 не должен появляться баннер паузы');
const ok3b = await okCount();
await setMode('ok');
await saved(ok3b);

// 4. 423 (карта занята): повтор без баннера, после освобождения правка уходит.
await setMode('e423');
const p423a = await patches();
await addTask('Правка при 423');
await pause(6000);
const p423b = await patches();
assert.ok(p423b - p423a >= 2, `при 423 очередь не повторяет (${p423a} → ${p423b})`);
const ok4b = await okCount();
await setMode('ok');
await saved(ok4b);

// 5. 408 (таймаут): временная ошибка — очередь повторяет сама, баннера нет.
await setMode('e408');
const p408a = await patches();
await addTask('Правка при 408');
await pause(5000);
const p408b = await patches();
assert.ok(p408b - p408a >= 2, `при 408 очередь не повторяет (${p408a} → ${p408b})`);
assert.equal(await banner(), null, 'при 408 не должен появляться баннер паузы');
const ok5b = await okCount();
await setMode('ok');
await saved(ok5b);

// 6. 409 (конфликт): повторов нет, баннер «Повторить / Перечитать / Сохранить локально»; «Повторить» возобновляет синхронизацию.
await setMode('e409');
await addTask('Правка при 409');
await d.page.waitForFunction(() => document.querySelector('[data-testid="sync-banner"]')?.dataset.kind === 'conflict', { polling: 200, timeout: 20000 });
for (const id of ['sync-retry', 'sync-reload', 'sync-save-copy']) assert.ok(await d.page.$(`[data-testid="${id}"]`), `в баннере конфликта нет кнопки ${id}`);
const p409a = await patches();
await pause(6000);
const p409b = await patches();
assert.equal(p409b - p409a, 0, `при 409 очередь повторяет запрос (${p409a} → ${p409b})`);
// Синхронизация не выключается навсегда: после устранения конфликта «Повторить» отправляет правку.
await setMode('ok');
const ok6 = await okCount();
await d.tap('sync-retry');
await d.page.waitForFunction(() => !document.querySelector('[data-testid="sync-banner"]'), { polling: 200, timeout: 15000 });
await saved(ok6);

// 7. Потерь нет: после перезагрузки все правки на месте.
await d.reload();
if (await d.page.$('[data-testid="start-screen"]')) await d.openCard('Цепочка связи');
await d.openNode('Этап 1');
await d.page.waitForFunction(() => document.querySelectorAll('[data-testid="task-item"]').length >= 4, { polling: 200, timeout: 15000 }).catch(() => {});
const tasks = await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="task-item"]')].map((x) => x.textContent).join('|'));
for (const t of ['Офлайн-правка', 'Правка при 400', 'Правка при 500', 'Правка при 423', 'Правка при 408', 'Правка при 409']) {
  assert.ok(tasks.includes(t), `правка «${t}» потеряна: ${tasks}`);
}
await finish('нет сети → очередь и повтор; 400 без повторов с баннером; 500, 423, 408 повторяются; 409 — баннер конфликта, возобновление; потерь нет', done);
