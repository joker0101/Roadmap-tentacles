// 8.2.6 пакет 2 · п.3: правила цели-прикрепления (детерминированно, без браузера).
//  • цель — только когда указатель на теле узла: мышь ≤8 px, касание ≤20 px (экранные px, zoom учитывается);
//  • проход в 15–30 px мимо узла цель не меняет;
//  • вставка в зазор — только в коридоре между братьями;
//  • удержание предыдущей цели — только внутри того же поля, без отдельного радиуса;
//  • отпускание и превью — одна функция цели.
import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
register();
const { findMagnetTarget, findReleaseTarget, magnetModes, TARGET_REACH_PX } = await import('../src/legacy/utils/dragLayout.ts');

const box = (id, x, y, w = 100, h = 40) => ({ id, x, y, width: w, height: h, depth: 1, parentId: 'r' });
// Корень r с братьями T и S (зазор 60 px по вертикали) и перетаскиваемым X далеко справа.
const nodes = {
  T: box('T', 0, 0), S: box('S', 0, 100), X: box('X', 900, 900),
};
const layout = { list: Object.values(nodes), nodes };
const map = {
  rootId: 'r',
  nodes: {
    r: { id: 'r', parentId: null, text: 'R', children: ['T', 'S', 'X'], side: undefined },
    T: { id: 'T', parentId: 'r', text: 'T', children: [], side: 'right' },
    S: { id: 'S', parentId: 'r', text: 'S', children: [], side: 'right' },
    X: { id: 'X', parentId: 'r', text: 'X', children: [], side: 'right' },
  },
};
const target = (pt, touch = false, prev = null, zoom = 1) => findMagnetTarget(map, layout, 'X', pt, zoom, prev, touch);

assert.equal(TARGET_REACH_PX.mouse, 8);
assert.equal(TARGET_REACH_PX.touch, 20);

// Тело узла: внутри — цель; мышь 6 px — цель; мышь 12 px мимо — нет.
assert.equal(target({ x: 50, y: 20 }), 'T', 'внутри тела — цель');
assert.equal(target({ x: 106, y: 20 }), null, 'мышь 6 px от границы — отпускание цели не даёт (ramp)');
assert.ok(magnetModes(map, layout, 'X', { x: 106, y: 20 }, 1, null, false).wAtt > 0 && magnetModes(map, layout, 'X', { x: 106, y: 20 }, 1, null, false).wAtt < 1, 'мышь 6 px — вес прикрепления в превью между 0 и 1');
assert.equal(target({ x: 112, y: 20 }), null, 'мышь 12 px от границы — не цель');
assert.equal(magnetModes(map, layout, 'X', { x: 112, y: 20 }, 1, null, false).wAtt, 0, 'мышь 12 px — вес 0');

// Проход мимо узла в 15–30 px: цель не меняется (ни захвата, ни «близости»).
for (const dist of [15, 20, 25, 30]) assert.equal(target({ x: 100 + dist, y: 20 }), null, `мышь ${dist} px мимо — цели нет`);

// Касание: 20 px.
assert.equal(target({ x: 115, y: 20 }, true), null, 'касание 15 px — отпускание цели не даёт (ramp)');
assert.equal(target({ x: 50, y: 20 }, true), 'T', 'касание внутри тела — цель');
assert.equal(target({ x: 125, y: 20 }, true), null, 'касание 25 px — цели нет');

// Узкий зазор (4 px ниже тела T, до S 56 px): коридор важнее допуска — вставка в родителя, не прикрепление к T.
assert.equal(target({ x: 50, y: 44 }), 'r', 'в коридоре, у края тела T — вставка, не прикрепление');
// Масштаб: порог в экранных px (zoom 2 → 8 px экрана = 4 px мира).
assert.equal(target({ x: 102, y: 20 }, false, null, 2), null, 'zoom 2: 4 экр. px от края — отпускание цели нет (ramp)');
assert.equal(target({ x: 99, y: 20 }, false, null, 2), 'T', 'zoom 2: внутри тела — цель');
assert.equal(target({ x: 106, y: 20 }, false, null, 2), null, 'zoom 2: 12 экр. px — цели нет');

// Удержание: держим T только внутри поля (≤8 px); за полем — отпускаем, без «липкого» радиуса.
assert.equal(magnetModes(map, layout, 'X', { x: 106, y: 20 }, 1, 'T', false).att, 'T', 'удержание внутри поля (превью)');
assert.equal(magnetModes(map, layout, 'X', { x: 112, y: 20 }, 1, 'T', false).att, null, 'удержание за полем не держит');

// Коридор между братьями T (y 0..40) и S (y 100..140): вставка в зазор.
assert.equal(target({ x: 50, y: 70 }), 'r', 'в коридоре между братьями — вставка в родителя');
assert.equal(target({ x: 50, y: 150 }), null, 'ниже братьев — не коридор');
// Коридор не захватывает точку за боковым краем братьев (поперёк коридора).
assert.equal(target({ x: 300, y: 70 }), null, 'вне поперечного коридора — не вставка');

// Отпускание — та же функция цели, что превью (без удержания).
for (const pt of [{ x: 50, y: 20 }, { x: 106, y: 20 }, { x: 50, y: 70 }, { x: 400, y: 400 }]) {
  assert.equal(findReleaseTarget(map, layout, 'X', pt, 1, false), target(pt), `отпускание = превью в точке ${JSON.stringify(pt)}`);
}

console.log('OK: цель на теле (мышь 8 px, касание 20 px, экранные px), проход 15–30 px не меняет цель, коридор между братьями, удержание только в поле, отпускание = превью');
