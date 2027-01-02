// 8.07 · 1.4. «Проект готов» = 100% в центре: по задачам, а без задач — по статусам узлов.
import { assert, center, done, owner, user } from './lib-807.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'ready'), d = await device(); await d.login(u); await d.create('Готовность');
const status = async (text) => { const at = await d.selectNode(text); await d.page.mouse.click(at.x, at.y, { button: 'right' }); await pause(200); await d.page.evaluate(() => [...document.querySelectorAll('button[title]')].find((b) => b.title === 'Сделано').click()); await pause(300); };
assert.equal((await center(d)).percent, 0);
await status('Этап 1'); assert.deepEqual([(await center(d)).percent, (await center(d)).count], [50, '1/2']);
await status('Этап 2'); assert.equal((await center(d)).percent, 100); assert.equal((await center(d)).title, 'Проект готов');
// Появились задачи: теперь считаются они.
await d.openNode('Этап 1'); for (const t of ['а', 'б', 'в']) { await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', t); await d.page.keyboard.press('Enter'); await pause(120); }
assert.deepEqual([(await center(d)).percent, (await center(d)).count], [0, '0/3']);
const tick = async (i) => { await d.page.evaluate((n) => document.querySelectorAll('[data-testid="task-item"] input[type=checkbox]')[n].click(), i); await pause(250); };
await tick(0); await tick(1); assert.equal((await center(d)).percent, 67); await tick(2); assert.equal((await center(d)).percent, 100);
assert.equal(await d.page.evaluate(() => [...document.querySelectorAll('[data-layer="nodes"] text')].some((t) => t.textContent === '100%')), true, 'процент виден в центре карты');
await tick(2); assert.equal((await center(d)).percent, 67);
await finish('центр: доля узлов без задач, затем доля задач, 100% = проект готов', done);
