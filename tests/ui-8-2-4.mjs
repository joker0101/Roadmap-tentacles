// 8.2.4 (п.2, п.3): чат ИИ — плавающее окно, не прижат к низу экрана, перетаскивается за шапку;
// в заметке узла поля «Новая задача» нет, пока не нажата «+» в заголовке «Задачи».
import { assert, done, owner, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'ui824'), d = await device({ viewport: { width: 1400, height: 900 } });
await d.login(u); await d.create('UI 8.2.4'); await pause(1500); await d.selectNode('Этап 1');

// Чат: плавающий, верх около шапки, не привязан к нижнему краю.
await d.tap('ai-chat-open'); await pause(400);
const box = () => d.page.evaluate(() => { const r = document.querySelector('[data-testid="ai-chat"]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, vh: innerHeight }; });
const b0 = await box();
assert.ok(b0.y < 200, `чат не у верхнего края: y=${b0.y}`);
assert.ok(b0.y + b0.h < b0.vh - 4 || b0.h < b0.vh - 120, `чат всё ещё прижат к низу: ${JSON.stringify(b0)}`);
// Перетаскивание за шапку.
const hdr = await d.page.$eval('[data-testid="ai-chat-handle"]', (h) => { const r = h.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 10 }; });
await d.page.mouse.move(hdr.x, hdr.y); await d.page.mouse.down();
for (let i = 1; i <= 10; i++) { await d.page.mouse.move(hdr.x - 40 * i, hdr.y + 6 * i); await pause(16); }
await d.page.mouse.up(); await pause(300);
const b1 = await box();
assert.ok(Math.abs(b1.x - (b0.x - 400)) < 8 && Math.abs(b1.y - (b0.y + 60)) < 8, `окно не перетаскивается: ${JSON.stringify(b0)} → ${JSON.stringify(b1)}`);
await d.press('Закрыть ассистента');

// Заметка: поля «Новая задача» до «+» нет.
await d.openNode('Этап 1'); await pause(300);
assert.equal(await d.page.$('[aria-label="Новая задача"]'), null, 'поле «Новая задача» видно без нажатия «+»');
await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(200);
assert.ok(await d.page.$('[aria-label="Новая задача"]'), 'после «+» поле не открылось');
await finish('чат ИИ плавающий и перетаскивается; в заметке поле задачи открывается «+»', done);
