// 8.08 (пункт 2). Магнит: узел уходит к цели по своей геометрии, без «улёта» и нецелевой смены родителя.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'magnet'), d = await device();
const page = d.page;
await d.login(u); await d.create('Магнит'); await d.openNode('Этап 1');

const idOf = (text) => page.evaluate((t) => [...document.querySelectorAll('[data-node-id]')].find((g) => g.dataset.nodeText.replace(/\s/g, '') === t.replace(/\s/g, ''))?.dataset.nodeId ?? null, text);
const parentText = (childId) => page.evaluate((c) => {
  const edge = [...document.querySelectorAll('[data-edge-child]')].find((p) => p.dataset.edgeChild === c);
  if (!edge) return null;
  return [...document.querySelectorAll('[data-node-id]')].find((g) => g.dataset.nodeId === edge.dataset.edgeParent)?.dataset.nodeText ?? null;
}, childId);
const placeOf = (id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); return g ? { x: +g.dataset.nodeX, y: +g.dataset.nodeY, w: +g.dataset.nodeW, h: +g.dataset.nodeH } : null; }, id);

// Перетаскивание мышью: захват за центр узла, отпускание на центре цели.
async function dragOnto(fromText, toText) {
  const from = await d.nodeAt(fromText), to = await d.nodeAt(toText);
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 24; i++) { await page.mouse.move(from.x + (to.x - from.x) * i / 24, from.y + (to.y - from.y) * i / 24); await pause(16); }
  await pause(120); await page.mouse.up(); await pause(900);
}

const childId = await idOf('Этап 1'), targetId = await idOf('Этап 2');
assert.ok(childId && targetId, 'в шаблоне нет узлов «Этап 1» и «Этап 2»');
const before = await placeOf(targetId);

// 1. Обычная перетаскивание на цель: родитель меняется ровно на цель.
await dragOnto('Этап 1', 'Этап 2');
assert.equal(await parentText(childId), 'Этап 2', 'узел не перешёл к цели магнита');
const moved = await placeOf(childId), target = await placeOf(targetId);
assert.ok(moved && target, 'узел пропал с карты после дропа');
const gap = Math.hypot(moved.x - target.x, moved.y - target.y);
assert.ok(gap < 700, `узел «улетел»: ${Math.round(gap)} px от цели`);
assert.ok(before && target, 'цель пропала');
assert.equal(await parentText(childId), 'Этап 2');

// 2. Масштаб: отдаляем колесом, и магнит по-прежнему выбирает узел, на который отпустили.
const rootId = await page.evaluate(() => [...document.querySelectorAll('[data-node-id]')].find((g) => g.dataset.nodeText.replace(/\s/g, '') === 'Магнит')?.dataset.nodeId ?? null);
assert.ok(rootId, 'корневой узел «Магнит» не найден');
await page.keyboard.down('Control'); await page.mouse.move(700, 400); await page.mouse.wheel({ deltaY: 400 }); await page.keyboard.up('Control'); await pause(500);
const zoom = await d.zoom();
assert.ok(zoom !== null && zoom < 1, `колесо не отдалило карту: ${zoom}`);
await dragOnto('Этап 1', 'Магнит');
assert.equal(await parentText(childId), 'Магнит', 'при отдалении магнит выбрал не ту цель');
await finish('магнит ведёт узел к цели по его геометрии; дроп ведёт себя предсказуемо при отдалении', done);
