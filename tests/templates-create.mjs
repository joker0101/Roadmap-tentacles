// 8.06 · 3.2. Карта из шаблона: этапы, статусы, задачи и связи; на сервер уходит зашифрованной.
import { assert, done, owner, rows, today, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { MAP_TEMPLATES, buildTemplate } = await import('../src/legacy/data/mapTemplates.ts');
const { docSchema } = await import('../src/collab/document.ts');
const stages = { print3d: ['Моделинг', 'Подготовка', 'Печать', 'Постобработка', 'Контроль'], animation: ['Сценарий', 'Сториборд', 'Моделинг', 'Риггинг', 'Анимация', 'Рендер', 'Композит'], game: ['Концепт', 'Прототип', 'Арт', 'Вертикальный срез', 'Плейтест', 'Релиз'], lifesupport: ['Расчёт', 'Схема', 'Приборы', 'Испытания'] };
assert.deepEqual(MAP_TEMPLATES.map((t) => t.id), Object.keys(stages));
for (const [id, names] of Object.entries(stages)) for (const dates of [false, true]) {
  const map = buildTemplate(id, '', dates), all = Object.values(map.nodes); docSchema.parse(map);
  assert.deepEqual(map.nodes[map.rootId].children.map((c) => map.nodes[c].text), names, id);
  assert(all.some((n) => n.status === 'in_progress') && all.some((n) => n.status === 'todo'));
  assert(all.filter((n) => n.tasks?.length).length >= names.length, 'у этапов есть задачи');
  assert(map.links.length >= names.length - 1 && map.links.every((l) => map.nodes[l.fromId] && map.nodes[l.toId]), 'этапы связаны');
  assert.equal(all.some((n) => n.dueAt), dates); if (dates) assert(all.every((n) => !n.dueAt || n.dueAt > today()));
}
const u = await user(await owner(), 'templ'), d = await device(); await d.login(u);
await d.tap('start-template'); await d.tap('template-game'); await d.page.screenshot({ path: '/tmp/templ.png' });
await d.type('[data-testid="template-dialog"] input[type="text"]', 'Моя игра'); await d.tap('template-dates'); await d.tap('template-create');
await d.wait(() => document.title.startsWith('Моя игра')); await d.onMap('Вертикальный срез'); await pause(2500); for (const width of [800, 1100, 1280, 1400, 1440, 1920]) { await d.page.setViewport({ width, height: 900 }); await pause(150); assert(await d.page.evaluate(() => { const b = document.querySelector('button[aria-label="Все"]'); if (!b || !b.offsetParent) return true; const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + 6, r.y + r.height / 2)); }), `фильтры не заезжают под меню, ширина ${width}`); }
await d.page.setViewport({ width: 1400, height: 900 }); await pause(200); await d.page.screenshot({ path: '/tmp/templmap.png' });
const [p] = await rows('select p.document, p.key_version from board_projects p join board_members m on m.project_id=p.id where m.profile_id=$1 and m.role=\'owner\' order by p.updated_at desc limit 1', [u.id]);
assert(p.key_version > 0); assert(!/Моя игра|Прототип|Питч|Трейлер/.test(JSON.stringify(p.document)), 'на сервере только шифртекст');
const phone = await device({ phone: true }); await phone.login(u); await phone.card('Моя игра');
await finish('четыре шаблона создают карту с этапами, задачами и связями, карта шифруется', done);
