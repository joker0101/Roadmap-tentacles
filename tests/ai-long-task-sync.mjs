// 8.2.0 этап 2, пункт 6. Длинная задача из ИИ (>400 символов) на открытой незашифрованной карте (keyVersion=0).
// Сервер принимает текст задачи открытым только до 400 символов (document.ts, taskSchema); зашифрованный текст допускает больше.
// До фикса: задача 550 символов уходит открытым текстом, сервер отвечает 400, синхронизация встаёт на паузу, баннер.
// После фикса: задача обрезана до 400 символов в replyTasks/lines/insertAiTasks, баннера нет, задача сохраняется после перезагрузки.
import { assert, calls, done, ollama, owner, user } from './lib-ai.mjs';
import { plainMap } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

await ollama({ down: false, mode: 'normal', delay: 0 });
const u = await user(await owner(), 'longtask');
const title = 'Длинная задача открытая';
const map = await plainMap(u, title, { node: 'Этап 1' });
const dir = await u.go('directory');
const row = dir.projects.find((p) => p.id === map.id);
assert.equal(row?.keyVersion ?? 0, 0, 'карта должна быть незашифрованной (keyVersion=0)');

const d = await device();
await d.login(u); await pause(1000); await d.openCard(title); await pause(1500); await d.openNode('Этап 1');

const count = () => d.page.evaluate(() => document.querySelectorAll('[data-testid="ai-assistant"]').length);
await d.tap('ai-chat-open');
const before = await count();
await d.type('[data-testid="ai-chat"] form textarea', 'Длинная задача по 3D графике'); await d.page.keyboard.press('Enter');
await d.page.waitForFunction((n) => document.querySelectorAll('[data-testid="ai-assistant"]').length > n && !document.querySelector('[data-testid="ai-live"]'), { polling: 200, timeout: 20000 }, before);
const answer = await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"]')].at(-1).innerText);
console.log('ANSWER_LEN', answer.length);
await d.page.evaluate(() => document.querySelector('[data-testid="ai-do-all"]').click());
await d.has('Добавлено задач: 1');

// Ждём исход синхронизации: баннер появился или сервер принял.
await pause(8000);
const banner = await d.page.evaluate(() => { const b = document.querySelector('[data-testid="sync-banner"]'); return b ? { kind: b.dataset.kind, text: b.innerText } : null; });
console.log('BANNER', JSON.stringify(banner));
await d.press('Закрыть ассистента');
await d.openNode('Этап 1');
const texts = await d.page.$$eval('[data-node-text]', (a) => a.map((e) => e.getAttribute('data-node-text')));
console.log('TASK_LEN', texts.filter((t) => t.startsWith('Очень')).map((t) => t.length));
assert.equal(banner, null, `баннер синхронизации после длинной задачи: ${JSON.stringify(banner)}`);
const longNodes = texts.filter((t) => t.startsWith('Очень подробная задача'));
assert.equal(longNodes.length, 1, 'задача осталась в карте');
assert(longNodes[0].length <= 400, `задача длиннее 400 символов: ${longNodes[0].length}`);

await d.reload(); await pause(1500);
if (await d.page.$('[data-testid="start-screen"]')) await d.openCard(title);
await d.openNode('Этап 1');
const after = await d.page.$$eval('[data-node-text]', (a) => a.map((e) => e.getAttribute('data-node-text')));
assert.deepEqual(after, texts, 'после перезагрузки задача сохранилась на сервере');
await finish('длинная задача из ИИ на открытой карте: баннера нет, задача ≤400 и сохранилась после перезагрузки', done);
