// 8.07 · 3.0. Ollama не запущена: понятное сообщение и подсказка, программа работает дальше, после запуска ИИ оживает.
import { assert, done, forget, calls, menu, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { isCloudModel, isLocalTarget } = await import('../src/collab/ai-text.ts');
for (const h of ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal', '192.168.1.5', '100.101.2.3', 'ollama', 'pc.local']) assert(isLocalTarget(h), h);
for (const h of ['ollama.com', '8.8.8.8', '172.32.0.1', 'api.openai.com', 'localhost.evil.com', '[2001:db8::1]']) assert(!isLocalTarget(h), h);
assert(isCloudModel('qwen3:480b-cloud') && isCloudModel('x:cloud') && !isCloudModel('qwen3.8:27b'));
await ollama({ down: true });
const u = await user(await owner(), 'aioff'), d = await device(); await d.login(u); await d.create('Без ИИ'); await pause(4200);
await menu(d, 'Этап 1', '🧠 Развить с ИИ'); await d.tid('ai-offline'); await d.has('ИИ недоступен: запустите Ollama'); await d.has('OLLAMA_URL'); await d.tap('ai-allow');
assert.equal(await d.page.$eval('[data-testid="ai-build-run"]', (e) => e.disabled), true);
const direct = await d.page.evaluate(async () => { const r = await fetch('/api/board/ai/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'generate', purpose: 'icon', scope: 'local', content: false, batch: crypto.randomUUID(), prompt: 'x' }) }); return { status: r.status, body: await r.json() }; });
assert.equal(direct.status, 503); assert.equal(direct.body.code, 'ai_offline'); assert.match(direct.body.error, /ИИ недоступен: запустите Ollama/); assert.equal((await calls()).length, 0);
await d.press('Закрыть', '[data-testid="ai-build-dialog"]'); await d.tap('ai-chat-open'); await d.tid('ai-offline'); await d.press('Закрыть ассистента');
await d.editNode('Этап 1', 'Правка без ИИ'); await d.onMap('Правка без ИИ');
await ollama({ down: false }); await pause(4200); await d.tap('ai-chat-open'); await d.wait(() => !document.querySelector('[data-testid="ai-offline"]')); // После запуска ИИ оживает: вопрос в чате уходит в Ollama и получает ответ (фразы «работает на вашем сервере» в приложении нет).
await d.type('[data-testid="ai-chat"] form textarea', 'Проверка связи'); await d.page.keyboard.press('Enter');
for (let i = 0; i < 60 && !(await calls()).some((c) => c.path === '/api/chat'); i += 1) await pause(300);
assert((await calls()).some((c) => c.path === '/api/chat'), 'после запуска Ollama вопрос в чате не ушёл в модель');
await forget();
await finish('без Ollama видно сообщение и подсказку, карта работает, после запуска ИИ доступен', done);
