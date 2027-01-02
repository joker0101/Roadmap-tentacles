// 8.07 · 1.4. Кольцо считает только сам узел: «Приборы» 0/2, а не 0/7; у листа без задач кольца нет.
import { assert, center, done, fromTemplate, owner, rings, user } from './lib-807.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'ringcount'), d = await device(); await d.login(u); await fromTemplate(d, 'lifesupport');
let r = await rings(d);
assert.equal(r['Приборы'], '0/2', 'два дочерних узла, без их задач'); assert.equal(r['Датчики'], '0/3'); assert.equal(r['Тревоги'], '0/2'); assert.equal(r['Контуры'], '0/3');
assert.equal((await center(d)).count, '0/18', 'центр — все задачи дерева');
const segs = await d.page.evaluate(() => [...document.querySelectorAll('[data-layer="nodes"] [data-ring]')].map((g) => { const [seg, gap] = g.querySelector('mask circle').getAttribute('stroke-dasharray').split(' ').map(Number); return [Number(g.dataset.ring.split('/')[1]), Number(g.dataset.segments), Math.round(2 * Math.PI * 13 / (seg + gap))]; }));
for (const [total, attr, drawn] of segs) { assert.equal(attr, total); assert.equal(drawn, total, 'частей ровно столько, сколько задач'); }
// Своя задача главнее дочерних узлов; поддерево в кольцо не попадает.
await d.openNode('Приборы'); await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', 'Заказать'); await d.page.keyboard.press('Enter'); await pause(200);
r = await rings(d); assert.equal(r['Приборы'], '0/1');
await d.page.evaluate(() => document.querySelector('[data-testid="task-item"] input[type=checkbox]').click()); await pause(250);
assert.equal((await rings(d))['Приборы'], '1/1'); assert.equal(await d.page.evaluate(() => [...document.querySelectorAll('[data-node-text="Приборы"] [data-ring]')][0].dataset.ringState), 'done');
await d.page.screenshot({ path: '/tmp/ringcount.png' }); await d.press('Закрыть заметку'); await pause(1500); await d.home(); await d.create('Лист');
r = await rings(d); assert.equal(r['Этап 1'], null, 'у листа без задач кольца нет'); assert.equal(r['Лист'], null);
await finish('кольцо считает только сам узел: Приборы 0/2, Датчики 0/3, лист без кольца', done);
