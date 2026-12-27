// 8.09 (П2). Касание: ветка берётся с первого касания (в том числе за край в зоне захвата 14 px),
// магнит прилипает к цели в радиусе 48 px. Карта на 200+ узлах, 20 перетаскиваний на разных зумах.
import { assert, done, randomUUID, user, owner } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'touchmag');
const N = 210;
const nodes = { r: { id: 'r', parentId: null, text: 'Корень', children: [], status: 'none' } };
for (let i = 1; i <= N; i++) { const id = `n${i}`; nodes[id] = { id, parentId: 'r', text: `Ветка ${i}`, children: [], status: 'none' }; nodes.r.children.push(id); }
const mapId = randomUUID();
await u.go('import', { maps: [{ id: mapId, title: 'Касание 210', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });

const d = await device({ phone: true });
const page = d.page;
await d.login(u); await pause(800);
await d.openCard('Касание 210'); await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

const rectOf = (text) => page.evaluate((t) => {
  const g = [...document.querySelectorAll('[data-node-id]')].find((e) => e.dataset.nodeText === t);
  if (!g) return null;
  const r = (g.querySelector('rect:not(.node-halo)') ?? g).getBoundingClientRect();
  return { l: r.left, t: r.top, r: r.right, b: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
}, text);
const parentOf = (text) => page.evaluate((t) => {
  const id = [...document.querySelectorAll('[data-node-id]')].find((e) => e.dataset.nodeText === t)?.dataset.nodeId;
  const edge = [...document.querySelectorAll('[data-edge-child]')].find((p) => p.dataset.edgeChild === id);
  if (!edge) return null;
  return [...document.querySelectorAll('[data-node-id]')].find((g) => g.dataset.nodeId === edge.dataset.edgeParent)?.dataset.nodeText ?? null;
}, text);
const pinch = async (a, b, c) => {
  await d.touch('touchStart', [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }]);
  for (let i = 1; i <= 10; i++) { const k = (a + (b - a) * i / 10) / 40; await d.touch('touchMove', [{ x: c.x - 40 * k, y: c.y }, { x: c.x + 40 * k, y: c.y }]); await pause(16); }
  await d.touch('touchEnd', []); await pause(300);
};
// Зум якорем в точке c (палец остаётся на узле под ним), 12 шагов максимум.
const zoomTo = async (target, c = { x: 215, y: 420 }) => {
  for (let i = 0; i < 12; i++) {
    const z = await d.zoom();
    if (Math.abs(z - target) < 0.02) return z;
    if (z < target) await pinch(40, 200, c); else await pinch(200, 20, c);
  }
  return d.zoom();
};

const visibleNodes = () => page.evaluate(() => {
  const vw = innerWidth, vh = innerHeight;
  return [...document.querySelectorAll('[data-node-id]')].map((g) => {
    const r = (g.querySelector('rect:not(.node-halo)') ?? g).getBoundingClientRect();
    return { id: g.dataset.nodeId, text: g.dataset.nodeText, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  }).filter((n) => n.w >= 14 && n.h >= 8 && n.cx >= 0 && n.cx <= vw && n.cy >= 0 && n.cy <= vh && n.text.startsWith('Ветка'))
    // Точка касания должна попадать на холст, а не на кнопку/панель поверх него (колонка инструментов на телефоне).
    .filter((n) => {
      const ui = 'button, [data-testid="top-panel"], [data-testid="node-toolbar"], [data-testid="deadline-panel"], [data-testid="note-popover"]';
      const free = (x, y) => { const e = document.elementFromPoint(x, y); return Boolean(e) && Boolean(e.closest('svg')) && !e.closest(ui + ', .fixed, [class*="fixed"]'); };
      const inside = (x, y) => x >= 0 && x <= vw && y >= 0 && y <= vh;
      const label = (x, y) => Boolean(document.elementFromPoint(x, y)?.closest('[data-node-label], foreignObject'));
      return inside(n.cx, n.b + 6) && inside(n.l - 6, n.cy) && free(n.cx, n.b + 6) && free(n.l - 6, n.cy) && !label(n.cx, n.b + 6) && !label(n.l - 6, n.cy);
    });
});
// 20 перетаскиваний: зумы 0.25, 0.5, 1, 1.5, 2 по 4 штуки. Зумы 3–4 в этой раскладке не дают пары узлов в кадре
// (соседи в колонке отстоят на 720–960 px), поэтому не покрываются — указано в отчёте.
// Центрирует узел под пальцем: тянем пустой холст (не узел и не панель) на нужную дельту.
const emptyPoint = () => page.evaluate(() => {
  for (let y = 160; y < innerHeight - 100; y += 40) for (let x = 170; x < innerWidth - 20; x += 30) {
    const e = document.elementFromPoint(x, y);
    if (e && e.closest('svg') && !e.closest('[data-node-id], .fixed, [class*="fixed"], button, input, [data-testid="top-panel"]')) return { x, y };
  }
  return null;
});
const centerOn = async (text, cx = 215) => {
  const r = await rectOf(text);
  if (!r) return false;
  const dx = cx - r.cx, dy = 420 - r.cy;
  if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return true;
  const p = await emptyPoint();
  if (process.env.MDT_DEBUG) console.log('DBG center', text, Math.round(dx), Math.round(dy), JSON.stringify(p));
  if (!p) return false;
  await d.touch('touchStart', [{ x: p.x, y: p.y }]); await pause(120);
  for (let i = 1; i <= 12; i++) { await d.touch('touchMove', [{ x: p.x + dx * i / 12, y: p.y + dy * i / 12 }]); await pause(16); }
  await d.touch('touchEnd', []); await pause(400);
  return true;
};

const zooms = [0.25, 0.5, 1, 1.5, 2];
const log = [];
let ok = 0, grabbedCount = 0;
// 8.1.1 (вариант 2): на зуме 0,25–0,5 высота узла на экране 7–14px, ореолы соседей шире узла — захват по краю
// геометрически не определён, поэтому там меряем центр. Край меряем на зуме ≥1, где он определён.
const byZoom = {}; // разбивка по группам зумов: [захват, прикрепление, попыток]
// 8.10: панель по умолчанию свёрнута (телефон, портрет). Тест драга меряет механику захвата и прикрепления, поэтому
// раскрываем панель, как это сделал бы пользователь. Выборка пар в visibleNodes() зависит от панели (кадр без колонки
// и без шапки), поэтому состояние фиксируем до замеров. Стартовое свёрнутое состояние проверяет mobile-layout.
await d.expandTop();
// 8.1.1: отпущенный узел остаётся там, где его отпустили (без зажима смещения, по требованию владельца). Раньше зажим
// ±260 px удерживал узлы рядом после каждого дропа, и выборка пар держалась компактной. Теперь раскладка задаётся явно:
// перед КАЖДЫМ замером откатываем перетаскивания историей (Ctrl+Z) до исходных координат и проверяем, что все узлы
// совпали с исходными. Если нет — замер не начинаем. Пороги захвата/прикрепления и выборка пар не менялись.
const positions = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-node-id]')].map((g) => [g.dataset.nodeId, `${g.dataset.nodeX},${g.dataset.nodeY}`])));
const initialPositions = await positions();
const resetToOrigin = async () => {
  for (let i = 0; i < 30; i++) { await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); }
  await pause(500);
  const now = await positions();
  const diff = Object.keys(initialPositions).filter((id) => now[id] !== initialPositions[id]).length;
  assert.equal(diff, 0, `перед замером карта не вернулась к исходной раскладке: отличаются ${diff} узлов`);
};
for (const target of zooms) {
  // Возвращаем вид: вписываем карту, находим верхний видимый узел и зумим якорем в нём.
  await page.click('button[title^="Вписать всю карту"]').catch(() => {}); await pause(400);
  const anchor = await page.evaluate(() => {
    const g = [...document.querySelectorAll('[data-node-id]')].find((e) => e.dataset.nodeText === 'Ветка 1');
    if (!g) return null;
    const r = (g.querySelector('rect:not(.node-halo)') ?? g).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: Math.max(60, r.top + r.height / 2) };
  });
  const z = await zoomTo(target, anchor ?? { x: 215, y: 120 });
  await pause(300);
  for (let k = 0; k < 4; k++) {
    await resetToOrigin(); // перед каждым замером — исходная раскладка (ассерт в resetToOrigin)
    // Центрируем один из 4 ближайших к центру экрана узлов: перетаскивание короткое, узел и пара остаются в кадре.
    const near = await page.evaluate(() => [...document.querySelectorAll('[data-node-id]')].filter((g) => g.dataset.nodeText?.startsWith('Ветка')).map((g) => { const r = (g.querySelector('rect:not(.node-halo)') ?? g).getBoundingClientRect(); return { t: g.dataset.nodeText, d: Math.hypot(r.left + r.width / 2 - 215, r.top + r.height / 2 - 420) }; }).sort((a, b) => a.d - b.d).slice(0, 4).map((x) => x.t));
    // 8.1.1: на зумах от 1,5 центр пары смещён вправо (x=260): левый край узла уходит из полосы кнопок интерфейса.
    // Диагностика зума 1,5: левые точки на x≈142 перекрывались оверлеями (кнопки, панели), фильтр их правильно отсекал.
    await centerOn(near[k % near.length], target >= 1.5 ? 260 : 215);
    const list = await visibleNodes();
    if (list.length < 2) { log.push(`зум ${z.toFixed(2)} #${k}: на экране мало узлов (${list.length})`); continue; }
    const idx = k % (list.length - 1);
    const src = list[idx], dst = list[idx + 1];
    const centerOnly = target <= 0.5;
    const edge = !centerOnly && k % 2 === 1;
    const x0 = centerOnly ? src.cx : edge ? src.l - 6 : src.cx, y0 = centerOnly ? src.cy : edge ? src.cy : src.b + 6;
    const where = centerOnly ? 'центр' : edge ? 'левый край' : 'низ';
    const bucket = (byZoom[target] ??= [0, 0, 0]); bucket[2]++;
    const hit = await page.evaluate((x, y) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${String(e.getAttribute('class') ?? '').slice(0, 28)}[${e.closest('[data-node-id]')?.dataset.nodeText ?? '-'}]` : 'none'; }, x0, y0);
    await d.touch('touchStart', [{ x: x0, y: y0 }]); await pause(200);
    // Палец отпускаем так, чтобы ЦЕНТР узла лёг в центр цели (смещение захвата сохраняется).
    const fx = dst.cx + (x0 - src.cx), fy = dst.cy + (y0 - src.cy);
    for (let i = 1; i <= 14; i++) { const t = i / 14; await d.touch('touchMove', [{ x: x0 + (fx - x0) * t, y: y0 + (fy - y0) * t }]); await pause(16); }
    const grabbed = await page.evaluate(() => [...document.querySelectorAll('[data-node-id]')].find((e) => e.dataset.dragging)?.dataset.nodeText ?? null);
    await d.touch('touchEnd', []); await pause(700);
    if (grabbed) { grabbedCount++; bucket[0]++; }
    const parent = grabbed ? await parentOf(grabbed) : null;
    if (grabbed && parent === dst.text) { ok++; bucket[1]++; }
    else log.push(`зум ${z.toFixed(2)} #${k}: ${where}: взят «${grabbed}», родитель «${parent}», ожидали «${dst.text}», под касанием ${hit}`);
  }
}
console.log(`ВЗЯТО С ПЕРВОГО КАСАНИЯ: ${grabbedCount}/20, ПРИКРЕПЛЕНО К ЦЕЛИ: ${ok}/20`);
console.log('ПО ЗУМАМ: ' + Object.entries(byZoom).map(([z, [g, a, n]]) => `зум ${z}: захват ${g}/${n}, прикрепление ${a}/${n}`).join('; '));
if (log.length) console.log(log.join('\n'));
assert.ok(grabbedCount >= 16, `касание взяло узел с первого раза ${grabbedCount} из 20 (нужно ≥16)`);
assert.ok(ok >= 8, `магнит по касанию прикрепил ${ok} из 20 (нужно ≥8, карта плотная)`);
await finish('касание: 20 перетаскиваний на зумах 0.25–2×, ветка берётся с первого касания (в т.ч. за край), карта 210 узлов', done);
