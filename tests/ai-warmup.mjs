// 8.09 П4. Прогрев модели: при открытии чата уходит пустой /api/generate с keep_alive; «загружаю модель…» виден и не блокирует UI.
import { assert, calls, done, forget, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'warmup'), d = await device();
await d.login(u); await d.create('Прогрев'); await pause(1500);
await forget();
// Модель «медленная»: прогрев занимает 1,5 с — индикатор должен успеть появиться.
await ollama({ down: false, mode: 'normal', delay: 1500 });
await d.tap('ai-chat-open'); await d.tid('ai-chat');
await d.tid('ai-warming');
const shown = await d.page.$eval('[data-testid="ai-warming"]', (e) => e.textContent.trim());
assert.equal(shown, 'загружаю модель…');
// UI не заблокирован: поле ввода доступно, приветствие на месте.
assert.ok(!(await d.page.$eval('[data-testid="ai-chat"] form textarea', (t) => t.disabled)), 'поле ввода заблокировано прогревом');
assert.ok(await d.page.$('[data-testid="ai-greeting"]'), 'приветствие не показано во время прогрева');
await d.page.waitForFunction(() => !document.querySelector('[data-testid="ai-warming"]'), { polling: 200, timeout: 15000 });

// Запрос ушёл в Ollama: /api/generate, пустой промпт, keep_alive.
const warm = (await calls()).find((c) => c.path === '/api/generate');
assert.ok(warm, 'прогрева нет: запроса на /api/generate не было');
assert.equal(warm.body.prompt, '', 'прогрев должен идти с пустым промптом');
assert.equal(warm.body.keep_alive, '30m', 'нет keep_alive');
assert.equal(warm.body.stream, false);

// Один прогрев на каждое открытие панели (не на каждое сообщение).
await ollama({ delay: 0 });
await forget();
await d.press('Закрыть ассистента'); await d.tap('ai-chat-open'); await pause(800);
assert.equal((await calls()).filter((c) => c.path === '/api/generate').length, 1, 'прогрев при повторном открытии');

await finish('при открытии чата уходит прогрев с keep_alive; индикатор виден и не блокирует ввод', done);
