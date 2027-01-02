// 8.08 · 2.2. «Создать проект с ИИ» (ПКМ по канвасу), GDD и протокол встречи: каждый создаёт новую карту после превью и согласия.
import { assert, calls, done, nodes, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { parseGdd, parseProtocol, GDD_SECTIONS } = await import('../src/collab/ai-text.ts');
// GDD без нужных разделов по-прежнему даёт все 7 с заглушкой; протокол без содержимого не создаётся.
assert.equal(GDD_SECTIONS.length, 7);
assert.equal(parseGdd('{"sections":[]}'), null); assert.equal(parseProtocol('{"participants":[],"decisions":[],"tasks":[]}'), null);
assert.equal(parseGdd('{"sections":[{"title":"Жанр","tasks":["А"]}]}').roots.length, 7);

const u = await user(await owner(), 'ainew'), d = await device(); await d.login(u); await d.create('Исходная'); await pause(1500);
const title = () => d.page.title();
// Пустое место канваса: точка, где elementFromPoint не попадает в узел.
const emptyPoint = () => d.page.evaluate(() => {
  const c = document.querySelector('[data-testid="mind-canvas"]').getBoundingClientRect();
  for (let y = c.top + 80; y < c.bottom - 40; y += 30) for (let x = c.left + 20; x < c.right - 20; x += 30) {
    const el = document.elementFromPoint(x, y);
    if (el && !el.closest('[data-node-id]') && el.closest('[data-testid="mind-canvas"]')) return { x, y };
  }
  return null;
});
const rightClickCanvas = async () => { const p = await emptyPoint(); assert.ok(p, 'есть пустое место на канвасе'); await d.page.mouse.click(p.x, p.y, { button: 'right' }); await d.tid('canvas-menu'); };

// 1) ПКМ по канвасу → проект с ИИ: без согласия не запускается; отмена не создаёт карту.
const t0 = await title();
await rightClickCanvas(); await d.tap('canvas-menu-ai-project'); await d.tid('ai-build-dialog');
assert.equal(await d.page.$eval('[data-testid="ai-build-run"]', (b) => b.disabled), true, 'без согласия кнопка выключена');
await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'игра про космических пиратов'); await d.tap('ai-build-run');
await d.tid('ai-build-preview');
const [c] = await calls(); assert.match(c.body.system, /помощник по планированию проектов/);
assert.match(c.body.prompt ?? JSON.stringify(c.body), /космических пиратов/, 'описание ушло в запрос');
assert.equal(await d.page.$$eval('[data-testid="ai-build-item"] input', (a) => a[0].value), 'Космические пираты', 'центр — первый в превью');
await d.press('Отменить', '[data-testid="ai-build-dialog"]');
assert.equal(await title(), t0, 'отмена не создаёт карту');

// 2) Применить: новая карта с центром в заголовке и ветками.
await rightClickCanvas(); await d.tap('canvas-menu-ai-project'); await d.tid('ai-build-dialog');
await d.type('[data-testid="ai-build-input"]', 'игра про космических пиратов'); await d.tap('ai-build-run'); // согласие уже выдано в шаге 1 (переключатель)
await d.tid('ai-build-preview');
await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-apply"]').click());
await d.wait(() => document.title.startsWith('Космические пираты'));
const names = await nodes(d);
for (const n of ['Концепт', 'Прототип', 'Арт', 'Звук', 'Плейтест', 'Релиз']) assert.ok(names.includes(n), `ветка «${n}» создана`);
assert.equal(names.filter((n) => n === 'Космические пираты').length, 1, 'центр один раз: корень карты, без дубля');
await d.openNode('Прототип');
assert.ok((await d.page.$$eval('[data-node-text]', (a) => a.map((e) => e.getAttribute('data-node-text')))).includes('Управление кораблём'), 'задачи ветки на месте');

// 3) GDD: 7 разделов в новой карте, превью перед созданием.
await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control');
await d.tid('command-palette'); await d.page.keyboard.type('GDD с ИИ'); await d.page.keyboard.press('Enter');
await d.tid('ai-build-dialog'); await d.tap('ai-allow');
await d.type('[data-testid="ai-build-input"]', 'RPG про космических пиратов'); await d.tap('ai-build-run');
await d.tid('ai-build-preview');
assert.equal(await d.page.$$eval('[data-testid="ai-build-item"] input', (a) => a.length), 7, 'в превью ровно 7 разделов');
await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-apply"]').click());
await d.wait(() => document.title.startsWith('GDD:'));
const gdd = await nodes(d);
for (const s of GDD_SECTIONS) assert.ok(gdd.includes(s), `раздел «${s}» есть`);

// 4) Протокол: согласие на расшифровку отдельное; негодный ответ ничего не создаёт.
await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control');
await d.tid('command-palette'); await d.page.keyboard.type('Протокол встречи'); await d.page.keyboard.press('Enter');
await d.tid('ai-build-dialog');
await d.has('Разрешить ИИ прочитать расшифровку встречи');
await d.type('[data-testid="ai-build-input"]', 'Анна: печатаем корпус. Игорь: заказать филамент.');
assert.equal(await d.page.$eval('[data-testid="ai-build-run"]', (b) => b.disabled), true, 'без согласия на расшифровку не запускается');
await d.tap('ai-allow');
await ollama({ mode: 'bad' }); const before = await title(); await d.tap('ai-build-run'); await d.has('ИИ ответил не по форме');
assert.equal(await title(), before, 'негодный ответ ничего не создал');
await ollama({ mode: 'normal' });
await d.tap('ai-build-run'); await d.tid('ai-build-preview');
await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-apply"]').click());
await d.wait(() => document.title.startsWith('Протокол от'));
const proto = await nodes(d);
for (const n of ['Участники', 'Решения', 'Задачи', 'Анна', 'Заказать филамент']) assert.ok(proto.includes(n), `«${n}» в протоколе`);

await finish('Проект с ИИ по ПКМ, GDD из 7 разделов и протокол встречи создают новые карты после превью и отдельного согласия', done);
