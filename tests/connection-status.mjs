// 8.08 (пункт 1). Живой сервер не даёт ложного «Нет связи»; 500 и 409 видны по-своему; правки после сбоя не теряются.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'conn'), d = await device();
await d.login(u); await d.create('Связь'); await d.openNode('Этап 1');
const tasks = () => d.page.evaluate(() => [...document.querySelectorAll('[data-testid="task-item"]')].map((x) => x.textContent).join('|'));
const status = () => d.page.evaluate(() => document.querySelector('[aria-live], [role="status"]')?.textContent ?? '');
const banner = () => d.page.evaluate(() => document.querySelector('[data-testid="sync-banner"]')?.dataset.kind ?? null);

// 1. Один сбой /system не показывает «Нет связи» на живом сервере.
// Перехват на уровне страницы: window.fetch подменяем так же, как в edit-during-save.
await d.page.evaluate(() => {
  window.__sysFails = 1; window.__patchStatus = 0; window.__hang = false;
  const real = window.fetch;
  window.fetch = async (input, init) => {
    const url = String(input), method = (init?.method || 'GET').toUpperCase();
    if (url.includes('/api/board/system') && window.__sysFails > 0) { window.__sysFails -= 1; throw new TypeError('network'); }
    // Зависший запрос: ответа нет, пока клиент сам не прервёт его по таймауту.
    if (method === 'PATCH' && /\/api\/board\/projects\/[^/]+$/.test(url) && window.__hang) {
      return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    }
    if (method === 'PATCH' && /\/api\/board\/projects\/[^/]+$/.test(url) && window.__patchStatus) {
      return new Response(JSON.stringify({ error: 'Ошибка сервера (тест)' }), { status: window.__patchStatus, headers: { 'Content-Type': 'application/json' } });
    }
    return real(input, init);
  };
});
await pause(6000);
const label = await d.page.evaluate(() => document.querySelector('[aria-label^="Сервер:"]')?.getAttribute('aria-label') ?? '');
assert.ok(!/нет связи/.test(label), `ложное «Нет связи» после одного сбоя: ${label}`);

// 2. Сервер отвечает 500: правка не пропадает, пауза не ставится (временный сбой), статус честный.
const setFail = (code) => d.page.evaluate((c) => { window.__patchStatus = c; }, code);
await setFail(500);
await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', 'Черновик при 500'); await d.page.keyboard.press('Enter');
await d.wait(() => /ошибкой 500/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? ''));
assert.equal(await banner(), null, 'при временной ошибке не должен появляться баннер паузы');

// 3. 409 конфликт: баннер с действиями; после «Повторить» правка уходит на сервер.
await setFail(409);
await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', 'Правка при конфликте'); await d.page.keyboard.press('Enter');
await d.wait(() => document.querySelector('[data-testid="sync-banner"]'));
assert.equal(await banner(), 'conflict');
await setFail(0);
await d.tap('sync-retry'); await pause(300);
await d.page.waitForFunction(() => !document.querySelector('[data-testid="sync-banner"]'), { polling: 200, timeout: 10000 }).catch(() => {});
assert.equal(await banner(), null, 'баннер не закрылся после «Повторить»');

// 3b. Сервер не отвечает: клиент прерывает запрос по таймауту, честный статус, правка не теряется.
await d.page.evaluate(() => { window.__hang = true; });
await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', 'Правка при таймауте'); await d.page.keyboard.press('Enter');
await d.page.waitForFunction(() => /не ответил вовремя/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? ''), { polling: 500, timeout: 60000 });
await d.page.evaluate(() => { window.__hang = false; });

// 4. Правки дошли до сервера: после перезагрузки обе задачи на месте.
await d.page.waitForFunction(() => /Все изменения сохранены/.test(document.body.innerText), { polling: 200, timeout: 15000 }).catch(() => {});
await d.reload();
if (await d.page.$('[data-testid="start-screen"]')) await d.openCard('Связь');
await d.openNode('Этап 1');
await d.page.waitForFunction(() => document.querySelectorAll('[data-testid="task-item"]').length >= 2, { polling: 200, timeout: 15000 });
const after = await tasks();
assert.ok(after.includes('Черновик при 500'), `правка при 500 потеряна: ${after}`);
assert.ok(after.includes('Правка при конфликте'), `правка при 409 потеряна: ${after}`);
assert.ok(after.includes('Правка при таймауте'), `правка при таймауте потеряна: ${after}`);
await finish('живой сервер без ложного «Нет связи»; 500 и 409 видны; правки после сбоя сохраняются', done);
