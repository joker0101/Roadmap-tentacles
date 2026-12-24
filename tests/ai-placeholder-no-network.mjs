// 8.06 · 2.3. Заготовка ИИ: есть в меню узла и в карточке, ничего не отправляет.
import { assert, done, owner, user } from './lib-805.mjs';
import { readFileSync } from 'node:fs';
import { device, finish, pause } from './lib-browser.mjs';
assert(!/fetch\(|api[(<]|sendJson|WebSocket|XMLHttp|sendBeacon/.test(readFileSync(new URL('../src/legacy/components/AiAssist.tsx', import.meta.url), 'utf8')), 'в коде окна нет обращений к сети');
const u = await user(await owner(), 'ai'), d = await device(); await d.create('ИИ'); 
const at = await d.selectNode('Этап 1'); await d.page.mouse.click(at.x, at.y, { button: 'right' }); await pause(200);
const sent = []; d.page.on('request', (r) => { if (r.method() !== 'GET' || /ai|openai|gpt/i.test(new URL(r.url()).pathname) || new URL(r.url()).host !== new URL(d.page.url()).host) sent.push(r.url()); });
await d.press('🧠 Развить с ИИ'); await d.tid('ai-dialog');
const check = async () => { await d.type('[data-testid="ai-dialog"] textarea', 'Секретный промпт'); for (const t of ['Разбить на подзадачи', 'Предложить сроки', 'Найти риски', 'Альтернативные варианты']) await d.has(t); await d.has('ИИ будет подключён на следующем этапе');
  assert.equal(await d.page.$eval('[data-testid="ai-allow"]', (e) => e.checked), false, 'разрешение по умолчанию выключено'); assert.equal(await d.page.$eval('[data-testid="ai-generate"]', (e) => e.disabled), true);
  await d.tap('ai-allow'); await d.page.evaluate(() => document.querySelector('[data-testid="ai-generate"]').click()); await pause(1200); await d.press('Закрыть', '[data-testid="ai-dialog"]'); };
await check(); await d.openNode('Этап 1'); await d.press('🧠 Развить с ИИ'); await check(); assert.deepEqual(sent, []); assert(u);
await finish('окно ИИ открывается из меню и карточки узла, запросов в сеть нет', done);
