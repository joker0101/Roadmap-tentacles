// 8.06 · 2.1. Вид «Календарь» на стартовом экране и в карте; сервер отдаёт для него только даты и статусы.
import { addDays, assert, dueItems, done, longDate, owner, sealedMap, shiftMonth, today, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const now = today(), late = addDays(now, -3), u = await user(await owner(), 'calview');
const nodes = (m) => Object.values(m).map((n) => ({ ...n }));
assert.deepEqual(dueItems({ id: 'm', title: '', nodes: { a: { status: 'todo', dueAt: late }, b: { status: 'done', dueAt: late }, c: { status: 'none', tasks: [{ id: 't', done: false, dueAt: now }, { id: 'x', done: true, dueAt: now }] } } }, now).map((i) => i.state), ['overdue', 'done', 'soon', 'done']); assert(nodes);
const d = await device(); await d.login(u); await d.create('Карта сроков'); 
const setDue = async (node, day) => { await d.openNode(node); await d.press('Срок узла'); if (day.slice(0, 7) !== now.slice(0, 7)) await d.press(day < now ? 'Предыдущий месяц' : 'Следующий месяц'); await d.page.click(`[data-testid="date-picker"] [data-day="${day}"]`); await pause(150); };
await setDue('Этап 1', late); await setDue('Этап 2', now);
// В карте.
await d.press('Календарь'); await d.tid('calendar-view');
assert.match(await d.page.$eval('[data-testid="calendar-day"]', (e) => e.innerText), /Этап 2/);
assert.equal(await d.page.$eval(`[data-testid="calendar-view"] [data-day="${late}"]`, (e) => e.dataset.overdue), 'true', 'просроченный день красный');
await d.page.click(`[data-testid="calendar-view"] [data-day="${late}"]`); await pause(150); assert.match(await d.page.$eval('[data-testid="calendar-day"]', (e) => e.innerText), /Этап 1[\s\S]*просрочено/);
await d.page.screenshot({ path: '/tmp/cal.png' }); await d.press('Закрыть календарь'); await pause(1500); await d.home();
// На стартовом экране: другое устройство, карты в кэше ещё нет, имена приходят после открытия дня.
const metadata = await u.go('calendar'); assert.equal(metadata.maps.length, 1); assert(!JSON.stringify(metadata).includes('text'), 'сервер отдаёт только даты и статусы');
await assert.rejects(async () => { const r = await fetch(`${process.argv[2] || 'http://127.0.0.1:8080'}/api/board/calendar`); if (!r.ok) throw new Error(String(r.status)); });
const p = await device({ phone: true }); await p.login(u); await p.card('Карта сроков'); await p.tap('start-calendar'); await p.tid('calendar-view');
await p.wait((day) => document.querySelector(`[data-testid="calendar-view"] [data-day="${day}"]`)?.dataset.count === '1', now);
await p.has('Этап 2'); await p.has(longDate(now)); await p.page.evaluate(() => document.querySelector('[data-testid="calendar-item"]').click());
await p.wait(() => document.title.startsWith('Карта сроков')); await p.tid('node-tasks'); assert(sealedMap && shiftMonth);
await finish('календарь показывает узлы и задачи по дням, просроченные красным, на стартовом экране и в карте', done);
