// 8.09 (П2). Порог магнита на касании шире, чем у мыши: детерминированная проверка findMagnetTarget.
import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
register(); // модуль без расширений в импортах — грузим через tsx (он уже в node_modules)
const { findMagnetTarget } = await import('../src/legacy/utils/dragLayout.ts');

// Карта: родитель-цель «T» 100×40 в точке (0,0); перетаскиваемый «X» далеко.
const node = (id, x, y, w, h, parentId = 'r') => ({ id, x, y, width: w, height: h, depth: 1, parentId });
const layout = { list: [], nodes: {} };
for (const n of [node('T', 0, 0, 100, 40), node('X', 900, 900, 100, 40)]) { layout.list.push(n); layout.nodes[n.id] = n; }
const map = { rootId: 'r', nodes: { r: { id: 'r', parentId: null, text: 'R', children: ['T', 'X'] }, T: { id: 'T', parentId: 'r', text: 'T', children: [] }, X: { id: 'X', parentId: 'r', text: 'X', children: [] } } };

// Расстояние до прямоугольника цели в экранных пикселях (zoom = 1).
const at = (dist) => ({ x: 100 + dist, y: 20 }); // справа от цели по горизонтали
const magnet = (pt, touch, prev = null) => findMagnetTarget(map, layout, 'X', pt, 1, prev, touch);

// Мышь: 30 px. Касание: 48 px.
assert.equal(magnet(at(20), false), 'T', 'мышь: 20 px — цель захвачена');
assert.equal(magnet(at(35), false), null, 'мышь: 35 px — порог 30 px, не захватывает');
assert.equal(magnet(at(35), true), 'T', 'касание: 35 px — порог 48 px, захватывает');
assert.equal(magnet(at(47), true), 'T', 'касание: 47 px — захватывает');
assert.equal(magnet(at(55), true), null, 'касание: 55 px — за порогом, не захватывает');

// Удержание: мышь 52 px, касание 72 px.
assert.equal(magnet(at(60), false, 'T'), null, 'мышь: удержание кончается на 52 px');
assert.equal(magnet(at(60), true, 'T'), 'T', 'касание: удержание держит до 72 px');
assert.equal(magnet(at(75), true, 'T'), null, 'касание: за 72 px цель отпускается');

console.log('OK: порог магнита на касании 48 px / удержание 72 px; мышь — прежние 30 / 52 px');
