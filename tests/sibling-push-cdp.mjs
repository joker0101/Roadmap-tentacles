// 8.2.6 пакет 2 · п.2 (ПК, CDP). Монотонность — внутри колонки братьев; вне неё смещение 0 (решение владельца 8.2.7). Направленное раздвигание братьев в превью вставки.
//  • братья выше точки вставки уходят только вверх, ниже — только вниз (по оси стека);
//  • по другой оси братья не смещаются;
//  • по кадрам движение монотонно (без отката назад);
//  • после отпускания в зазор и после F5 позиции те же (≤0.5 мир. px).
import { assert, done, owner, randomUUID, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'siblingpush');
const nodes = {
  r: { id: 'r', parentId: null, text: 'Корень', children: ['p', 'c'], status: 'none' },
  p: { id: 'p', parentId: 'r', text: 'Ветка-родитель', children: ['a', 'b', 'd'], status: 'none', side: 'right', color: 'cyan' },
  a: { id: 'a', parentId: 'p', text: 'Первый брат', children: [], status: 'none' },
  b: { id: 'b', parentId: 'p', text: 'Второй брат', children: [], status: 'none' },
  d: { id: 'd', parentId: 'p', text: 'Третий брат', children: [], status: 'none' },
  c: { id: 'c', parentId: 'r', text: 'Приходящий', children: [], status: 'none', side: 'right', color: 'blue' },
};
await u.go('import', { maps: [{ id: randomUUID(), title: 'Раздвигание братьев', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });

const d = await device({ viewport: { width: 1400, height: 900 } }); const page = d.page;
await d.login(u); await pause(800);
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Это я'), { polling: 200, timeout: 5000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Это я')?.click()); await pause(300);
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes('Узлов: 5')), { polling: 200, timeout: 20000 });
await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 5')).querySelector('button.block').click());
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

const rect = (id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); const r = g.querySelector('rect:not(.node-halo)').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, id);
const worldPos = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-node-id]')].map((g) => [g.dataset.nodeId, { x: +g.dataset.nodeX, y: +g.dataset.nodeY }])));
const parentOf = (id) => page.evaluate((c) => document.querySelector(`[data-edge-child="${c}"]`)?.dataset.edgeParent ?? null, id);

const A = await rect('a'), B = await rect('b'), D = await rect('d'), C = await rect('c');
const vertical = Math.abs(A.cy - B.cy) >= Math.abs(A.cx - B.cx);
const axis = vertical ? 'y' : 'x';
const cross = vertical ? 'x' : 'y';
// Точка вставки: между a и b (по оси стека). Так a — выше, b и d — ниже.
const mid = { x: (A.cx + B.cx) / 2, y: (A.cy + B.cy) / 2 };
const start = { x: C.cx, y: C.cy }, end = { x: Math.round(mid.x), y: Math.round(mid.y) };

const samples = [];
let pointer = { x: start.x, y: start.y };
const snapshot = async () => { const w = await worldPos(); samples.push({ t: Date.now(), a: w.a, b: w.b, d: w.d, c: w.c, p: { ...pointer } }); };
// Поперечный диапазон колонки братьев (экранные координаты): указатель внутри — рамка слияния активна.
const columnSpan = (() => {
  const rs = [A, B, D];
  const lo = Math.min(...rs.map((r) => r[cross]));
  const hi = Math.max(...rs.map((r) => r[cross] + (vertical ? r.w : r.h)));
  return { lo, hi };
})();
const inColumn = (p) => p[cross] >= columnSpan.lo && p[cross] <= columnSpan.hi;
await snapshot();
// Путь обходит тела братьев справа: указатель не проходит через тело брата (там была бы цель-прикрепление, п.3),
// а входит в зазор между ними горизонтально.
const rightX = Math.round(Math.max(A.x + A.w, B.x + B.w, D.x + D.w) + 60);
const waypoints = [start, { x: rightX, y: start.y }, { x: rightX, y: end.y }, end];
await page.mouse.move(Math.round(start.x), Math.round(start.y)); await page.mouse.down();
for (let leg = 1; leg < waypoints.length; leg += 1) {
  const from = waypoints[leg - 1], to = waypoints[leg];
  for (let i = 1; i <= 24; i += 1) {
    pointer = { x: Math.round(from.x + (to.x - from.x) * i / 24), y: Math.round(from.y + (to.y - from.y) * i / 24) };
    await page.mouse.move(pointer.x, pointer.y);
    await pause(16); await snapshot();
  }
}
for (let i = 0; i < 12; i += 1) { await pause(16); await snapshot(); }
const during = samples.at(-1);
await page.mouse.up();
await pause(900);
await snapshot();

