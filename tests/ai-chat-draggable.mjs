// 8.09 П4. Окно чата перетаскивается за шапку и не прилипает к правому краю; позиция сохраняется после закрытия и открытия.
import { assert, done, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'dragchat'), d = await device();
await d.login(u); await d.create('Перетаскивание'); await pause(1500);
await d.tap('ai-chat-open'); await d.tid('ai-chat');
const width = await d.page.evaluate(() => innerWidth);
assert.ok(width >= 768, `тест на широком экране: ${width}`);

const handle = await d.page.$eval('[data-testid="ai-chat-handle"]', (h) => { const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2 - 60, y: r.top + r.height / 2 }; });
const start = await d.page.$eval('[data-testid="ai-chat"]', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top }; });
await d.page.mouse.move(handle.x, handle.y); await d.page.mouse.down();
for (let i = 1; i <= 10; i += 1) { await d.page.mouse.move(handle.x - 20 * i, handle.y + 12 * i); await pause(20); }
await d.page.mouse.up(); await pause(200);
const moved = await d.page.$eval('[data-testid="ai-chat"]', (e) => { const r = e.getBoundingClientRect(); return { pos: e.dataset.pos, r: { left: r.left, top: r.top, right: r.right } }; });
assert.ok(moved.pos, 'позиция окна не записалась');
assert.ok(Math.abs(moved.r.left - (start.x - 200)) < 30 && Math.abs(moved.r.top - (start.y + 120)) < 30, `окно не переехало: ${moved.r.left},${moved.r.top} от ${start.x},${start.y}`);
assert.ok(moved.r.right < width - 40, 'окно прилипло к правому краю');

// Закрыли и открыли: позиция та же (сохранена в localStorage).
await d.press('Закрыть ассистента');
await d.tap('ai-chat-open'); await d.tid('ai-chat');
const again = await d.page.$eval('[data-testid="ai-chat"]', (e) => e.dataset.pos);
assert.equal(again, moved.pos, `позиция не сохранилась: ${again} ≠ ${moved.pos}`);

// Перезагрузка страницы тоже сохраняет позицию.
await d.reload(); await pause(800);
if (await d.page.$('[data-testid="start-screen"]')) await d.openCard('Перетаскивание');
await d.tap('ai-chat-open'); await d.tid('ai-chat');
assert.equal(await d.page.$eval('[data-testid="ai-chat"]', (e) => e.dataset.pos), moved.pos, 'после перезагрузки позиция потерялась');

await finish('окно чата перетаскивается за шапку, позиция сохраняется после закрытия и перезагрузки', done);
