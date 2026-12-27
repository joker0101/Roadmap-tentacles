// 8.2.0 · 4C-1. Реальные PointerEvents (CDP-касания): щипок стартует отовсюду (пустое место, узел, подпись, карточка задачи);
// второй палец отменяет драг и панораму без прыжка; поднятый палец оставляет второму живую панораму; одиночное касание зум не меняет;
// сброс к 1× только двойным тапом одним пальцем; начало щипка двойным тапом не считается.
import { assert, done, owner, randomUUID, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'tpinch');
const nodes = { r: { id: 'r', parentId: null, text: 'Корень', children: [], status: 'none' } };
for (let i = 1; i <= 12; i++) { const id = `n${i}`; nodes[id] = { id, parentId: 'r', text: `Ветка ${i}`, children: [], status: 'none' }; nodes.r.children.push(id); }
await u.go('import', { maps: [{ id: randomUUID(), title: 'Щипок', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });
const d = await device({ phone: true }); const page = d.page;
await d.login(u); await pause(800); await d.openCard('Щипок'); await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);
await page.evaluate(() => {
  window.__log = { ptr: [], sel: 0, drag: 0 };
  for (const t of ['pointerdown', 'pointerup', 'pointercancel']) window.addEventListener(t, (e) => { if (e.pointerType === 'touch') window.__log.ptr.push(`${t[7]}${e.pointerId}`); }, true);
  window.addEventListener('tentacles:selection', (e) => { if (e.detail?.nodeId) window.__log.sel++; });
  window.addEventListener('tentacles:drag', (e) => { if (e.detail) window.__log.drag++; });
});
const cdp = await page.createCDPSession();
const T = (type, list) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: list.map((q) => ({ x: Math.round(q.x), y: Math.round(q.y), id: q.id, radiusX: 4, radiusY: 4, force: 1 })) });
const zoom = () => d.zoom();
const nodeXY = (id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); const r = (g.querySelector('rect:not(.node-halo)') ?? g).getBoundingClientRect(); const lab = document.querySelector(`[data-node-label="${i}"]`)?.getBoundingClientRect(); const inLab = (x, y) => lab && x >= lab.left && x <= lab.right && y >= lab.top && y <= lab.bottom; for (const y of [r.top + r.height / 2, r.top + r.height * 0.7, r.top + r.height * 0.3]) for (const x of [r.left + r.width / 2, r.left + r.width * 0.8, r.left + r.width * 0.2]) { const e = document.elementFromPoint(x, y); if (e && e.closest(`[data-node-id="${i}"]`) && !inLab(x, y)) return { x, y }; } return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, id);
const labelXY = (id) => page.evaluate((i) => { const el = document.querySelector(`[data-node-label="${i}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, id);
const cardXY = () => page.evaluate(() => { const el = document.querySelector('[data-testid="note-popover"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 60 }; });
const emptyXY = () => page.evaluate(() => { const free = (x, y) => { const e = document.elementFromPoint(x, y); return Boolean(e) && e.tagName.toLowerCase() === 'svg' && !e.closest('[data-node-id],button,input,textarea,[data-testid="note-popover"]'); }; for (let y = 240; y < innerHeight - 160; y += 30) for (let x = 200; x < innerWidth - 60; x += 30) if (free(x, y) && free(x + 60, y) && free(x + 10, y + 10)) return { x, y }; return null; });
const reset = async () => { await page.keyboard.press('KeyF'); await pause(900); await page.evaluate(() => { window.__log.sel = 0; window.__log.drag = 0; window.__log.ptr = []; }); };
const snap = async () => ({ z: await zoom(), n1: await nodeXY('n1'), sel: await page.evaluate(() => window.__log.sel), drag: await page.evaluate(() => window.__log.drag) });
const rows = [];
// Щипок: первый палец неподвижен (a), второй раздвигается (b). Последовательность: down–down–move…–up–up.
const pinchFrom = async (a, b, kmax = 2) => {
  await T('touchStart', [{ ...a, id: 1 }]); await pause(60);
  await T('touchStart', [{ ...a, id: 1 }, { ...b, id: 2 }]); await pause(60);
  const dx = b.x - a.x, dy = b.y - a.y;
  for (let i = 1; i <= 10; i++) { const k = 1 + (kmax - 1) * i / 10; await T('touchMove', [{ x: a.x, y: a.y, id: 1 }, { x: a.x + dx * k, y: a.y + dy * k, id: 2 }]); await pause(16); }
  await T('touchEnd', []); await pause(400);
};
const scenario = async (name, fn) => {
  await reset(); const b = await snap();
  await fn(await emptyXY(), await nodeXY('n1'), await labelXY('n1'), await cardXY());
  await pause(450); const a = await snap();
  rows.push({ name, zoomBefore: b.z, zoomAfter: a.z, nodeShiftPx: Math.round(Math.hypot(a.n1.x - b.n1.x, a.n1.y - b.n1.y)), selEvents: a.sel - b.sel, dragBroadcasts: a.drag - b.drag });
  return rows[rows.length - 1];
};
const E0 = await emptyXY(); assert(E0, 'есть свободное место на холсте');
const z0 = await zoom();
// 1. Щипок отовсюду.
const rPinchEmpty = await scenario('щипок: пустое место', (E) => pinchFrom({ x: E.x, y: E.y }, { x: E.x + 60, y: E.y }));
assert(rPinchEmpty.zoomAfter > rPinchEmpty.zoomBefore * 1.5, `щипок на пустом месте: ${rPinchEmpty.zoomBefore} → ${rPinchEmpty.zoomAfter}`);
const rPinchNode = await scenario('щипок: узел', (E, N1) => pinchFrom(N1, { x: E.x, y: E.y }));
assert(rPinchNode.zoomAfter > rPinchNode.zoomBefore * 1.5, `щипок, палец на узле: ${rPinchNode.zoomBefore} → ${rPinchNode.zoomAfter}`);
assert(rPinchNode.dragBroadcasts === 0, `второй палец не бросает узел друзьям: ${rPinchNode.dragBroadcasts}`);
const rPinchLabel = await scenario('щипок: подпись узла', async (E, N1, l) => { if (!l) throw new Error('подпись не найдена'); await pinchFrom(l, { x: E.x, y: E.y }); });
assert(rPinchLabel.zoomAfter > rPinchLabel.zoomBefore * 1.5, `щипок, палец на подписи: ${rPinchLabel.zoomBefore} → ${rPinchLabel.zoomAfter}`);
await reset(); { const N = await nodeXY('n1'); await T('touchStart', [{ ...N, id: 1 }]); await pause(60); await T('touchEnd', []); await pause(300); }
await page.evaluate(() => { const b = document.querySelector('button[title="Открыть заметку"], button[title="Добавить заметку"]'); if (b) b.click(); }); await pause(500);
const rPinchCard = await scenario('щипок: карточка задачи', async () => { const C = await cardXY(); assert(C, 'карточка задачи открыта'); const pts = await page.evaluate(() => { const c = document.querySelector('[data-testid="note-popover"]'); const r = c.getBoundingClientRect(); const out = []; for (let y = r.top + 10; y < Math.min(r.bottom - 10, innerHeight - 10); y += 12) for (let x = r.left + 10; x < r.right - 10; x += 12) { const e = document.elementFromPoint(x, y); if (e && c.contains(e) && !e.closest('button,input,textarea,select,a')) out.push({ x, y }); } return out; }); assert(pts.length > 4, 'есть свободные точки на карточке'); await pinchFrom(pts[Math.floor(pts.length * 0.2)], pts[Math.floor(pts.length * 0.6)], 1.6); });
await page.evaluate(() => document.querySelector('[data-testid="note-popover"]')?.querySelector('button[aria-label*="акры"], button[title*="акры"]')?.click()); await page.keyboard.press('Escape'); await pause(300);
await reset();
// 2. Одиночное касание зум не меняет.
const rTapEmpty = await scenario('одиночный тап: пустое место', async (E) => { await T('touchStart', [{ ...E, id: 1 }]); await pause(40); await T('touchEnd', []); await pause(300); });
assert(Math.abs(rTapEmpty.zoomAfter - rTapEmpty.zoomBefore) < 0.01, `одиночный тап по пустому не меняет зум: ${rTapEmpty.zoomAfter}`);
const rTapNode = await scenario('одиночный тап: узел', async (E, N1) => { await T('touchStart', [{ ...N1, id: 1 }]); await pause(40); await T('touchEnd', []); await pause(300); });
assert(Math.abs(rTapNode.zoomAfter - rTapNode.zoomBefore) < 0.01, `одиночный тап по узлу не меняет зум: ${rTapNode.zoomAfter}`);
// Щипок сразу после одиночного тапа рядом — не сброс к 1×.
const rAfterTap = await scenario('щипок сразу после одиночного тапа рядом', async (E) => { await T('touchStart', [{ ...E, id: 1 }]); await pause(40); await T('touchEnd', []); await pause(120); await pinchFrom({ x: E.x + 5, y: E.y + 3 }, { x: E.x + 95, y: E.y + 3 }); });
assert(rAfterTap.zoomAfter > rAfterTap.zoomBefore * 1.5, `щипок после одиночного тапа не сбрасывает: ${rAfterTap.zoomAfter}`);
// 3. Сброс к 1× — только двойной тап одним пальцем.
await reset(); const E3 = await emptyXY();
const zBeforeDbl = await zoom();
await T('touchStart', [{ ...E3, id: 1 }]); await pause(40); await T('touchEnd', []); await pause(120);
await T('touchStart', [{ ...E3, id: 1 }]); await pause(40); await T('touchEnd', []); await pause(400);
const zDbl = await zoom();
assert(Math.abs(zDbl - 1) < 0.01, `двойной тап по пустому → 1×: ${zBeforeDbl} → ${zDbl}`);
rows.push({ name: 'двойной тап по пустому → 1×', zoomBefore: zBeforeDbl, zoomAfter: zDbl });
// Начало щипка двойным тапом не считается: после двойного тапа щипок масштабирует, а не сбрасывает.
await reset(); const E4 = await emptyXY(); const zPre = await zoom();
await T('touchStart', [{ ...E4, id: 1 }]); await pause(40); await T('touchEnd', []); await pause(120);
await pinchFrom({ x: E4.x + 5, y: E4.y }, { x: E4.x + 80, y: E4.y }); await pause(200);
const zPinchAfterTap = await zoom();
assert(zPinchAfterTap > zPre * 1.2, `щипок после одиночного тапа не считается двойным: ${zPre} → ${zPinchAfterTap}`);
// 4. Поднятие одного пальца из щипка: второй ведёт панораму без скачка.
await reset(); const E2 = await emptyXY();
await pinchFrom({ x: E2.x, y: E2.y }, { x: E2.x + 60, y: E2.y }); await pause(200);
await page.evaluate(() => { window.__log.ptr = []; });
const before = await snap();
await T('touchStart', [{ x: E2.x, y: E2.y, id: 1 }]); await pause(60);
await T('touchStart', [{ x: E2.x, y: E2.y, id: 1 }, { x: E2.x + 60, y: E2.y, id: 2 }]); await pause(60);
await T('touchMove', [{ x: E2.x, y: E2.y, id: 1 }, { x: E2.x + 80, y: E2.y, id: 2 }]); await pause(40);
const pr = await snap();
await T('touchEnd', [{ x: E2.x, y: E2.y, id: 1 }]); await pause(120);
const afterLift = await snap();
for (let i = 1; i <= 8; i++) { await T('touchMove', [{ x: E2.x + 80 + 10 * i, y: E2.y, id: 2 }]); await pause(16); }
await T('touchEnd', []); await pause(400);
const afterPan = await snap();
const jump = Math.round(Math.hypot(afterLift.n1.x - pr.n1.x, afterLift.n1.y - pr.n1.y)), panAfter = Math.round(afterPan.n1.x - afterLift.n1.x);
rows.push({ name: 'поднятие пальца из щипка', zoomAtLift: afterLift.z, jumpAtLiftPx: jump, panAfterLiftPx: panAfter, zoomEnd: afterPan.z });
assert(Math.abs(afterLift.z - pr.z) < 0.01, `поднятие не меняет зум: ${pr.z} → ${afterLift.z}`);
assert(jump <= 2, `поднятие без скачка: ${jump}px`);
assert(panAfter >= 40, `второй палец ведёт панораму: ${panAfter}px`);
assert(afterPan.z >= afterLift.z - 0.01, 'панорама не сбрасывает зум');
console.log('=== ТАБЛИЦА');
for (const r of rows) console.log(JSON.stringify(r));
// Пределы масштаба: 0.25×–3× (как раньше).

// Пределы масштаба 0.25×–3× (как в прежнем тесте, теми же касаниями d.touch).
const z = zoom;
await reset();
const c = { x: 215, y: 420 };
// Щипок внутрь (раздвинуть пальцы) — увеличение.
const pinch = async (a, b) => {
  await d.touch('touchStart', [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }]);
  for (let i = 1; i <= 10; i++) { const k = (a + (b - a) * i / 10) / 40; await d.touch('touchMove', [{ x: c.x - 40 * k, y: c.y }, { x: c.x + 40 * k, y: c.y }]); await pause(16); }
  await d.touch('touchEnd', []); await pause(300);
};
await pinch(40, 160); const z1 = await z(); assert(z1 > z0 * 1.5, `щипок раздвинул: ${z0} → ${z1}`);
for (let i = 0; i < 4; i++) await pinch(40, 200); const zMax = await z(); assert(zMax <= 3.01 && zMax >= 2.9, `максимум 3×: ${zMax}`);
for (let i = 0; i < 6; i++) await pinch(160, 20); const zMin = await z(); assert(zMin >= 0.24 && zMin <= 0.26, `минимум 0.25×: ${zMin}`);
// Двойной тап по узлу — редактор.
await d.page.keyboard.press('KeyF'); await pause(900); const at = await d.nodeAt('Ветка 1'); await d.page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); const tap = () => { for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 78, pointerType: 'touch', isPrimary: true, button: 0, buttons: t === 'pointerdown' ? 1 : 0 })); }; tap(); setTimeout(tap, 120); }, [at.x, at.y]); await pause(600); await d.tid('node-editor');
await finish('щипок 0.25×–3×, сдвиг одним пальцем, двойной тап по пустому → 1×, по узлу → редактор', done);
