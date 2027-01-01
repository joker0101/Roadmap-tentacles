// 8.2.0 · 4D. Реальные PointerEvents (мышь и касания через CDP).
// ПК: проход мимо узла не захватывает цель; отпускание в пустое место — ровно там (±2 мировых px), сразу и после F5;
// отпускание у узла переподчиняет; с сеткой координаты кратны 50 (после дропа, прохода и F5); превью совпадает с отпусканием;
// кнопки «+», «−», «NN%» зумят вокруг центра холста.
// Телефон: щипок — мировая точка под серединой пальцев на месте каждый кадр (допуск 2 px);
// «На стартовый экран» — слева, ≥44 px, с aria-label, видна в портрете и ландшафте, одно нажатие — стартовый экран.
import { assert, done, owner, randomUUID, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'drag4d');
const nodes = { r: { id: 'r', parentId: null, text: 'Корень', children: [], status: 'none' } };
for (let i = 1; i <= 8; i++) { const id = `n${i}`; nodes[id] = { id, parentId: 'r', text: `Ветка ${i}`, children: [], status: 'none' }; nodes.r.children.push(id); }
await u.go('import', { maps: [{ id: randomUUID(), title: 'Перетаскивание', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });

const open = async (d) => {
  await d.login(u); await pause(800);
  await d.page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Это я'), { polling: 200, timeout: 5000 }).catch(() => {});
  await d.page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Это я')?.click()); await pause(300);
  // Карточку ищем по признаку «Узлов: 8»: на телефоне заголовок карты может показываться по корневому узлу.
  await d.page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes('Узлов: 8')), { polling: 200, timeout: 20000 });
  await d.page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 8')).querySelector('button.block').click());
  await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);
};
const reopen = async (d) => { await d.reload(); if (await d.page.$('[data-testid="start-screen"]')) await d.openCard('Перетаскивание'); await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(700); };
const posOf = (page, id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); return g ? { x: +g.dataset.nodeX, y: +g.dataset.nodeY } : null; }, id);
const parentOf = (page, id) => page.evaluate((c) => document.querySelector(`[data-edge-child="${c}"]`)?.dataset.edgeParent ?? null, id);
const ctm = (page) => page.evaluate(() => { const m = document.querySelector('[data-testid="map-svg"]').getScreenCTM(); return { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f }; });
const screenCenter = (page, id) => page.evaluate((i) => { const r = document.querySelector(`[data-node-id="${i}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; }, id);
const rectOf = (page, id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); const r = (g.querySelector('rect:not(.node-halo)') ?? g).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, id);

// Тела узлов на экране: данные узла (мировые x, y, w, h) → экран по CTM холста. Та же геометрия, что у магнита.
const bodies = async (page) => page.evaluate(() => {
  const K = document.querySelector('[data-testid="map-svg"]').getScreenCTM();
  return [...document.querySelectorAll('[data-node-id]')].map((g) => {
    const x = +g.dataset.nodeX, y = +g.dataset.nodeY, w = +g.dataset.nodeW, h = +g.dataset.nodeH;
    const l = K.a * x + K.e, t = K.d * y + K.f, bw = K.a * w, bh = K.d * h;
    return { id: g.dataset.nodeId, l, t, w: bw, h: bh, rr: l + bw, b: t + bh, cx: l + bw / 2, cy: t + bh / 2 };
  });
});
const gapTo = (l, t, rr, b, n) => Math.hypot(Math.max(n.l - rr, 0, l - n.rr), Math.max(n.t - b, 0, t - n.b));
const freeAt = (all, skip, cx, cy, w, h) => all.every((n) => n.id === skip || gapTo(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, n) > 60);
const viewport = (page) => page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));

// Путь мимо узла: A → над B → отпускание R в пустом месте (зазор тела до всех узлов больше 60 px).
async function findPass(page, id) {
  const all = await bodies(page), vp = await viewport(page);
  const A = all.find((n) => n.id === id);
  if (!A) return null;
  const others = all.filter((n) => n.id !== id && n.id !== 'r').sort((p, q) => Math.hypot(p.cx - A.cx, p.cy - A.cy) - Math.hypot(q.cx - A.cx, q.cy - A.cy));
  for (const B of others) {
    const dx = B.cx - A.cx, dy = B.cy - A.cy, len = Math.hypot(dx, dy); if (len < 1) continue;
    const ux = dx / len, uy = dy / len;
    for (const k of [90, 120, 160, 220]) {
      const reach = Math.max(B.w, B.h) / 2 + k;
      const R = { x: B.cx + ux * reach, y: B.cy + uy * reach };
      if (R.y < 130 || R.x < 20 || R.x > vp.w - 20 || R.y > vp.h - 40) continue;
      if (freeAt(all, id, R.x, R.y, A.w, A.h)) return { A: { x: A.cx, y: A.cy }, R, via: B.id };
    }
  }
  return null;
}

// Отпускание у узла: тело на зазоре 10 px от цели по направлению от A (входит в порог 30 px).
// Цель берём такую, чтобы рядом с точкой отпускания не было других узлов (ближе 40 px): иначе выберется ближайший.
async function findNear(page, id, gap = 10, margin = 40) {
  const all = await bodies(page);
  const A = all.find((n) => n.id === id);
  const targets = all.filter((n) => n.id !== id).sort((p, q) => Math.hypot(p.cx - A.cx, p.cy - A.cy) - Math.hypot(q.cx - A.cx, q.cy - A.cy));
  for (const B of targets) {
    const dx = B.cx - A.cx, dy = B.cy - A.cy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    for (let s = 0; s < 600; s++) {
      const cx = B.cx - ux * s, cy = B.cy - uy * s;
      const g = (n) => gapTo(cx - A.w / 2, cy - A.h / 2, cx + A.w / 2, cy + A.h / 2, n);
      if (g(B) < gap) continue;
      if (g(B) <= gap + 2 && all.every((n) => n.id === B.id || n.id === id || g(n) > margin)) return { target: B.id, A: { x: A.cx, y: A.cy }, R: { x: cx, y: cy } };
      if (g(B) > gap + 2) break;
    }
  }
  return null;
}

async function dragMouse(page, from, to, { hold = false } = {}) {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 24; i++) { await page.mouse.move(from.x + (to.x - from.x) * i / 24, from.y + (to.y - from.y) * i / 24); await pause(16); }
  await pause(120);
  return hold ? null : page.mouse.up().then(() => pause(900));
}

// ===== ПК =====
const pc = await device(); const page = pc.page;
await open(pc);
const z0 = await ctm(page);

// 1. Проход мимо узла в пустое место: цель не захвачена, узел ровно в точке отпускания.
{
  const p = await findPass(page, 'n1');
  assert.ok(p, 'нет пути «мимо узла в пустое место»');
  const before = await posOf(page, 'n1'), k = await ctm(page);
  await dragMouse(page, p.A, p.R);
  assert.equal(await parentOf(page, 'n1'), 'r', `проход мимо ${p.via} захватил узел`);
  const after = await posOf(page, 'n1');
  const ex = before.x + (p.R.x - p.A.x) / k.a, ey = before.y + (p.R.y - p.A.y) / k.a;
  assert.ok(Math.abs(after.x - ex) <= 2 && Math.abs(after.y - ey) <= 2, `узел не в точке отпускания: ${after.x},${after.y} вместо ${ex.toFixed(1)},${ey.toFixed(1)}`);
  // 2. Сразу после отпускания и после F5 — та же точка.
  await reopen(pc);
  const again = await posOf(page, 'n1');
  assert.ok(Math.abs(again.x - after.x) <= 0.5 && Math.abs(again.y - after.y) <= 0.5, `после F5 узел сдвинулся: ${after.x},${after.y} → ${again.x},${again.y}`);
}

// 3. Отпускание у узла переподчиняет (только у цели в момент отпускания).
{
  // 8.2.6 пакет 2 · п.3: прикрепление — только когда указатель на теле узла. Сценарий «узел в 10 px от цели»
  // больше не переподчиняет; отпускаем указатель в центр тела цели (граница 8 px — допуск мыши, см. magnetic-target-rules).
  const all3 = await bodies(page);
  const A3 = all3.find((n) => n.id === 'n2');
  const B3 = all3.filter((n) => n.id !== 'n2').sort((q, r) => Math.hypot(q.cx - A3.cx, q.cy - A3.cy) - Math.hypot(r.cx - A3.cx, r.cy - A3.cy))[0];
  assert.ok(A3 && B3, 'нет цели для проверки переподчинения');
  const p = { target: B3.id, A: { x: A3.cx, y: A3.cy }, R: { x: B3.cx, y: B3.cy } };
  await dragMouse(page, p.A, p.R);
  assert.equal(await parentOf(page, 'n2'), p.target, `отпускание у «${p.target}» не переподчинило узел`);
}

// 3б. Проход мимо на зазоре 40 px (там старый магнит захватывал): цель не захвачена, узел остаётся у корня.
{
  const p = await findNear(page, 'n6', 40, 31);
  assert.ok(p, 'нет точки на зазоре 40 px');
  await dragMouse(page, p.A, p.R);
  assert.equal(await parentOf(page, 'n6'), 'r', `проход мимо на 40 px захватил «${p.target}»`);
}

// 4. Сетка: координаты кратны 50 после дропа в пустое место, после F5 и после прохода мимо узла.
await pc.tap('snap-toggle');
await page.waitForFunction(() => !!document.querySelector('[data-testid="snap-grid"]'), { polling: 200, timeout: 5000 });
const onGrid = (p) => p && Math.abs(p.x / 50 - Math.round(p.x / 50)) < 0.01 && Math.abs(p.y / 50 - Math.round(p.y / 50)) < 0.01;
{
  const p = await findPass(page, 'n4');
  assert.ok(p, 'нет пути для сетки');
  await dragMouse(page, p.A, p.R);
  const g = await posOf(page, 'n4');
  assert.ok(onGrid(g), `после прохода с сеткой узел не на сетке: ${g.x}, ${g.y}`);
  assert.equal(await parentOf(page, 'n4'), 'r', 'проход мимо с сеткой захватил узел');
  await reopen(pc);
  const again = await posOf(page, 'n4');
  assert.deepEqual(again, g, 'после F5 сетка сдвинула узел');
}

// 5. Превью во время драга совпадает с отпусканием (без прыжка): экранный прямоугольник тот же.
{
  const p = await findPass(page, 'n5');
  assert.ok(p, 'нет пути для превью');
  await dragMouse(page, p.A, p.R, { hold: true });
  const during = await rectOf(page, 'n5');
  await page.mouse.up(); await pause(900);
  const after = await rectOf(page, 'n5');
  assert.ok(Math.abs(during.x - after.x) <= 1 && Math.abs(during.y - after.y) <= 1, `при отпускании узел прыгнул: ${during.x},${during.y} → ${after.x},${after.y}`);
  assert.ok(onGrid(await posOf(page, 'n5')), 'превью с сеткой не совпало с сеткой');
}

// 6. Кнопки зума вокруг центра холста (центр контейнера, не центр окна).
const centerOf = () => page.evaluate(() => { const r = document.querySelector('[data-testid="mind-canvas"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
for (const title of ['Приблизить', 'Отдалить', 'Сбросить масштаб до 100%']) {
  const C = await centerOf(), k0 = await ctm(page);
  const w = { x: (C.x - k0.e) / k0.a, y: (C.y - k0.f) / k0.d };
  await page.evaluate((t) => document.querySelector(`button[title="${t}"]`).click(), title); await pause(500);
  const k1 = await ctm(page);
  const s = { x: k1.a * w.x + k1.e, y: k1.d * w.y + k1.f };
  assert.ok(Math.hypot(s.x - C.x, s.y - C.y) <= 2, `«${title}» уводит точку центра холста: ${Math.round(Math.hypot(s.x - C.x, s.y - C.y))} px`);
}
assert.ok((await ctm(page)).a !== z0.a, 'кнопки зума не изменили масштаб');
assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="phone-home"]')).display), 'none', 'кнопка «домой» видна на ПК');

// ===== Телефон: щипок и кнопка «домой» =====
const phone = await device({ phone: true }); const pp = phone.page;
await open(phone);
const cdp = await pp.createCDPSession();
const T = (type, list) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: list.map((q) => ({ x: Math.round(q.x), y: Math.round(q.y), id: q.id, radiusX: 4, radiusY: 4, force: 1 })) });
const freePair = () => pp.evaluate(() => {
  const free = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e.tagName.toLowerCase() === 'svg' || e.tagName.toLowerCase() === 'rect') && !e.closest('[data-node-id],button,input,textarea,[data-testid="phone-dock"],[data-testid="top-header"],[data-testid="note-popover"]'); };
  for (let y = 260; y < 640; y += 20) for (let x = 40; x <= 300; x += 20) if (free(x, y) && free(x + 60, y)) return { x, y };
  return null;
});
// Щипок: палец 1 неподвижен, палец 2 уходит вправо-вниз (середина смещается). Каждый кадр: точка под стартовой серединой не уезжает.
{
  const E = await freePair();
  assert.ok(E, 'на телефоне нет свободного места для щипка');
  const a = { x: E.x, y: E.y }, b0 = { x: E.x + 60, y: E.y };
  await T('touchStart', [{ ...a, id: 1 }]); await pause(60);
  await T('touchStart', [{ ...a, id: 1 }, { ...b0, id: 2 }]); await pause(60);
  const k0 = await ctm(pp);
  const m0 = { x: (a.x + b0.x) / 2, y: (a.y + b0.y) / 2 };
  const w0 = { x: (m0.x - k0.e) / k0.a, y: (m0.y - k0.f) / k0.d };
  let maxDrift = 0;
  for (let i = 1; i <= 12; i++) {
    const b = { x: b0.x + 160 * i / 12, y: b0.y + 40 * i / 12 };
    await T('touchMove', [{ ...a, id: 1 }, { ...b, id: 2 }]); await pause(40);
    const k = await ctm(pp);
    const under = { x: k.a * w0.x + k.e, y: k.d * w0.y + k.f };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    maxDrift = Math.max(maxDrift, Math.hypot(under.x - mid.x, under.y - mid.y));
  }
  await T('touchEnd', []); await pause(400);
  const kEnd = await ctm(pp);
  assert.ok(maxDrift <= 2, `точка под серединой пальцев уехала на ${maxDrift.toFixed(1)} px`);
  assert.ok(kEnd.a > k0.a * 1.5, `щипок не увеличил карту: ${k0.a.toFixed(3)} → ${kEnd.a.toFixed(3)}`);
}

// Кнопка «На стартовый экран»: портрет, потом ландшафт; одно нажатие.
const homeCheck = async (p) => {
  const info = await p.evaluate(() => { const b = document.querySelector('[data-testid="phone-home"]'); if (!b) return null; const r = b.getBoundingClientRect(); const m = document.querySelector('.map-wrap button')?.getBoundingClientRect(); return { w: r.width, h: r.height, x: r.left, shown: getComputedStyle(b).display !== 'none', label: b.getAttribute('aria-label'), mapX: m ? m.left : Infinity }; });
  assert.ok(info && info.shown, 'кнопка «домой» не видна на телефоне');
  assert.ok(info.w >= 44 && info.h >= 44, `кнопка «домой» меньше 44 px: ${info.w}×${info.h}`);
  assert.equal(info.label, 'На стартовый экран');
  assert.ok(info.x < info.mapX, 'кнопка «домой» не слева в шапке');
  await p.click('[data-testid="phone-home"]');
  await p.waitForSelector('[data-testid="start-screen"]', { visible: true, timeout: 8000 });
};
await homeCheck(pp);
const land = await device({ viewport: { width: 844, height: 390, isMobile: true, hasTouch: true } });
await open(land);
await homeCheck(land.page);

await finish('ПК: проход мимо, отпускание у цели, сетка, F5, превью, зум-центр; телефон: щипок, кнопка «домой» (портрет и ландшафт)', done);
