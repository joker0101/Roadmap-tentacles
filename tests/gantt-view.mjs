// 8.06 · 3.3. Диаграмма: полосы по срокам, группы по веткам, только даты и статусы.
import { addDays, assert, done, owner, today, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { ganttGroups } = await import('../src/collab/calendar.ts');
const now = today(), n = (id, children = [], more = {}) => ({ id, text: id, status: 'todo', children, ...more });
const map = { rootId: 'r', nodes: { r: n('r', ['a', 'b', 'c']), a: n('a', ['a1', 'a2']), a1: n('a1', [], { dueAt: addDays(now, 9) }), a2: n('a2', [], { dueAt: addDays(now, -2) }), b: n('b', [], { status: 'done', dueAt: now }), c: n('c', [], { tasks: [{ id: 't', done: false, dueAt: addDays(now, 5) }] }) } };
const g = ganttGroups(map, now);
assert.deepEqual(g.map((x) => [x.id, x.bars.map((b) => [b.nodeId, b.start, b.end, b.state])]), [
  ['a', [['a2', addDays(now, -8), addDays(now, -2), 'overdue'], ['a1', addDays(now, -1), addDays(now, 9), 'later']]],
  ['b', [['b', addDays(now, -6), now, 'done']]], ['c', [['c', addDays(now, -1), addDays(now, 5), 'later']]]]);
// Порядок и даты не зависят от текста: шифртекст вместо имён даёт те же полосы.
const sealed = structuredClone(map); for (const x of Object.values(sealed.nodes)) x.text = '{"v":1}';
const nested = structuredClone(map); nested.nodes.a.dueAt = addDays(now, 12); const [first] = ganttGroups(nested, now); assert.deepEqual([first.bars[0].nodeId, first.bars[0].start, first.bars[0].end], ['a', addDays(now, -8), addDays(now, 12)], 'ветка охватывает свои узлы');
assert.deepEqual(ganttGroups(sealed, now).map((x) => x.bars.map((b) => b.end)), g.map((x) => x.bars.map((b) => b.end)));
const u = await user(await owner(), 'gantt'), d = await device(); await d.login(u);
await d.tap('start-template'); await d.tap('template-print3d'); await d.tap('template-dates'); await d.tap('template-create'); await d.onMap('Постобработка'); await pause(800);
await d.press('Диаграмма'); await d.tid('gantt-view');
const count = (id) => d.page.$$eval(`[data-testid="${id}"]`, (e) => e.length);
assert.equal(await count('gantt-group'), 5, 'пять веток'); assert.equal(await count('gantt-bar'), 15); assert.equal(await count('gantt-today'), 1);
const width = () => d.page.$eval('[data-testid="gantt-bar"]', (e) => e.getBoundingClientRect().width); const weeks = await width();
await d.page.screenshot({ path: '/tmp/gantt.png' }); await d.press('Дни'); assert(await width() > weeks * 2, 'шкала меняет ширину'); await d.press('Месяцы'); assert(await width() < weeks);
await d.press('Закрыть диаграмму'); await d.press('Файл'); await d.press('Диаграмма'); await d.tid('gantt-view');
await d.page.evaluate(() => document.querySelectorAll('[data-testid="gantt-bar"]')[1].click()); await d.tid('node-tasks'); assert.equal(await count('gantt-view'), 0);
const p = await device({ phone: true }); await p.login(u); await p.card('3D-печать'); await p.openCard('3D-печать'); await p.onMap('Печать'); await p.page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.title.startsWith('Автосохранение')).click()); await p.press('Диаграмма'); await p.tid('gantt-view'); await p.page.screenshot({ path: '/tmp/ganttp.png' });
await finish('диаграмма: полосы по срокам, группы по веткам, шкала, переход к узлу', done);
