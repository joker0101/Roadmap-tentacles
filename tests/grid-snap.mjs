// 8.08 (пункт 3). Кнопка «Привязка к сетке»: сетка на холсте, состояние переживает F5, дроп выравнивается по 50 (8.1.1).
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'grid'), d = await device();
const page = d.page;
await d.login(u); await d.create('Сетка'); await d.openNode('Этап 1');

const pressed = () => page.evaluate(() => document.querySelector('[data-testid="snap-toggle"]')?.getAttribute('aria-pressed'));
assert.equal(await pressed(), 'false', 'по умолчанию привязка выключена');
assert.equal(await page.evaluate(() => !!document.querySelector('[data-testid="snap-grid"]')), false);

await d.tap('snap-toggle');
await d.page.waitForFunction(() => !!document.querySelector('[data-testid="snap-grid"]'), { polling: 200, timeout: 5000 });
assert.equal(await pressed(), 'true');

// Переживает перезагрузку.
await d.reload();
if (await page.$('[data-testid="start-screen"]')) await d.openCard('Сетка');
await d.openNode('Этап 1');
await page.waitForFunction(() => document.querySelector('[data-testid="snap-toggle"]')?.getAttribute('aria-pressed') === 'true', { polling: 200, timeout: 8000 });

// Свободный дроп на пустое место: координаты узла кратны 50.
const from = await d.nodeAt('Этап 1');
await page.mouse.move(from.x, from.y); await page.mouse.down();
for (let i = 1; i <= 20; i++) { await page.mouse.move(from.x + 7 * i + 3, from.y + 150 + 5 * i); await pause(16); }
await page.mouse.up(); await pause(900);
const pos = await page.evaluate(() => { const g = [...document.querySelectorAll('[data-node-id]')].find((e) => e.dataset.nodeText.replace(/\s/g, '') === 'Этап1'); return g ? { x: +g.dataset.nodeX, y: +g.dataset.nodeY } : null; });
assert.ok(pos, 'узел «Этап 1» пропал');
assert.ok(Math.abs(pos.x / 50 - Math.round(pos.x / 50)) < 0.01 && Math.abs(pos.y / 50 - Math.round(pos.y / 50)) < 0.01, `узел не выровнен по сетке 50: ${pos.x}, ${pos.y}`);

// Выключаем: сетка исчезает.
await d.tap('snap-toggle');
await page.waitForFunction(() => !document.querySelector('[data-testid="snap-grid"]'), { polling: 200, timeout: 5000 });
await finish('привязка к сетке: кнопка, состояние после F5, выравнивание дропа, выключение', done);
