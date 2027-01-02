// 8.2.7 (личная модель шевеления): поля шевеления не попадают в синхронизацию карты и не ломают отправку.
// Запуск: npx tsx tests/sway-personal-unit.ts
import assert from 'node:assert/strict';
import { diffDocuments, applyChanges } from '../src/collab/merge';
import { guardChanges } from '../src/collab/send-guard';
import { withoutSway } from '../src/legacy/utils/mindStorage';

const base: any = { id: 'm', title: 'Карта', rootId: 'r', layout: 'balanced', links: [], updatedAt: '2026-12-23T00:00:00.000Z',
  appearance: { style: 'organic', background: 'dots' }, nodes: { r: { id: 'r', parentId: null, text: 'Корень', children: [], status: 'none' } } };
const withSway: any = { ...base, appearance: { ...base.appearance, branchSwayAlways: true, branchSwayAmp: 2, branchSwaySpeed: 0.5 } };

// 1) Включение «всегда» не даёт правки карты: дифф пуст, карантина нет.
assert.deepEqual(diffDocuments(base, withSway), [], 'шевеление не попадает в мутацию карты');
assert.deepEqual(guardChanges(diffDocuments(base, withSway), base).quarantined, [], 'нет карантина при включении «всегда»');

// 2) Чужая правка с полями шевеления не меняет личные настройки получателя и не ломает применение.
const remote = [{ scope: 'map', key: 'appearance', before: { background: 'dots' }, after: { background: 'circuit', branchSwayAlways: true } }] as any;
const applied: any = applyChanges(base, remote);
assert.equal(applied.appearance.background, 'circuit', 'фон от другого участника применился');
assert.equal(applied.appearance.branchSwayAlways, undefined, 'шевеление другого участника не применилось к моей карте');

// 3) Легаси-карта: ключи шевеления в appearance вырезаются при нормализации.
const legacy = withoutSway({ style: 'organic', background: 'dots', branchSwayAlways: true, branchSwayAmp: 1.5, branchSwaySpeed: 1 } as any);
assert.deepEqual(legacy, { style: 'organic', background: 'dots' }, 'старые поля шевеления вырезаны');

// 4) Старый before с null (легаси) при валидном after: отправляем с очищенным before, без карантина.
const legacyChange = [{ scope: 'map', key: 'appearance', before: { branchSwaySpeed: null, branchSwayAmp: null, branchSwayAlways: null, background: 'dots' }, after: { background: 'circuit' } }] as any;
const g = guardChanges(legacyChange, base);
assert.equal(g.quarantined.length, 0, 'легаси-before не карантинится навсегда');
assert.equal(g.send.length, 1, 'правка отправлена');
assert.deepEqual(g.send[0].before, { background: 'dots' }, 'before очищен от null');

// 5) Невалидный after по-прежнему карантинится (страж не ослаблен).
const bad = [{ scope: 'map', key: 'appearance', before: { background: 'dots' }, after: { background: 'нет-такого' } }] as any;
assert.equal(guardChanges(bad, base).quarantined.length, 1, 'невалидное новое значение карантинится');

console.log('OK: шевеление личное: не в мутациях, не в чужих правках, легаси вырезается, страж отправляет с очищенным before');
