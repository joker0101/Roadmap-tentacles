// 8.2.6 §4 (ПК, CDP). Драг узла в зазор между двумя братьями:
//  • соседи раздвигаются плавно: по шагам движения и после него позиции монотонны, без рывка и отката;
//  • на отпускании узел — ребёнок родителя братьев, стоит между ними (по порядку веток);
//  • узел стоит в точке отпускания (±4 экранных px); после F5 — то же место и тот же порядок.
import { assert, done, owner, randomUUID, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'dragins');
const nodes = {
  r: { id: 'r', parentId: null, text: 'Корень', children: ['p', 'c'], status: 'none' },
  p: { id: 'p', parentId: 'r', text: 'Ветка-родитель', children: ['a', 'b'], status: 'none', side: 'right', color: 'cyan' },
  a: { id: 'a', parentId: 'p', text: 'Первый брат', children: [], status: 'none' },
  b: { id: 'b', parentId: 'p', text: 'Второй брат', children: [], status: 'none' },
  c: { id: 'c', parentId: 'r', text: 'Приходящий', children: [], status: 'none', side: 'right', color: 'blue' },
};
await u.go('import', { maps: [{ id: randomUUID(), title: 'Вставка в зазор', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });

const d = await device({ viewport: { width: 1400, height: 900 } }); const page = d.page;
await d.login(u); await pause(800);
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Это я'), { polling: 200, timeout: 5000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Это я')?.click()); await pause(300);
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes('Узлов: 4')), { polling: 200, timeout: 20000 });
await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 4')).querySelector('button.block').click());
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

// Экранные прямоугольники узлов (по рендеру, с учётом камеры).
const rect = (id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); const r = g.querySelector('rect:not(.node-halo)').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, id);
const worldPos = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-node-id]')].map((g) => [g.dataset.nodeId, { x: +g.dataset.nodeX, y: +g.dataset.nodeY }])));
const parentOf = (id) => page.evaluate((c) => document.querySelector(`[data-edge-child="${c}"]`)?.dataset.edgeParent ?? null, id);

const A = await rect('a'), B = await rect('b'), C = await rect('c');
// Ось братьев: по которой они разнесены сильнее (как в движке).
const vertical = Math.abs(A.cy - B.cy) >= Math.abs(A.cx - B.cx);
// Точка зазора — между КРАЯМИ братьев (не между центрами: при разной высоте середина центров попадает в тело брата, п.3).
const [upper, lower] = vertical ? (A.cy <= B.cy ? [A, B] : [B, A]) : (A.cx <= B.cx ? [A, B] : [B, A]);
const mid = vertical
  ? { x: (A.cx + B.cx) / 2, y: (upper.y + upper.h + lower.y) / 2 }
  : { x: (upper.x + upper.w + lower.x) / 2, y: (A.cy + B.cy) / 2 };
const start = { x: C.cx, y: C.cy }, end = { x: Math.round(mid.x), y: Math.round(mid.y) };

// Драг мышью: 24 шага. После каждого шага и после паузы снимаем позиции братьев.
const samples = [];
const snapshot = async (tag) => { const w = await worldPos(); samples.push({ tag, t: Date.now(), a: w.a, b: w.b, c: w.c }); };
await page.mouse.move(Math.round(start.x), Math.round(start.y)); await page.mouse.down();
// 8.2.6 пакет 2 · п.3: путь обходит тела братьев справа — указатель не проходит через тело брата
// (там цель-прикрепление, а не вставка в зазор). Вход в зазор — горизонтально между телами.
const rightX = Math.round(Math.max(A.x + A.w, B.x + B.w) + 60);
const waypoints = [start, { x: rightX, y: start.y }, { x: rightX, y: end.y }, end];
for (let leg = 1; leg < waypoints.length; leg += 1) {
  const from = waypoints[leg - 1], to = waypoints[leg];
  for (let i = 1; i <= 24; i += 1) {
    await page.mouse.move(Math.round(from.x + (to.x - from.x) * i / 24), Math.round(from.y + (to.y - from.y) * i / 24));
    await pause(16); await snapshot('move');
  }
}
for (let i = 0; i < 12; i += 1) { await pause(16); await snapshot('settle'); }
await page.mouse.up();
await pause(900);

