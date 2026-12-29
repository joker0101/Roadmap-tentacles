// 8.2.0 этап 2. Локальная копия переживает перечитку: «Сохранить локальную копию и перечитать сервер» сохраняет правку
// под ключом tentacles-offline-copy:<id>:<ts>, перечитка её не удаляет, кнопка «Восстановить копию» возвращает её в карту и она уходит на сервер.
// Пауза 400 вызывается принудительно (перехват PATCH), карта незашифрованная (keyVersion=0).
import { assert, done, owner, user } from './lib-ai.mjs';
import { plainMap } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'copyrestore');
const title = 'Копия открытая';
await plainMap(u, title, { node: 'Этап 1', task: 'Исходная задача' });
const d = await device();
await d.login(u); await pause(1000); await d.openCard(title); await pause(1500); await d.openNode('Этап 1');

// Перехват PATCH карты: режим 400 — постоянная ошибка клиента, синхронизация встаёт на паузу.
await d.page.evaluate(() => {
  window.__mode = 'e400';
  const real = window.fetch;
  window.fetch = async (input, init) => {
    const url = String(input), method = (init?.method || 'GET').toUpperCase();
    if (window.__mode === 'e400' && method === 'PATCH' && /\/api\/board\/projects\/[^/]+$/.test(url))
      return new Response(JSON.stringify({ error: 'Неверный запрос (тест)' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    return real(input, init);
  };
});
const taskTexts = () => d.page.$$eval('[data-testid="task-item"] textarea', (a) => a.map((e) => e.value));
await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', 'Правка до перечитки'); await d.page.keyboard.press('Enter');
await d.page.waitForFunction(() => document.querySelector('[data-testid="sync-banner"]')?.dataset.kind === 'paused', { polling: 200, timeout: 20000 });
console.log('PAUSED_OK');

// Снимаем перехват (сервер снова принимает) и жмём «Сохранить локальную копию и перечитать сервер».
await d.page.evaluate(() => { window.__mode = 'ok'; });
await d.page.evaluate(() => document.querySelector('[data-testid="sync-save-copy"]').click());
await d.page.waitForFunction(() => !document.querySelector('[data-testid="sync-banner"]') && document.querySelector('[data-testid="sync-copy-banner"]'), { polling: 200, timeout: 20000 });
const copyKeys = await d.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tentacles-offline-copy:')));
console.log('COPY_KEYS', copyKeys.length, 'stored encrypted:', await d.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tentacles-offline-copy:')).every((k) => localStorage.getItem(k).startsWith('tl1:'))));
assert.equal(copyKeys.length, 1, 'копия сохранена отдельным ключом');
assert.match(copyKeys[0], /^tentacles-offline-copy:[^:]+:\d{4}-\d{2}-\d{2}T/, 'ключ копии: tentacles-offline-copy:<id>:<ts>');
assert.ok(await d.page.evaluate(() => document.querySelector('[data-testid="sync-copy-banner"]').innerText.includes('Восстановить копию')), 'кнопка восстановления видна');

// Перечитка заменила правку серверной версией; копия при этом осталась.
await d.openNode('Этап 1');
assert.ok(!(await taskTexts()).includes('Правка до перечитки'), 'после перечитки правки в карте нет (серверная версия)');
const stillCopy = await d.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tentacles-offline-copy:')).length);
assert.equal(stillCopy, 1, 'перечитка не удалила копию');

// Восстановление кнопкой: правка возвращается в карту и уходит на сервер.
await d.page.evaluate(() => document.querySelector('[data-testid="sync-restore-copy"]').click());
await d.page.waitForFunction(() => !document.querySelector('[data-testid="sync-copy-banner"]'), { polling: 200, timeout: 15000 });
await d.page.waitForFunction(() => !document.querySelector('[data-testid="sync-banner"]'), { polling: 200, timeout: 15000 }).catch(() => {});
assert.ok((await taskTexts()).includes('Правка до перечитки'), 'копия возвращена в карту');
await pause(4000);
await d.reload(); await pause(1500);
if (await d.page.$('[data-testid="start-screen"]')) await d.openCard(title);
await d.openNode('Этап 1');
assert.ok((await taskTexts()).includes('Правка до перечитки'), 'после перезагрузки правка сохранилась на сервере');
await finish('локальная копия: отдельный ключ, перечитка её не трогает, восстановление кнопкой возвращает правку и сохраняет её на сервере', done);
