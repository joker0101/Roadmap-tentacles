// 8.2.4 (п.2, п.6). Теги действий в чате: подзадачи к выбранной задаче без дубля, переименование, статус, срок, календарь, проект с нуля.
// Неясный запрос — уточняющий вопрос без изменений карты.
import { assert, calls, done, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

await ollama({ down: false, mode: 'normal', delay: 0 });
const u = await user(await owner(), 'aiactions'), d = await device();
await d.login(u); await d.create('Теги ИИ'); await pause(1500); await d.selectNode('Этап 1');
await d.tap('ai-chat-open');
if (await d.page.$('[data-testid="ai-allow"]')) await d.tap('ai-allow');
// «О выбранном»: ассистент получает id выбранного узла.
await d.page.evaluate(() => document.querySelector('[data-testid="ai-about-selected"]').click());
await pause(200);

const count = () => d.page.evaluate(() => document.querySelectorAll('[data-testid="ai-assistant"]').length);
const ask = async (q) => {
  const before = await count();
  await d.type('[data-testid="ai-chat"] form textarea', q); await d.page.keyboard.press('Enter');
  await d.page.waitForFunction((n) => document.querySelectorAll('[data-testid="ai-assistant"]').length > n && !document.querySelector('[data-testid="ai-live"]'), { polling: 200, timeout: 20000 }, before);
  await pause(300);
};
const nodeTexts = () => d.page.$$eval('[data-node-text]', (a) => a.map((e) => e.getAttribute('data-node-text')));
const actionLines = () => d.page.$$eval('[data-testid="ai-action-done"]', (a) => a.map((e) => e.innerText));
const lastReply = () => d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"]')].at(-1)?.innerText ?? '');

// 1. Задача «Этап 1» выбрана: четыре подзадачи первого уровня к ней, сама задача не дублируется.
await ask('Как сделать этап?');
await ask('добавь подзадачи 1, 2, 3, 4');
let names = await nodeTexts();
assert.ok((await actionLines()).some((l) => /Добавлено подзадач: 4/.test(l)), `нет отчёта о подзадачах: ${await actionLines()}`);
for (const n of [1, 2, 3, 4]) assert.ok(names.includes(`Подзадача ${n}`), `нет подзадачи ${n}`);
assert.equal(names.filter((t) => t === 'Этап 1').length, 1, 'задача продублирована');
assert.equal(await d.page.$$eval('[data-testid="task-item"]', (a) => a.length), 0, 'ИИ написал пункт в чеклист узла');
const subtasksSent = (await calls()).at(-1);
assert.match(subtasksSent.body.messages[0].content, /\[id [^\],]+/, 'в контексте нет id узлов');

// 2. Неясный запрос: уточняющий вопрос, карта не меняется.
const before = names.length;
await ask('добавь подзадачи');
{ const lr = await lastReply(); assert.match(lr, /Какие подзадачи/, `нет уточняющего вопроса: ${lr.slice(0,200)}`); }
assert.equal((await nodeTexts()).length, before, 'карта изменилась по неясному запросу');

// 3. Переименование, статус, срок, календарь.
await ask('переименуй в «Этап 1 — итог»');
assert.ok((await nodeTexts()).includes('Этап 1 — итог'), 'узел не переименован');
await ask('статус готово');
assert.ok((await actionLines()).some((l) => /Статус «.*» изменён/.test(l)), 'статус не изменён');
await ask('срок 2027-03-01');
assert.ok((await actionLines()).some((l) => /Срок «.*»: 2027-03-01/.test(l)), 'срок не поставлен');
await ask('открой календарь');
await d.wait(() => document.querySelector('[data-testid="calendar-view"]'));
assert.ok(await d.page.$('[data-testid="calendar-view"]'), 'календарь не открылся');
await d.press('Закрыть календарь').catch(() => {});

// 4. Проект с нуля: название и описание, ИИ строит структуру.
await d.page.keyboard.press('Escape'); await pause(200);
await d.tap('ai-chat-open');
// Карта переключается на новый проект: ждём тост, а не ответ в старом окне чата.
await d.type('[data-testid="ai-chat"] form textarea', 'Создай проект: Сайт выставки'); await d.page.keyboard.press('Enter');
await d.has('Проект создан: Сайт выставки');
assert.ok((await nodeTexts()).includes('Макет страницы'), 'в проекте нет задач-узлов ИИ');

await finish('ИИ: подзадачи к выбранной задаче без дубля, уточнение при неясном запросе, переименование, статус, срок, календарь, проект с нуля', done);
