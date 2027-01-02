// 8.06. Правка, сделанная, пока предыдущая ещё отправляется, не пропадает.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'slow'), d = await device(); await d.login(u); await d.create('Медленная связь'); await d.openNode('Этап 1');
for (const t of ['а', 'б', 'в']) { await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', t); await d.page.keyboard.press('Enter'); await pause(120); }
await pause(4000);
// Ответ на сохранение карты приходит на 1,5 секунды позже.
await d.page.evaluate(() => {
  const real = window.fetch; window.slow = 0;
  window.fetch = async (...a) => { const patch = a[1]?.method === 'PATCH' && /projects\/[^/]+$/.test(String(a[0])); if (patch) window.slow++; const r = await real(...a); if (patch) { await new Promise((ok) => setTimeout(ok, 1500)); window.slow--; } return r; };
});
const click = (n) => d.page.evaluate((i) => document.querySelectorAll('[data-testid="task-item"] input[type=checkbox]')[i].click(), n);
const boxes = () => d.page.evaluate(() => [...document.querySelectorAll('[data-testid="task-item"] input[type=checkbox]')].map((x) => +x.checked).join(''));
await click(0); await d.page.waitForFunction(() => window.slow > 0, { timeout: 8000 });
await pause(300); await click(1); await pause(300); await click(2);
assert.equal(await boxes(), '111');
await pause(7000);
assert.equal(await boxes(), '111', 'правки, сделанные во время отправки, пропали');
// И на сервере то же самое: чистое устройство видит все три отметки.
const e = await device(); await e.login(u); await e.openCard('Медленная связь'); await e.wait(() => /Этап\s*1/.test(document.querySelector('[data-layer="nodes"]')?.textContent ?? '')); 
// Кольцо на карте: готовы все три. Карточку не открываем: узел сейчас занят первым устройством.
await e.wait(() => document.querySelector('[data-layer="nodes"] [data-ring]')?.dataset.ring === '3/3');
await finish('правки во время отправки сохраняются на устройстве и на сервере', done);
