// 8.07 · 3.1. Без разрешения содержимое карты в ИИ не попадает: ни запросом, ни в контексте чата. Разрешение своё у каждой карты.
import { assert, calls, done, forget, menu, owner, rows, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'aigate'), d = await device(); await d.login(u); await d.create('Секретный проект'); await d.editNode('Этап 1', 'Тайный узел'); await pause(2500);
const sent = []; d.page.on('request', (r) => { if (r.url().includes('/ai/run')) sent.push(r.postData()); });
const off = (sel) => d.page.$eval(sel, (e) => e.disabled);
await menu(d, 'Тайный узел', '🧠 Развить с ИИ'); await d.tid('ai-auto-card'); assert(await d.page.$('[data-testid="ai-auto-allow"]'), 'без согласия ИИ просит разрешение на чтение карты'); assert.equal(sent.length, 0, 'без согласия запрос не ушёл'); await d.press('Отмена', '[data-testid="ai-auto-card"]');
await menu(d, 'Тайный узел', 'Перевести узел'); await d.tid('translate-dialog'); assert(await off('[data-testid="translate-run"]')); await d.press('Закрыть', '[data-testid="translate-dialog"]');
await menu(d, 'Тайный узел', '🎨 Иконка'); await d.tap('icon-ai'); await d.tid('ai-allow'); await d.press('Закрыть галерею'); assert.equal(sent.length, 0);
const ask = async (q) => { await d.type('[data-testid="ai-chat"] form textarea', q); await d.page.keyboard.press('Enter'); await d.wait((n) => document.querySelectorAll('[data-testid="ai-assistant"]').length === n && !document.querySelector('[data-testid="ai-live"]'), (await d.page.$$('[data-testid="ai-assistant"]')).length + 1); };
await d.tap('ai-chat-open'); await ask('Что дальше?');
let [c] = await calls(); assert(!/Тайный|Секретный/.test(JSON.stringify(c)), 'текста карты в запросе нет'); assert.match(c.body.messages[0].content, /структура, статусы и сроки/); assert.match(c.body.messages[0].content, /Узел 1\.1/);
const audit = () => rows("select detail from board_audit_log where profile_id=$1 and type='ai_content' order by at", [u.id]);
assert.equal((await audit()).length, 0, 'без содержимого в журнал не пишем');
await forget(); await d.tap('ai-allow'); await ask('А теперь?'); [c] = await calls(); assert.match(c.body.messages[0].content, /Тайный узел/); assert.equal((await audit()).length, 1);
// Отозвали разрешение: ни тексты, ни ответы по ним больше не уходят.
await forget(); await d.tap('ai-allow'); await ask('Ещё вопрос'); [c] = await calls(); assert(!/Тайный|А теперь\?.*Помню/.test(JSON.stringify(c))); assert.equal(c.body.messages.filter((m) => m.role === 'assistant').length, 1);
await d.tap('ai-allow'); await d.press('Закрыть ассистента');
// Разрешение не переходит на другую карту.
await d.home(); await d.create('Вторая карта'); await d.tap('ai-chat-open'); assert.equal(await d.page.$eval('[data-testid="ai-allow"]', (e) => e.checked), false);
await finish('без разрешения уходят только структура, статусы и сроки; разрешение отдельное для каждой карты', done);
