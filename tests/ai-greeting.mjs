// 8.09 П4. Приветствие по имени: при открытии чата — «Привет, {имя}! Чем помочь?». Гостевой вариант не проверяется этим тестом.
import { assert, done, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'greetname'), d = await device();
await d.login(u); await d.create('Приветствие'); await pause(1500);
await d.tap('ai-chat-open');
await d.tid('ai-greeting');
const text = await d.page.$eval('[data-testid="ai-greeting"]', (e) => e.textContent.trim());
assert.equal(text, 'Привет, greetname! Чем помочь?', `приветствие: «${text}»`);
// Приветствие не попадает в историю: сообщений ещё нет.
assert.equal(await d.page.$$eval('[data-testid="ai-assistant"], [data-testid="ai-user"]', (a) => a.length), 0, 'приветствие попало в историю');

await finish('приветствие по имени профиля при открытии чата; в историю не попадает', done);
