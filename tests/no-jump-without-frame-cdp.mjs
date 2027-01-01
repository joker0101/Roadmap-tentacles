// 8.2.6 ТЗ-fixes пункт 1 (ПК, CDP): ветка не перескакивает на другие узлы без рамки слияния.
//  • Подход к чужому узлу на 15–30 px (вне тела): рамки слияния нет, соседи и их подзадачи не двигаются, родитель не меняется;
//  • Указатель на теле узла: рамка слияния (magnet-ring) появляется на нём — и только тогда ветка подвешивается к нему.
import { assert, done, owner, randomUUID, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'nojump');
const nodes = {
  r: { id: 'r', parentId: null, text: 'Корень', children: ['p', 'x'], status: 'none' },
  p: { id: 'p', parentId: 'r', text: 'Ветка-сосед', children: ['a', 'b'], status: 'none', side: 'right', color: 'cyan' },
  a: { id: 'a', parentId: 'p', text: 'Подзадача А', children: [], status: 'none' },
  b: { id: 'b', parentId: 'p', text: 'Подзадача Б', children: [], status: 'none' },
  x: { id: 'x', parentId: 'r', text: 'Переносимая ветка', children: [], status: 'none', side: 'right', color: 'blue' },
};
await u.go('import', { maps: [{ id: randomUUID(), title: 'Без перескока', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });

const d = await device({ viewport: { width: 1400, height: 900 } }); const page = d.page;
await d.login(u); await pause(800);
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Это я'), { polling: 200, timeout: 5000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Это я')?.click()); await pause(300);
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes('Узлов: 4')), { polling: 200, timeout: 20000 });
await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 4')).querySelector('button.block').click());
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

const rect = (id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); const r = g.querySelector('rect:not(.node-halo)').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, id);
const worldPos = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-node-id]')].map((g) => [g.dataset.nodeId, { x: +g.dataset.nodeX, y: +g.dataset.nodeY }])));
const parentOf = (id) => page.evaluate((c) => document.querySelector(`[data-edge-child="${c}"]`)?.dataset.edgeParent ?? null, id);
const ringOn = () => page.evaluate(() => document.querySelectorAll('.magnet-ring').length > 0);

const X = await rect('x'), A = await rect('a');
// Точка подхода: 22 px правее тела «Подзадача А» (вне тела, в пределах прежнего радиуса 30 px).
const approach = { x: Math.round(A.x + A.w + 22), y: Math.round(A.cy) };
const start = { x: Math.round(X.cx), y: Math.round(X.cy) };
const before = await worldPos();

await page.mouse.move(start.x, start.y); await page.mouse.down();
// База — после нажатия и устаканивания раскладки (чтобы не мерить досчёт первого кадра как «перескок»).
await pause(400);
const before2 = await worldPos();
// Путь справа от стека: по пути указатель не проходит близко к телу «Подзадачи А» (иначе — прикрепление по дороге).
const farRight = { x: approach.x + 140, y: start.y };
const legs = [farRight, approach];
let from = start;
for (const to of legs) for (let i = 1; i <= 24; i += 1) {
  await page.mouse.move(Math.round(from.x + (to.x - from.x) * i / 24), Math.round(from.y + (to.y - from.y) * i / 24));
  await pause(16);
  // Во время пути рамка не должна появляться, пока указатель вне тела (проверяем на каждом шаге в конце пути — см. ниже).
}
await pause(200);
// 1) Вне тела: рамки нет, соседи на месте, родитель не меняется.
assert.equal(await ringOn(), false, 'рамка слияния появилась вне тела узла');
const mid = await worldPos();
for (const id of ['p', 'a', 'b']) assert.ok(Math.hypot(mid[id].x - before2[id].x, mid[id].y - before2[id].y) <= 0.5, `${id} сдвинулся без рамки: ${JSON.stringify(before2[id])} → ${JSON.stringify(mid[id])}`);
await page.mouse.up(); await pause(900);
assert.equal(await parentOf('x'), 'r', 'ветка подвесилась к узлу без рамки слияния');

// 2) На теле узла «Подзадача А»: рамка появляется, и ветка подвешивается к нему.
const A2 = await rect('a'); const X2 = await rect('x');
await page.mouse.move(Math.round(X2.cx), Math.round(X2.cy)); await page.mouse.down();
const onBody = { x: Math.round(A2.cx), y: Math.round(A2.cy) };
for (let i = 1; i <= 24; i += 1) {
  await page.mouse.move(Math.round(X2.cx + (onBody.x - X2.cx) * i / 24), Math.round(X2.cy + (onBody.y - X2.cy) * i / 24));
  await pause(16);
}
await pause(200);
assert.equal(await ringOn(), true, 'на теле узла рамка слияния не появилась');
await page.mouse.up(); await pause(900);
assert.equal(await parentOf('x'), 'a', 'на теле узла ветка не подвесилась');

await finish('ПК: ветка не перескакивает на соседние узлы без рамки слияния; рамка появляется на теле узла, и только тогда ветка подвешивается.', done);
