// 8.08 (пункт 9). Ответ ИИ с иероглифами не попадает в карту: один повтор, затем понятная ошибка; промпт требует русский.
import { assert, calls, done, forget, menu, nodes, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'aicjk'), d = await device();
await d.login(u); await d.create('Иероглифы'); await pause(1500);
await d.editNode('Этап 1', 'Сделать сайт');
const before = await nodes(d);

await ollama({ mode: 'cjk' }); await forget();
await menu(d, 'Сделать сайт', '🧠 Развить с ИИ'); await d.tid('ai-build-dialog');
await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'бюджет'); await d.tap('ai-build-run');
await d.page.waitForFunction(() => /иероглиф/.test(document.body.innerText), { polling: 300, timeout: 30000 });

const sent = await calls();
const attempts = sent.filter((c) => /Разбей задачу/.test(c.body?.system ?? ''));
assert.ok(attempts.length >= 2, `ожидался повтор запроса, было ${attempts.length}`);
assert.ok(attempts.every((c) => /только на русском/.test(c.body.system)), 'промпт не требует русский');
assert.equal(await d.page.$('[data-testid="ai-build-preview"]'), null, 'иероглифы попали в превью');
await d.press('Закрыть', '[data-testid="ai-build-dialog"]').catch(() => d.page.keyboard.press('Escape'));
assert.deepEqual(await nodes(d), before, 'иероглифы записаны в карту');
await ollama({ mode: 'normal' });
await finish('ответ с иероглифами: повтор, ошибка, карта не меняется; промпт требует русский', done);
