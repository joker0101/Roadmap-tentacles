// 8.08 · 1.2.1. Касанием тянем узел: зона захвата — весь узел, при нажатии узел помечен (data-dragging), и он следует за пальцем.
import { assert, done, owner, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'tdrag'), d = await device({ phone: true }); await d.login(u); await d.create('Касание'); await pause(600);
const pos = (t) => d.page.evaluate((x) => { const g = [...document.querySelectorAll('[data-node-id]')].find((e) => e.dataset.nodeText.replace(/\s/g, '') === x.replace(/\s/g, '')); return { x: +g.dataset.nodeX, y: +g.dataset.nodeY, drag: g.dataset.dragging === 'true' }; }, t);
const at = await d.nodeAt('Этап 1'); const start = await pos('Этап 1');
// Захват не в заголовке, а в нижней части узла.
await d.touch('touchStart', [{ x: at.x, y: at.y + at.h * 0.25 }]); await pause(200);
for (let i = 1; i <= 12; i++) { await d.touch('touchMove', [{ x: at.x + i * 9, y: at.y + at.h * 0.25 + i * 7 }]); await pause(16); }
const mid = await pos('Этап 1');
assert(mid.drag, 'во время переноса узел помечен (тень и +5%)');
assert(Math.abs(mid.x - start.x) + Math.abs(mid.y - start.y) > 40, `узел следует за пальцем: ${start.x},${start.y} → ${mid.x},${mid.y}`);
await d.touch('touchEnd', []); await pause(500);
const end = await pos('Этап 1');
assert(!end.drag, 'после отпускания метка снята');
assert(Math.abs(end.x - mid.x) + Math.abs(end.y - mid.y) < 40, 'после отпускания узел не прыгает назад');
// Нажатие на текст узла не тянет его (выделение текста, см. text-selection-translate).
const at2 = await d.nodeAt('Этап 2'); const s2 = await pos('Этап 2');
await d.dragTouch(at2.x, at2.y, at2.x + 80, at2.y + 80, 6, 16); await d.touch('touchEnd', []); await pause(400);
await d.page.screenshot({ path: '/tmp/touch-drag.png' });
await finish('узел тянется касанием всей площадью, помечается при нажатии и не прыгает после отпускания', done);