const base = samples[0];
// 1) Направление: a только вверх (вертикальный стек) / влево (горизонтальный); b и d — только вниз / вправо.
const up = (id) => samples.at(-1)[id][axis] - base[id][axis];
assert.ok(up('a') < -1, `брат выше точки вставки не ушёл вверх: ${up('a')} | base ${JSON.stringify(base)} | during ${JSON.stringify(during)} | end ${JSON.stringify(samples.at(-1))} | mid ${JSON.stringify(mid)}`);
assert.ok(up('b') > 1, `брат ниже точки вставки не ушёл вниз: ${up('b')}`);
assert.ok(up('d') > 1, `брат ниже точки вставки не ушёл вниз: ${up('d')}`);
// 2) Ось поперёк стека не меняется.
for (const id of ['a', 'b', 'd']) assert.ok(Math.abs(samples.at(-1)[id][cross] - base[id][cross]) <= 0.5, `${id}: сдвиг поперёк стека ${samples.at(-1)[id][cross] - base[id][cross]}`);
// 3) Монотонность по кадрам ВНУТРИ колонки (решение владельца, вариант а): пока указатель в поперечном диапазоне
//    колонки, шаги каждого брата одного знака, без отката назад. Вне колонки смещение брата 0 (без отката).
const inCol = samples.map((s) => inColumn(s.p));
const lastIn = samples.map((s, i) => (inCol[i] ? i : -1)).filter((i) => i >= 0).at(-1);
for (const id of ['a', 'b', 'd']) {
  const sign = Math.sign(samples[lastIn][id][axis] - base[id][axis]);
  const steps = [];
  for (let i = 1; i < samples.length; i += 1) if (inCol[i] && inCol[i - 1]) steps.push(samples[i][id][axis] - samples[i - 1][id][axis]);
  const sig = steps.filter((v) => Math.abs(v) > 0.5);
  const dbg = []; for (let i = 1; i < samples.length; i += 1) if (inCol[i] && inCol[i - 1] && Math.abs(samples[i][id][axis] - samples[i - 1][id][axis]) > 0.5) dbg.push([i, +(samples[i][id][axis] - base[id][axis]).toFixed(1), samples[i].p, +samples[i].c[axis].toFixed(1), +samples[i].c[cross].toFixed(1)]);
  assert.ok(sig.every((v) => Math.sign(v) === sign), `${id}: откат назад внутри колонки | steps ${JSON.stringify(sig.map((v) => +v.toFixed(1)))} | ${JSON.stringify(dbg.slice(0, 6))} | span ${JSON.stringify(columnSpan)} base ${JSON.stringify(base[id])}`);
  for (let i = 0; i < samples.length; i += 1) {
    if (inCol[i]) continue;
    assert.ok(Math.abs(samples[i][id][axis] - base[id][axis]) <= 0.5, `${id}: смещение ${samples[i][id][axis] - base[id][axis]} вне колонки (кадр ${i})`);
  }
}
// 4) Отпускание в зазор: c — ребёнок p; раздвинутые братья не налезают на узел.
assert.equal(await parentOf('c'), 'p', 'после отпускания в зазор родитель — ветка братьев');
const A2 = await rect('a'), B2 = await rect('b'), C2 = await rect('c');
assert.ok(A2[axis === 'y' ? 'y' : 'x'] + A2[axis === 'y' ? 'h' : 'w'] <= C2[axis === 'y' ? 'y' : 'x'] + 1, 'a перекрывает узел');
assert.ok(B2[axis === 'y' ? 'y' : 'x'] >= C2[axis === 'y' ? 'y' : 'x'] + C2[axis === 'y' ? 'h' : 'w'] - 1, 'b перекрывает узел');
// 5) Превью = финал: последний кадр превью совпадает с позицией после отпускания (≤2 px).
const finalWorld = (await worldPos()).c;
const lastPreview = during.c;
assert.ok(Math.hypot(finalWorld.x - lastPreview.x, finalWorld.y - lastPreview.y) <= 2, `финал не совпал с превью: ${JSON.stringify(finalWorld)} vs ${JSON.stringify(lastPreview)}`);
console.log('PUSH ' + JSON.stringify({ ось: axis, a: up('a').toFixed(1), b: up('b').toFixed(1), d: up('d').toFixed(1) }));

// 6) F5: те же позиции.
const beforeWorld = await worldPos();
await page.reload({ waitUntil: 'domcontentloaded' }); await pause(1500);
await d.wait(() => document.querySelector('[data-layer="nodes"]'), 15000).catch(() => {});
await pause(900);
const C3 = await rect('c').catch(() => null);
if (!C3) { await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 5'))?.querySelector('button.block')?.click()); await pause(900); }
const afterWorld = await worldPos();
for (const id of ['a', 'b', 'd', 'c']) assert.ok(Math.hypot(afterWorld[id].x - beforeWorld[id].x, afterWorld[id].y - beforeWorld[id].y) <= 0.5, `после F5 ${id} сдвинулся: ${JSON.stringify(beforeWorld[id])} → ${JSON.stringify(afterWorld[id])}`);

await finish('ПК: вставка в зазор между братьями — братья выше точки вставки уходят вверх, ниже — вниз, по другой оси не смещаются; по кадрам монотонно; отпускание в зазор и F5 — та же позиция.', done);
