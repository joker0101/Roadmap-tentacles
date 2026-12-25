// 8.07 · 3.2. «Развить с ИИ»: ответ в свободной обёртке разбирается, предложения добавляются только по кнопке.
import { assert, calls, done, menu, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { parseDevelop, parseTasks, DEVELOP_PROMPT } = await import('../src/collab/ai-text.ts');
assert.deepEqual(parseDevelop('Вот: ```json\n{"tasks":["1. А","- Б",],"risks":"Р","days":"2,5 дня"}\n``` всё'), { tasks: ['А', 'Б'], risks: ['Р'], days: 2.5 });
assert.deepEqual(parseDevelop('{"tasks":[{"text":"А {скобка}"}],"risks":[]}'), { tasks: ['А {скобка}'], risks: [], days: null });
for (const bad of ['', 'нет', '{"tasks":', '[]', '{"x":1}']) assert.equal(parseDevelop(bad), null); assert.deepEqual(parseTasks('{"tasks":["А","А"]}'), ['А']);
const u = await user(await owner(), 'aidev'), d = await device(); await d.login(u); await d.create('Развитие'); await pause(1500);
await menu(d, 'Этап 1', '🧠 Развить с ИИ'); await d.tap('ai-allow'); await d.type('[data-testid="ai-dialog"] textarea', 'печать без поддержек'); await d.wait(() => !document.querySelector('[data-testid="ai-generate"]').disabled); await d.tap('ai-generate'); await d.tid('ai-result');
const [c] = await calls(); assert.equal(c.path, '/api/generate'); assert.equal(c.body.system, DEVELOP_PROMPT); assert.equal(c.body.think, false); assert.equal(c.body.stream, false); assert.equal(c.body.options.num_ctx, 16384); assert.equal(c.body.model, 'qwen3.8:27b'); assert.match(c.body.prompt, /Этап 1[\s\S]*печать без поддержек/);
await d.has('Собрать стенд'); await d.has('Перегрев корпуса'); await d.has('4,5 дн.');
await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-result"] label')].find((l) => l.innerText.includes('Проверить питание')).click());
await d.press('Добавить подзадачи'); await d.press('Добавить риски заметками'); await d.press('Готово'); await d.press('Закрыть', '[data-testid="ai-dialog"]'); await d.openNode('Этап 1');
const tasks = () => d.page.$$eval('[data-testid="task-item"] textarea', (a) => a.map((e) => e.value)); assert.deepEqual(await tasks(), ['Собрать стенд', 'Написать прошивку'], 'снятая галочка не добавилась');
assert.match(await d.page.$eval('textarea[placeholder^="Подробности"]', (e) => e.value), /⚠️ Риск: Перегрев корпуса\n⚠️ Риск: Долгая доставка/);
// Отклонить ничего не меняет; негодный ответ повторяется один раз и даёт понятную ошибку.
await d.press('🧠 Развить с ИИ'); await d.wait(() => !document.querySelector('[data-testid="ai-generate"]').disabled); await d.tap('ai-generate'); await d.tid('ai-result'); await d.press('Отклонить'); assert.equal(await d.page.$('[data-testid="ai-result"]'), null); assert.equal((await tasks()).length, 2);
await ollama({ mode: 'bad' }); await d.tap('ai-generate'); await d.has('ИИ ответил не по форме'); await ollama({ mode: 'normal' });
await d.tap('ai-mode-describe'); await d.tap('ai-generate'); await d.has('Блок собирает показания датчиков.'); await d.press('Добавить в описание');
await d.tap('ai-mode-tasks'); await d.type('[data-testid="ai-dialog"] textarea', 'Надо купить датчик и проверить плату'); await d.tap('ai-generate'); await d.has('Купить датчик'); await d.press('Добавить подзадачи'); await d.press('Закрыть', '[data-testid="ai-dialog"]'); assert.equal((await tasks()).length, 4);
await finish('JSON в любой обёртке разобран, подзадачи и риски добавлены по кнопке, отказ ничего не меняет', done);
