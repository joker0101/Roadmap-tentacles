// 8.2.4 (п.4, п.6). У ответов ИИ больше нет кнопок «Добавить / Ещё подумай / Нет» и «Вставить как узел».
// Остаётся одна кнопка «Создать задачи из всего»: создаёт все пункты всех ответов ассистента, которые ещё не созданы.
import { assert, calls, done, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

await ollama({ down: false, mode: 'normal', delay: 0 });
const u = await user(await owner(), 'agentcycle'), d = await device();
await d.login(u); await d.create('Цикл ИИ'); await pause(1500); await d.selectNode('Этап 1');
await d.tap('ai-chat-open');

const count = () => d.page.evaluate(() => document.querySelectorAll('[data-testid="ai-assistant"]').length);
const askAndWait = async (question) => {
  const before = await count();
  await d.type('[data-testid="ai-chat"] form textarea', question); await d.page.keyboard.press('Enter');
  await d.page.waitForFunction((n) => document.querySelectorAll('[data-testid="ai-assistant"]').length > n && !document.querySelector('[data-testid="ai-live"]'), { polling: 200, timeout: 20000 }, before);
};
const quickButtons = () => d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-chat"] button')].filter((b) => /Добавить$|Ещё подумай|^Нет$|Вставить как узел|Рядом с веткой|Добавить задачу$/.test(b.innerText.trim())).length);
const createAllButton = () => d.page.$('[data-testid="ai-do-all"]');
const taskTexts = async () => { await d.press('Закрыть ассистента'); await d.openNode('Этап 1'); assert.equal(await d.page.$$eval('[data-testid="task-item"]', (a) => a.length), 0, 'ИИ написал пункты в чеклист узла'); const v = await d.page.$$eval('[data-node-text]', (a) => a.map((e) => e.getAttribute('data-node-text'))); await d.tap('ai-chat-open'); return v; };

// 1. Ответ с тремя пунктами: быстрых кнопок у ответа нет, есть одна «Создать задачи из всего».
await askAndWait('Предложи 3 задачи для этапа');
const offered = await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"]')].at(-1).innerText);
assert.match(offered, /Собрать стенд/); assert.match(offered, /Написать прошивку/);
assert.equal(await quickButtons(), 0, 'у ответа остались быстрые кнопки');
const all = await createAllButton();
assert.ok(all, 'кнопки «Создать задачи из всего» нет');
assert.match(await d.page.evaluate(() => document.querySelector('[data-testid="ai-do-all"]').innerText), /Создать задачи из всего/);

// 2. Второй ответ: кнопка берёт пункты из всех ответов.
await askAndWait('Ещё задачи');
await d.page.evaluate(() => document.querySelector('[data-testid="ai-do-all"]').click());
await d.page.waitForFunction(() => !document.querySelector('[data-testid="ai-do-all"]'), { polling: 200, timeout: 5000 });
const finalTasks = await taskTexts();
assert.ok(finalTasks.includes('Собрать стенд') && finalTasks.includes('Написать прошивку'), `«Создать задачи из всего» не создал пункты первого ответа: ${finalTasks}`);
assert.ok(finalTasks.length >= 3, `создано слишком мало задач: ${finalTasks.length}`);
assert.ok((await calls()).length >= 2, 'ИИ не вызывался дважды');
await finish('ответы ИИ без быстрых кнопок; «Создать задачи из всего» создаёт пункты всех ответов', done);
