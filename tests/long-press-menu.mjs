// 8.08 · 1.2.3. Долгое нажатие 500 мс на узле — контекстное меню с «Редактировать», «Добавить задачу», «Развить с ИИ», «Перевести», «Иконка», «Удалить»; вибрация.
import { assert, done, owner, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'tlong'), d = await device({ phone: true }); await d.login(u); await d.create('Меню'); await pause(600);
await d.page.evaluate(() => { window.__vib = []; navigator.vibrate = (ms) => { window.__vib.push(ms); return true; }; });
const at = await d.nodeAt('Этап 1');
await d.touch('touchStart', [{ x: at.x, y: at.y }]); await pause(300); assert(!(await d.page.$('[data-testid="context-menu"]')), 'до 500 мс меню ещё нет');
await pause(350); await d.touch('touchEnd', []); await pause(250);
await d.tid('context-menu');
const items = await d.page.$$eval('[data-testid="context-menu"] button', (b) => b.map((x) => x.innerText.trim()));
for (const t of ['Редактировать', 'Добавить задачу', 'Развить с ИИ', 'Перевести', 'Иконка', 'Удалить']) assert(items.some((i) => i.startsWith(t) || i.includes(t)), `нет пункта «${t}»: ${items}`);
assert.deepEqual(await d.page.evaluate(() => window.__vib), [45], 'вибрация при длинном нажатии');
// «Добавить задачу» открывает поле задач узла.
await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="context-menu"] button')].find((b) => b.innerText.includes('Добавить задачу')).click());
await pause(500); assert(await d.page.$('input[aria-label="Новая задача"]') || await d.page.$('[data-tr-key^="task-new:"]'), 'поле новой задачи открыто');
await d.press('Закрыть заметку').catch(() => {});
await finish('долгое нажатие 500 мс открывает меню с 6 пунктами и вибрацией', done);
