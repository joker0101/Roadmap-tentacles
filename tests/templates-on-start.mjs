// 8.07 · 1.2. Восемь карточек шаблонов в одной сетке, отдельной кнопки и окна больше нет.
import { assert, done } from './lib-807.mjs';
import { device, finish } from './lib-browser.mjs';
const d = await device();
const cards = await d.page.evaluate(() => [...document.querySelectorAll('[data-testid^="preset-card-"]')].map((c) => { const r = c.getBoundingClientRect(); return { id: c.dataset.testid.slice(12), title: c.querySelector('b').textContent, svg: Boolean(c.querySelector('svg')), tag: c.querySelector('.rounded-full').textContent, count: c.querySelector('[data-testid="preset-count"]').textContent, w: Math.round(r.width), y: Math.round(r.y), h: Math.round(r.height), cls: c.className }; }));
assert.deepEqual(cards.map((c) => c.id), ['gamedev', 'app', 'launch', 'study', 'print3d', 'animation', 'game', 'lifesupport']);
assert.equal(new Set(cards.map((c) => c.title)).size, 8, 'названия не повторяются'); assert.equal(new Set(cards.map((c) => c.cls)).size, 1, 'один стиль'); assert(new Set(cards.map((c) => c.w)).size <= 2, 'одна ширина'); assert.equal(new Set(cards.map((c) => c.y)).size, 2, 'два ряда по четыре');
for (const c of cards) { assert(c.svg && c.tag); assert.match(c.count, /^\d+ ветв(ь|и|ей) · \d+ задач(а|и)?$/); }
assert.equal(cards.at(-1).count, '4 ветви · 18 задач');
assert(!(await d.text()).includes('Новая карта из шаблона')); assert.equal(await d.page.$('[data-testid="start-template"]'), null);
await d.page.screenshot({ path: '/tmp/start.png', fullPage: false }); await d.page.evaluate(() => document.querySelector('main').scrollTo(0, 9999)); await d.page.screenshot({ path: '/tmp/start2.png' });
for (const width of [390, 820, 1100, 1920]) { await d.page.setViewport({ width, height: 900 }); assert(await d.page.evaluate(() => [...document.querySelectorAll('[data-testid^="preset-card-"]')].every((c) => { const r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && c.scrollWidth <= c.clientWidth + 1; })), `ширина ${width}`); }
await d.tap('preset-card-print3d'); await d.onMap('Постобработка');
await finish('восемь шаблонов в общей сетке, кнопки «Новая карта из шаблона» нет', done);
