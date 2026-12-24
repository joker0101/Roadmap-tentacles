// 8.07 · 3.3. Ассистент помнит разговор, отвечает потоком, ответ вставляется узлом и задачами.
import { assert, calls, done, forget, nodes, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { CHAT_PROMPT } = await import('../src/collab/ai-text.ts');
const u = await user(await owner(), 'aichat'), d = await device(); await d.login(u); await d.create('Чат с ИИ'); await pause(1500); await d.selectNode('Этап 1');
await d.tap('ai-chat-open'); const seen = new Set();
const ask = async (q, n) => { await d.type('[data-testid="ai-chat"] form textarea', q); await d.page.keyboard.press('Enter'); for (let i = 0; i < 100; i += 1) { const s = await d.page.evaluate(() => ({ live: document.querySelector('[data-testid="ai-live"]')?.innerText ?? null, n: document.querySelectorAll('[data-testid="ai-assistant"]').length })); if (s.live) seen.add(s.live); if (s.live === null && s.n === n) return; await pause(30); } throw new Error('нет ответа'); };
await ask('Меня зовут Север', 1); assert(seen.size > 3, `ответ шёл потоком: ${seen.size}`); await ask('Как меня зовут?', 2); await d.has('Помню: Меня зовут Север | Как меня зовут?');
const sent = await calls(); assert.equal(sent[1].path, '/api/chat'); assert.equal(sent[1].body.stream, true); assert.equal(sent[1].body.think, false); assert(sent[1].body.messages[0].content.startsWith(CHAT_PROMPT)); assert.deepEqual(sent[1].body.messages.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
// Панель закрыли и открыли: разговор остался. Новый диалог начинается с чистого листа.
await d.press('Закрыть ассистента'); await d.tap('ai-chat-open'); await d.has('Как меня зовут?');
await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"] button')].find((b) => b.innerText.includes('Добавить задачу')).click()); await d.has('Добавлено задач: 2');
const before = (await nodes(d)).length; await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"] button')].find((b) => b.innerText.includes('Вставить как узел')).click()); await pause(400); const now = await nodes(d); assert.equal(now.length, before + 1); assert(now.some((t) => t.startsWith('Ответ 1.')));
await forget(); await d.tap('ai-new'); await ask('Заново', 1); assert.equal((await calls())[0].body.messages.length, 2);
await d.tap('ai-new'); await d.tap('ai-summary'); await d.wait(() => document.querySelectorAll('[data-testid="ai-assistant"]').length === 1); assert.match((await calls()).at(-1).body.messages.at(-1).content, /краткое резюме/);
await d.press('Закрыть ассистента'); await d.openNode('Этап 1'); assert.deepEqual(await d.page.$$eval('[data-testid="task-item"] textarea', (a) => a.map((e) => e.value)), ['Первый шаг', 'Второй шаг']);
await finish('ассистент помнит разговор, отвечает потоком, вставляет узел и задачи, «Новый диалог» всё забывает', done);