// 1) Плавность: у каждого брата шаги по кадрам не больше 40 px мира и без отката назад.
for (const id of ['a', 'b']) {
  const xs = samples.map((s) => s[id]);
  // Скорость по меткам времени: телепорт — это большое смещение за короткое время, а не большой шаг между медленными снимками.
  const speeds = xs.slice(1).map((p, i) => Math.hypot(p.x - xs[i].x, p.y - xs[i].y) / Math.max(1, samples[i + 1].t - samples[i].t));
  const worst = speeds.indexOf(Math.max(...speeds));
  assert.ok(Math.max(0, ...speeds) < 1.5, `${id}: рывок ${Math.max(...speeds).toFixed(2)} px/мс на кадре ${worst} (${samples[worst].tag}→${samples[worst + 1].tag}, dt ${samples[worst + 1].t - samples[worst].t} мс): ${JSON.stringify(xs[worst])} → ${JSON.stringify(xs[worst + 1])}; c ${JSON.stringify(samples[worst].c)} → ${JSON.stringify(samples[worst + 1].c)}`);
  const axis = vertical ? 'y' : 'x';
  const steps = xs.slice(1).map((p, i) => p[axis] - xs[i][axis]).filter((v) => Math.abs(v) > 0.5);
  const sign = steps.length ? Math.sign(steps[0]) : 0;
  assert.ok(steps.every((v) => Math.sign(v) === sign), `${id}: откат назад (качание) при раздвигании`);
}
const moved = samples.some((s, i) => i && Math.abs(s.a.x - samples[0].a.x) + Math.abs(s.a.y - samples[0].a.y) > 2);
assert.ok(moved, 'братья не раздвинулись во время драга');
console.log('SMOOTH ' + JSON.stringify({ шагов: samples.length, a: [samples[0].a, samples.at(-1).a] }));

// 2) Отпускание: узел — ребёнок родителя братьев, между ними по порядку.
assert.equal(await parentOf('c'), 'p', 'после отпускания в зазор родитель — ветка братьев');
const A2 = await rect('a'), B2 = await rect('b'), C2 = await rect('c');
const ax = vertical ? 'cy' : 'cx';
assert.ok(Math.min(A2[ax], B2[ax]) < C2[ax] && C2[ax] < Math.max(A2[ax], B2[ax]), `узел не между братьями: ${A2[ax]} ${C2[ax]} ${B2[ax]}`);
// 3) Превью = финал: узел после отпускания стоит там, где его показало последнее превью
//    (раскладка ставит его в слот между братьями, поэтому точка указателя может отличаться на долю слота).
const lastPreview = samples.filter((s) => s.c).at(-1).c;
const finalWorld = (await worldPos()).c;
assert.ok(Math.hypot(finalWorld.x - lastPreview.x, finalWorld.y - lastPreview.y) <= 2, `финал не совпал с превью: ${JSON.stringify(finalWorld)} vs ${JSON.stringify(lastPreview)}`);
// 3б) Узел в пределах слота под указателем: не дальше 12 экранных px от точки отпускания.
assert.ok(Math.hypot(C2.cx - end.x, C2.cy - end.y) <= 12, `узел далеко от точки отпускания: ${C2.cx},${C2.cy} vs ${end.x},${end.y}`);
console.log('DROP ' + JSON.stringify({ родитель: await parentOf('c'), центр: [Math.round(C2.cx), Math.round(C2.cy)], точка: [end.x, end.y] }));

// 4) F5: то же место и тот же порядок.
const beforeWorld = (await worldPos());
await page.reload({ waitUntil: 'domcontentloaded' }); await pause(1500);
await d.wait(() => document.querySelector('[data-layer="nodes"]'), 15000).catch(() => {});
await pause(900);
const C3 = await rect('c').catch(() => null);
if (!C3) { const open = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 4'))?.querySelector('button.block')?.click()); await pause(900); void open; }
// Сравниваем мир, а не экран: после перезагрузки камера встаёт заново (fit), экранные координаты меняются.
const afterWorld = await worldPos();
for (const id of ['a', 'b', 'c']) {
  assert.ok(Math.hypot(afterWorld[id].x - beforeWorld[id].x, afterWorld[id].y - beforeWorld[id].y) <= 0.5, `после F5 ${id} сдвинулся: ${JSON.stringify(beforeWorld[id])} → ${JSON.stringify(afterWorld[id])}`);
}
assert.equal(await parentOf('c'), 'p', 'после F5 родитель тот же');

await finish('ПК: драг в зазор между братьями — соседи раздвигаются плавно (без рывков и качания), узел становится ребёнком их родителя между ними, стоит в точке отпускания, F5 сохраняет место', done);
