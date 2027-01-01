// 8.2.0 · этап 1. Мышь и касание (CDP) на одинаковой геометрии: сетка вкл/выкл, зум 0.36×/1×/2×, захват за центр и край.
// Одинаковый итог: родитель, координаты (сетка — кратно 50), позиция после F5; в пустое место узел ровно в точке отпускания (±2 мировых px);
// камера при дропе не двигается. Соседи — только в NOTE (пересчёт авто-раскладки, известное поведение). Касание не сравнивается с мышью, если точка отпускания в зоне магнита касания (48 px):
// это правило 8.09 П2 (пороги проверяет magnetic-threshold), здесь такие точки не выбираются.
import { assert, done, owner, randomUUID, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'dragpc');
const nodes = { r: { id: 'r', parentId: null, text: 'Корень', children: [], status: 'none' } };
for (let i = 1; i <= 8; i++) { const id = `n${i}`; nodes[id] = { id, parentId: 'r', text: `Ветка ${i}`, children: [], status: 'none' }; nodes.r.children.push(id); }
await u.go('import', { maps: [{ id: randomUUID(), title: 'Драг ПК', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });

const d = await device({ viewport: { width: 1400, height: 900 } }); const page = d.page;
// Анкета открывается один раз на устройство через 30 с и перекрывает верхнюю панель и холст (драг уходил в модальное окно).
// Отмечаем её показанной до входа и перезагружаем, чтобы таймер не стартовал без отметки.
await page.evaluate(() => { try { localStorage.setItem('tentacles-survey-v1', '1'); } catch { /* нет хранилища */ } }); await page.reload(); await pause(500);
await d.login(u); await pause(800);
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Это я'), { polling: 200, timeout: 5000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Это я')?.click()); await pause(300);
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes('Узлов: 8')), { polling: 200, timeout: 20000 });
await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 8')).querySelector('button.block').click());
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

const ctm = () => page.evaluate(() => { const m = document.querySelector('[data-testid="map-svg"]').getScreenCTM(); return { a: m.a, e: m.e, f: m.f }; });
const allPos = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-node-id]')].map((g) => [g.dataset.nodeId, [+g.dataset.nodeX, +g.dataset.nodeY]])));
const parentOf = (id) => page.evaluate((c) => document.querySelector(`[data-edge-child="${c}"]`)?.dataset.edgeParent ?? null, id);
const bodies = () => page.evaluate(() => { const K = document.querySelector('[data-testid="map-svg"]').getScreenCTM(); return [...document.querySelectorAll('[data-node-id]')].map((g) => { const l = K.a * +g.dataset.nodeX + K.e, t = K.d * +g.dataset.nodeY + K.f, w = K.a * +g.dataset.nodeW, h = K.d * +g.dataset.nodeH; return { id: g.dataset.nodeId, l, t, rr: l + w, b: t + h, w, h, cx: l + w / 2, cy: t + h / 2 }; }); });
const gap = (l, t, rr, b, n) => Math.hypot(Math.max(n.l - rr, 0, l - n.rr), Math.max(n.t - b, 0, t - n.b));
const freeLanding = async (id) => {
  const all = await bodies(), vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const A = all.find((n) => n.id === id);
  for (const ang of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 2.0, -2.0, 2.6, -2.6, 3.14]) for (const len of [260, 300, 340, 380, 420]) {
    const L = { x: A.cx + Math.cos(ang) * len, y: A.cy + Math.sin(ang) * len };
    if (L.y < 140 || L.x < 30 || L.x > vp.w - 30 || L.y > vp.h - 60) continue;
    if (all.every((n) => n.id === id || gap(L.x - A.w / 2, L.y - A.h / 2, L.x + A.w / 2, L.y + A.h / 2, n) > 60)) return { S: { x: A.cx, y: A.cy }, L };
  }
  return null;
};
const scrCenter = (id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); const r = g.querySelector('rect:not(.node-halo)').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; }, id);
const cdp = await page.createCDPSession();
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), id: i + 1, radiusX: 4, radiusY: 4, force: 1 })) });
const undo = async () => { await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await pause(700); };
const snap50 = (v) => Math.round(v / 50) * 50;

async function drag(mode, S0, L0) {
  // Округляем точки до целых для обоих вводов: касание (CDP) принимает только целые, иначе мышь и касание различались бы на вход, а не на обработку.
  const S = { x: Math.round(S0.x), y: Math.round(S0.y) }, L = { x: Math.round(L0.x), y: Math.round(L0.y) };
  if (mode === 'mouse') {
    await page.mouse.move(S.x, S.y); await page.mouse.down();
    for (let i = 1; i <= 20; i++) { await page.mouse.move(S.x + (L.x - S.x) * i / 20, S.y + (L.y - S.y) * i / 20); await pause(16); }
    await pause(100); await page.mouse.up();
  } else {
    await touch('touchStart', [S]);
    for (let i = 1; i <= 20; i++) { await touch('touchMove', [{ x: S.x + (L.x - S.x) * i / 20, y: S.y + (L.y - S.y) * i / 20 }]); await pause(16); }
    await pause(100); await touch('touchEnd', []);
  }
  await pause(900);
}

