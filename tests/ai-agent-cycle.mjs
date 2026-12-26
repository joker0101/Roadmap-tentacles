// 8.09 П4 (ядро). Агентный цикл: предложение ИИ → «Добавить» / «Ещё подумай» / «Нет»; «Делай!» применяет все разом.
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
const offerTexts = () => d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-offer"]')].length);
const clickTid = (id) => d.page.evaluate((t) => document.querySelector(`[data-testid="${t}"]`)?.click(), id);
const taskTexts = async () => { await d.press('Закрыть ассистента'); await d.openNode('Этап 1'); const v = await d.page.$$eval('[data-testid="task-item"] textarea', (a) => a.map((e) => e.value)); await d.tap('ai-chat-open'); return v; };

// 1. Предложение из трёх пунктов: видны три кнопки цикла.
await askAndWait('Предложи 3 задачи для этапа');
const offered = await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"]')].at(-1).innerText);
assert.match(offered, /Собрать стенд/); assert.match(offered, /Написать прошивку/);
assert.equal(await d.page.$$eval('[data-testid="ai-cycle-add"]', (a) => a.length), 1, 'кнопка «Добавить» одна');
assert.equal(await d.page.$$eval('[data-testid="ai-cycle-more"]', (a) => a.length), 1, 'кнопка «Ещё подумай» одна');
assert.equal(await d.page.$$eval('[data-testid="ai-cycle-no"]', (a) => a.length), 1, 'кнопка «Нет» одна');

// 2. «Ещё подумай» — повторный запрос с просьбой альтернатив; прежние не повторяются; старое предложение закрыто.
await clickTid('ai-cycle-more');
await d.page.waitForFunction(() => document.body.innerText.includes('Заказать датчик') && !document.querySelector('[data-testid="ai-live"]'), { polling: 200, timeout: 20000 });
const alt = (await calls()).at(-1).body.messages.at(-1).content;
assert.match(alt, /Пользователь недоволен, предложи другой вариант/, 'в запрос не ушла просьба об альтернативе');
assert.match(alt, /Собрать стенд/, 'прежние варианты не переданы, чтобы их не повторять');
assert.equal(await d.page.$$eval('[data-testid="ai-cycle-add"]', (a) => a.length), 1, 'открыто только новое предложение');

// 3. «Добавить» — альтернативы становятся задачами узла; прежних в узле нет.
await clickTid('ai-cycle-add');
await d.page.waitForFunction(() => document.querySelector('[data-testid="ai-offer-done"]'), { polling: 200, timeout: 10000 });
const after = await taskTexts();
for (const t of ['Заказать датчик', 'Согласовать бюджет', 'Провести испытания']) assert.ok(after.includes(t), `задача «${t}» не добавлена: ${after}`);
assert.ok(!after.includes('Собрать стенд'), 'отвергнутое предложение попало в задачи');

// 4. «Нет» — ничего не меняется.
await askAndWait('Предложи 3 задачи для этапа');
await clickTid('ai-cycle-no');
await d.page.waitForFunction(() => document.body.innerText.includes('Пропущено'), { polling: 200, timeout: 5000 });
assert.equal((await taskTexts()).length, after.length, '«Нет» изменило карту');

// 5. «Делай!» — все открытые предложения за раз. Одно предложение из трёх пунктов — кнопка есть.
await askAndWait('Предложи 3 задачи для этапа');
assert.ok(await d.page.$('[data-testid="ai-do-all"]'), 'кнопка «Делай!» не появилась для предложения из нескольких пунктов');
await clickTid('ai-do-all');
await d.page.waitForFunction(() => !document.querySelector('[data-testid="ai-do-all"]'), { polling: 200, timeout: 5000 });
const finalTasks = await taskTexts();
assert.ok(finalTasks.includes('Собрать стенд') && finalTasks.includes('Написать прошивку'), `«Делай!» не применил все пункты: ${finalTasks}`);

await finish('цикл «Добавить / Ещё подумай / Нет» и «Делай!» работают; отказ ничего не меняет', done);
