// 8.08 · 1.2.2. Два пальца — масштаб 0.25×–3× (8.08: минимум снижен с 0.5×); один палец на пустом — сдвиг; двойной тап по пустому — 1×; двойной тап по узлу — редактор.
import { assert, done, owner, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'tpinch'), d = await device({ phone: true }); await d.login(u); await d.create('Масштаб'); await pause(600);
const z = () => d.zoom();
const z0 = await z();
// 8.08 · п.7: на портретном телефоне колонка инструментов занимает слева ~162 px; жест — в свободной части холста.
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
// Один палец по пустому месту — сдвиг холста, масштаб не меняется.
const n0 = await d.nodeAt('Этап 1');
await d.dragTouch(240, 250, 320, 300, 8, 16); // 8.08 · п.7: старт правее колонки инструментов await d.touch('touchEnd', []); await pause(300);
const n1 = await d.nodeAt('Этап 1');
assert(Math.abs(n1.x - n0.x) + Math.abs(n1.y - n0.y) > 30, `один палец двигает холст: ${n0.x},${n0.y} → ${n1.x},${n1.y}`);
assert(Math.abs((await z()) - zMin) < 0.01, 'сдвиг не меняет масштаб');
// Двойной тап по пустому месту — сброс к 1×.
const empty = await d.page.evaluate(() => { for (let y = 160; y < 800; y += 40) for (let x = 260; x < 380; x += 40) { const e = document.elementFromPoint(x, y); if (e && e.tagName === "svg" && !e.closest("[data-node-id]") && !e.closest("[data-testid=\"top-panel\"]")) return [x, y]; } return null; }); assert(empty, "пустое место есть"); // 8.08: два касания подряд через DOM-события в одном вызове — интервал задаёт сам тест (CDP-задержки стенда > окна 320 мс).
await d.page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); const tap = () => { for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 77, pointerType: 'touch', isPrimary: true, button: 0, buttons: t === 'pointerdown' ? 1 : 0 })); }; tap(); setTimeout(tap, 120); }, empty); await pause(600);
assert(Math.abs((await z()) - 1) < 0.01, `двойной тап по пустому: масштаб ${await z()}`);
// Двойной тап по узлу — редактор.
await d.page.keyboard.press('KeyF'); await pause(900); const at = await d.nodeAt('Этап 1'); await d.page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); const tap = () => { for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 78, pointerType: 'touch', isPrimary: true, button: 0, buttons: t === 'pointerdown' ? 1 : 0 })); }; tap(); setTimeout(tap, 120); }, [at.x, at.y]); await pause(600); await d.tid('node-editor');
await finish('щипок 0.25×–3×, сдвиг одним пальцем, двойной тап по пустому → 1×, по узлу → редактор', done);