const configs = [
  { grid: false, zoom: 'fit', grab: 'center' },
  { grid: false, zoom: 'out', grab: 'center' },
  { grid: false, zoom: 'in', grab: 'center' },
  { grid: false, zoom: 'fit', grab: 'edge' },
  { grid: true, zoom: 'fit', grab: 'center' },
  { grid: true, zoom: 'in', grab: 'center' },
  { grid: true, zoom: 'out', grab: 'center' },
  { grid: false, zoom: 'deep', grab: 'center' },
];
// Переключатель сетки: клик по видимому элементу и подтверждение aria-pressed (а не «клик прошёл»).
async function setGrid(on) {
  await d.tap('snap-toggle');
  await page.waitForFunction((v) => document.querySelector('[data-testid="snap-toggle"]')?.getAttribute('aria-pressed') === v, { timeout: 5000, polling: 100 }, String(on));
  await pause(200);
}
const rows = [];
let gridOn = false;
for (const cfg of configs) {
  // Состояние: сетка по конфигурации, масштаб — от «вписать» (F) и шагами кнопок.
  if (cfg.grid !== gridOn) { await setGrid(cfg.grid); gridOn = cfg.grid; }
  await page.keyboard.press('KeyF'); await pause(900);
  if (cfg.zoom === 'out') for (let i = 0; i < 6; i++) { await page.evaluate(() => document.querySelector('button[title="Отдалить"]').click()); await pause(100); }
  if (cfg.zoom === 'deep') for (let i = 0; i < 6; i++) { await page.evaluate(() => document.querySelector('button[title="Приблизить"]').click()); await pause(100); }
  if (cfg.zoom === 'in') for (let i = 0; i < 4; i++) { await page.evaluate(() => document.querySelector('button[title="Приблизить"]').click()); await pause(100); }
  await pause(400);
  const id = 'n4';
  const res = {};
  for (const mode of ['mouse', 'touch']) {
    const k = await ctm();
    const before = await allPos();
    let S = await scrCenter(id);
    if (cfg.grab === 'edge') S = { x: S.x + S.w / 2 - 8, y: S.y };
    assert.ok(S.x > 20 && S.y > 120 && S.x < 1380 && S.y < 880, `${mode}, ${cfg.zoom}: узел вне вьюпорта (${S.x.toFixed(0)},${S.y.toFixed(0)}), драг невозможен`);
    const land = await freeLanding(id);
    assert.ok(land, `нет свободного места для отпускания (${cfg.zoom}, сетка ${cfg.grid})`);
    const L = land.L; const Sg = { x: S.x, y: S.y };
    await drag(mode, Sg, { x: L.x + (Sg.x - land.S.x), y: L.y + (Sg.y - land.S.y) });
    const after = await allPos(), k2 = await ctm();
    const p = after[id];
    const dxW = (L.x - land.S.x) / k.a, dyW = (L.y - land.S.y) / k.a;
    const expected = [before[id][0] + dxW, before[id][1] + dyW];
    const moved = Object.keys(before).filter((n) => n !== id && (before[n][0] !== after[n][0] || before[n][1] !== after[n][1]));
    res[mode] = { p, par: await parentOf(id), moved, cam: Math.abs(k2.a - k.a) < 1e-6 && Math.abs(k2.e - k.e) < 0.5 && Math.abs(k2.f - k.f) < 0.5, expected };
    if (!cfg.grid) {
      assert.ok(Math.hypot(p[0] - expected[0], p[1] - expected[1]) <= 2, `${mode}, ${cfg.zoom}/${cfg.grab}: узел не в точке отпускания: ${p} вместо ${expected.map((v) => v.toFixed(1))}`);
    } else {
      assert.ok(p[0] % 50 === 0 && p[1] % 50 === 0 || (Math.abs(p[0] / 50 - Math.round(p[0] / 50)) < 0.01 && Math.abs(p[1] / 50 - Math.round(p[1] / 50)) < 0.01), `${mode}, сетка: узел не кратен 50: ${p}`);
    }
    assert.equal(res[mode].par, 'r', `${mode}, ${cfg.zoom}/${cfg.grab}: свободный дроп сменил родителя`);
    // Соседи: авто-раскладка пересчитывает колонку (старое поведение placeDraggedNode). Не требование 4D — фиксируем в отчёте.
    if (moved.length) console.log(`NOTE ${mode} ${cfg.zoom} сетка=${cfg.grid}: соседи пересчитаны авто-раскладкой: ${moved.join(',')}`);
    assert.ok(res[mode].cam, `${mode}: камера сдвинулась при дропе`);
    if (mode === 'mouse') await undo(); else await undo();
    const back = await allPos();
    assert.ok(Math.abs(back[id][0] - before[id][0]) < 0.01 && Math.abs(back[id][1] - before[id][1]) < 0.01, `отмена не вернула узел (${mode}, ${cfg.zoom})`);
  }
  // Мышь против касания: одинаковый итог.
  assert.ok(Math.hypot(res.mouse.p[0] - res.touch.p[0], res.mouse.p[1] - res.touch.p[1]) <= 0.5, `${cfg.zoom}/${cfg.grab}/сетка ${cfg.grid}: мышь и касание дали разную позицию: ${res.mouse.p} и ${res.touch.p}`);
  assert.equal(res.touch.par, res.mouse.par, 'мышь и касание дали разного родителя');
  rows.push({ сетка: cfg.grid, зум: cfg.zoom, захват: cfg.grab, мышь: res.mouse.p.map((v) => +v.toFixed(2)), касание: res.touch.p.map((v) => +v.toFixed(2)) });
  console.log('ROW ' + JSON.stringify(rows[rows.length - 1]));
}

