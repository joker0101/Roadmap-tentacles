// 8.06 · 2.1. Свой выбор даты: узел, задача и панель «Сроки»; дата остаётся открытым полем, текст — нет.
import { addDays, assert, monthGrid, monthTitle, shiftMonth, done, env, owner, rows, user, today } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
assert.equal(monthGrid('2026-12')[0], '2026-11-30'); assert.equal(monthGrid('2026-12').length, 42); assert.equal(shiftMonth('2026-12', 1), '2027-01'); assert.equal(shiftMonth('2026-01', -1), '2025-12'); assert.equal(monthTitle('2028-02'), 'Февраль 2028'); assert(monthGrid('2028-02').includes('2028-02-29')); assert.equal(addDays('2026-12-31', 1), '2027-01-01');

const u = await user(await owner(), 'picker'), d = await device(); await d.login(u); await d.create('Карта дат'); 
await d.openNode('Этап 1');
assert.equal(await d.page.$('input[type="date"]'), null, 'системного поля даты нет');
const now = today(), month = now.slice(0, 7), next = shiftMonth(month, 1);
const value = (label) => d.page.$eval(`button[aria-label="${label}"]`, (b) => b.dataset.value);
await d.press('Срок узла'); await d.tid('date-picker'); assert.equal(await d.page.$eval('[data-testid="picker-month"]', (e) => e.textContent), monthTitle(month));
await d.page.screenshot({ path: '/tmp/pick.png' }); await d.press('Следующий месяц'); assert.equal(await d.page.$eval('[data-testid="picker-month"]', (e) => e.textContent), monthTitle(next));
await d.page.click(`[data-testid="date-picker"] [data-day="${next}-15"]`); await pause(150); assert.equal(await value('Срок узла'), `${next}-15`); assert.equal(await d.page.$('[data-testid="date-picker"]'), null);
await d.press('Срок узла'); await d.press('Предыдущий месяц'); await d.press('Сегодня', '[data-testid="date-picker"]'); assert.equal(await value('Срок узла'), now);
// Клавиатура: стрелка, Enter. Карта под календарём не реагирует.
await d.press('Срок узла'); await pause(150); await d.page.keyboard.press('ArrowRight'); await pause(80); await d.page.keyboard.press('Enter'); await pause(150); assert.equal(await value('Срок узла'), addDays(now, 1));
await d.press('Срок узла'); await d.press('Сбросить', '[data-testid="date-picker"]'); assert.equal(await value('Срок узла'), '');
// Задача и панель «Сроки».
await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', 'Тайная задача'); await d.page.keyboard.press('Enter'); await pause(200);
await d.press('Срок задачи: Тайная задача'); await d.page.click(`[data-testid="date-picker"] [data-day="${next}-01"]`).catch(async () => { await d.press('Следующий месяц'); await d.page.click(`[data-testid="date-picker"] [data-day="${next}-01"]`); });
await d.press('Сроки'); await d.tid('deadline-panel'); await d.press('Изменить срок: Тайная задача'); await d.press('Сегодня', '[data-testid="date-picker"]');
assert.equal(await value('Срок задачи: Тайная задача'), now);
await pause(2500);
const [row] = await rows("select p.document from board_projects p join board_members m on m.project_id=p.id where m.profile_id=$1 and m.role='owner'", [u.id]);
const t = Object.values(row.document.nodes).flatMap((n) => n.tasks ?? [])[0]; assert.equal(t.dueAt, now, 'дата открыта'); assert(env.isSealed(t.text), 'текст задачи зашифрован');
await finish('свой календарь работает для узла, задачи и панели «Сроки», мышью и с клавиатуры', done);
