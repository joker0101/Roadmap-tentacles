// 8.06 · 2.2. Кольцо подзадач: 0/3 пустое, 1/3, 2/3, 3/3 зелёное.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'ring'), d = await device(); await d.login(u); await d.create('Кольцо'); await d.openNode('Этап 1');
for (const t of ['а', 'б', 'в']) { await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', t); await d.page.keyboard.press('Enter'); await pause(120); }
const ring = () => d.page.evaluate(() => { const g = document.querySelector('[data-layer="nodes"] [data-ring]'), f = g.querySelector('[data-ring-fill]'), c = parseFloat(f.getAttribute('stroke-dasharray')), parts = g.querySelector('mask circle').getAttribute('stroke-dasharray').split(' ').map(Number); return { text: g.querySelector('text').textContent, state: g.dataset.ringState, part: 1 - Number(f.getAttribute('stroke-dashoffset')) / c, stroke: f.getAttribute('stroke'), shown: getComputedStyle(f).stroke, glow: getComputedStyle(f).filter, segments: Math.round(c / (parts[0] + parts[1])), size: g.getBoundingClientRect().width / Number(document.querySelector('[data-layer="nodes"]').getCTM().a) }; });
const near = (a, b) => Math.abs(a - b) < .001;
let r = await ring(); assert.equal(r.text, '0/3'); assert.equal(r.state, 'empty'); assert(near(r.part, 0)); assert.equal(r.segments, 3); assert(r.size > 25, `диаметр ${r.size}`); assert.match(r.glow, /drop-shadow/);
for (const i of [1, 2, 3]) { await d.page.evaluate((n) => document.querySelectorAll('[data-testid="task-item"] input[type=checkbox]')[n].click(), i - 1); await pause(200); r = await ring(); assert.equal(r.text, `${i}/3`); assert(near(r.part, i / 3)); assert.equal(r.state, i === 3 ? 'done' : 'part'); if (i < 3) assert.notEqual(r.stroke, 'var(--ok)'); }
assert.equal(r.stroke, 'var(--ok)'); assert.equal(r.shown, 'rgb(52, 211, 153)');
await d.press('Закрыть заметку'); await d.page.screenshot({ path: '/tmp/ring.png' });
await finish('кольцо растёт 0/3 → 1/3 → 2/3 → 3/3 и становится зелёным', done);