// 8.2.0 · этап 1 (правка владельца): отпускание на «пустом» месте рядом с корнем (5 px от его края, внутри зазора коллизий).
// Раньше узел съезжал от коллизии с корнем. Теперь — ровно в точке отпускания, сразу и после F5, мышь и касание одинаково.
if (gridOn) { await setGrid(false); gridOn = false; }
await page.keyboard.press('KeyF'); await pause(900);
const nearLanding = async (id) => {
  const all = await bodies(), vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const A = all.find((n) => n.id === id);
  // Соседей не берём: точка у соседа попадает в магнит (30 px) и переподчиняет по ТЗ. Корень — цель того же родителя.
  for (const nb of all.filter((n) => n.id === 'r')) {
    if (nb.id === id) continue;
    for (const [ax, side] of [['x', 1], ['x', -1], ['y', 1], ['y', -1]]) {
      const L = ax === 'x' ? { x: nb.cx + side * (nb.w / 2 + A.w / 2 + 5), y: nb.cy } : { x: nb.cx, y: nb.cy + side * (nb.h / 2 + A.h / 2 + 5) };
      if (L.y < 140 || L.x < 30 || L.x > vp.w - 30 || L.y > vp.h - 60) continue;
      const others = all.filter((n) => n.id !== id);
      const hit = others.some((n) => gap(L.x - A.w / 2, L.y - A.h / 2, L.x + A.w / 2, L.y + A.h / 2, n) < 0.5);
      if (hit) continue;
      return { S: { x: A.cx, y: A.cy }, L };
    }
  }
  return null;
};
for (const mode of ['mouse', 'touch']) {
  const land = await nearLanding('n6');
  assert.ok(land, 'нет точки у корня для проверки зазора');
  const k = await ctm(); const b = await allPos();
  await drag(mode, land.S, land.L);
  const got = (await allPos())['n6'];
  const dxW = (land.L.x - land.S.x) / k.a, dyW = (land.L.y - land.S.y) / k.a;
  const exp = [b['n6'][0] + dxW, b['n6'][1] + dyW];
  assert.ok(Math.hypot(got[0] - exp[0], got[1] - exp[1]) <= 2, `${mode}, зазор у корня: узел не в точке отпускания: ${got} вместо ${exp.map((v) => v.toFixed(1))}`);
  assert.equal(await parentOf('n6'), 'r', `${mode}, зазор у корня: сменился родитель`);
  console.log('NEAR ' + JSON.stringify({ mode, got: got.map((v) => +v.toFixed(1)), exp: exp.map((v) => +v.toFixed(1)) }));
  await undo();
}
await d.reload(); if (await page.$('[data-testid="start-screen"]')) { await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 8'))?.querySelector('button.block')?.click()); }
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

// После F5 — та же позиция (последний дроп остался в документе после отмены? нет: проверяем текущее состояние после отмены и свежий дроп).
const L2 = await freeLanding('n5');
assert.ok(L2, 'нет места для проверки F5');
const b5 = await allPos();
await drag('mouse', L2.S, L2.L);
const a5 = (await allPos())['n5'];
await d.reload(); if (await page.$('[data-testid="start-screen"]')) { await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 8'))?.querySelector('button.block')?.click()); }
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);
const f5 = (await allPos())['n5'];
assert.ok(Math.hypot(f5[0] - a5[0], f5[1] - a5[1]) <= 0.5, `после F5 узел сдвинулся: ${a5} → ${f5}`);
console.log('F5 ' + JSON.stringify({ до: a5, после: f5, был: b5['n5'] }));
await finish('ПК: мышь и касание дают одинаковый итог (сетка, зум 0.36×/1×/2×, захват за центр и край), камера не двигается, F5 сохраняет позицию (соседи — в NOTE)', done);
