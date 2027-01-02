// 8.2.6 пакет 2 · п.3 (пересмотрено честно): порог магнита — только на теле узла.
// Прежние пороги 30/52 px (мышь) и 48/72 px (касание) отменены ТЗ п.3: захват «снаружи» и липкий радиус убраны.
// Новые значения: мышь 8 px, касание 20 px от границы тела; удержание — только внутри того же поля.
// Полная проверка правил — tests/magnetic-target-rules.mjs.
import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
register();
const { findMagnetTarget, magnetModes, TARGET_REACH_PX } = await import('../src/legacy/utils/dragLayout.ts');

const node = (id, x, y, w, h, parentId = 'r') => ({ id, x, y, width: w, height: h, depth: 1, parentId });
const layout = { list: [], nodes: {} };
for (const n of [node('T', 0, 0, 100, 40), node('X', 900, 900, 100, 40)]) { layout.list.push(n); layout.nodes[n.id] = n; }
const map = { rootId: 'r', nodes: {
  r: { id: 'r', parentId: null, text: 'R', children: ['T', 'X'] },
  T: { id: 'T', parentId: 'r', text: 'T', children: [] },
  X: { id: 'X', parentId: 'r', text: 'X', children: [] },
} };
const at = (dist) => ({ x: 100 + dist, y: 20 }); // справа от тела T по горизонтали
const magnet = (pt, touch, prev = null) => findMagnetTarget(map, layout, 'X', pt, 1, prev, touch);

assert.equal(TARGET_REACH_PX.mouse, 8);
assert.equal(TARGET_REACH_PX.touch, 20);
assert.equal(magnet(at(0), false), 'T', 'мышь: внутри тела — цель');
assert.equal(magnet(at(6), false), null, 'мышь: 6 px от тела — отпускание цели не даёт (ТЗ, вариант ramp)');
assert.equal(magnet(at(12), false), null, 'мышь: 12 px — за порогом 8 px, цели нет');

assert.equal(magnet(at(25), true), null, 'касание: 25 px — за порогом, цели нет');
// 8.2.7 · компенсация пальца: касание — тело +6 экр. px зона веса 1; мышь — строго тело.
assert.equal(magnet(at(4), true), 'T', 'касание: 4 px от тела — цель (компенсация 6 px)');
assert.equal(magnet(at(10), true), null, 'касание: 10 px — за компенсацией, отпускание цели нет');
assert.equal(magnet(at(1), false), null, 'мышь: 1 px от тела — цели нет (без расширения)');
assert.equal(magnet(at(6), false, 'T'), null, 'удержание: отпускание у края поля цели не даёт (ramp)');
assert.equal(magnetModes(map, layout, 'X', at(6), 1, 'T', false).att, 'T', 'удержание внутри поля держит в превью');
assert.equal(magnetModes(map, layout, 'X', at(12), 1, 'T', false).att, null, 'удержание кончается на границе поля (8 px), без липкого радиуса');

console.log('OK: магнит — отпускание только на теле; окно превью мышь 8 px, касание 20 px; удержание только внутри поля (старые 30/52 и 48/72 px отменены п.3)');
