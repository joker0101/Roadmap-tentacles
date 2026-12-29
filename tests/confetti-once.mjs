// 8.07 · 2.2. Салют один раз на переход в 100%; повтор только после снятия галочки.
import { assert, center, done, owner, user } from './lib-807.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'party'), d = await device(); await d.login(u); await d.create('Салют'); await d.openNode('Этап 1');
for (const t of ['а', 'б']) { await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', t); await d.page.keyboard.press('Enter'); await pause(120); }
await d.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
await d.page.evaluate(() => { window.shows = 0; new MutationObserver((all) => { for (const m of all) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches('[data-testid="confetti"]') || n.querySelector('[data-testid="confetti"]'))) window.shows++; }).observe(document.body, { childList: true, subtree: true }); });
const shows = () => d.page.evaluate(() => window.shows), tick = async (i) => { await d.page.evaluate((n) => document.querySelectorAll('[data-testid="task-item"] input[type=checkbox]')[n].click(), i); await pause(120); };
await tick(0); assert.equal(await shows(), 0); await tick(1); assert.equal((await center(d)).percent, 100); assert.equal(await shows(), 1);
const lit = () => d.page.evaluate(() => { const c = document.querySelector('[data-testid="confetti"]'); if (!c) return null; const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, sx = 0; for (let i = 3; i < p.length; i += 4) if (p[i] > 60) { n++; sx += (i >> 2) % c.width; } return { n, x: sx / n / c.width }; });
await pause(200); const first = await lit(); assert(first.n > 300, `видно ${first?.n}`); await d.page.screenshot({ path: '/tmp/confetti.png' });
const root = await d.page.evaluate(() => { const r = document.querySelector('[data-layer="nodes"] [data-node-text="Салют"]').getBoundingClientRect(); return (r.x + r.width / 2) / innerWidth; }); assert(Math.abs(first.x - root) < .12, `из центра: ${first.x} / ${root}`);
const started = Date.now(); await d.page.waitForFunction(() => !document.querySelector('[data-testid="confetti"]'), { polling: 50 }); assert(Date.now() - started < 2300, 'салют короткий');
// Другие правки при 100% салют не повторяют.
await d.type('textarea', 'заметка'); await pause(400); assert.equal(await shows(), 1);
await tick(1); assert.equal(await shows(), 1); await tick(1); assert.equal(await shows(), 2, 'снять и вернуть: ещё один раз');
await pause(2400); await d.reload(); if (await d.page.$('[data-testid="start-screen"]')) { await d.card('Салют'); await d.openCard('Салют'); } await d.onMap('Этап 1'); await pause(800); assert.equal(await d.page.$('[data-testid="confetti"]'), null, 'открытие готовой карты без салюта');
await finish('салют один раз на переход в 100%, из центра, меньше 2 секунд', done);
