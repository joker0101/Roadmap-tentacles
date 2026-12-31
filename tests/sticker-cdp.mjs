// 8.2.6 §8 · CDP: стикер штурма. Создаётся из отмеченных идей (один узел kind:'sticker', список не склеен в text),
// перетаскивается, удаляется с тостом и отменяется Ctrl+Z.
import { assert, menu, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'sticker'), d = await device();
await d.login(u); await d.create('Стикер'); await pause(1500);
const page = d.page;
const stickers = () => page.$$eval('[data-sticker-items]', (a) => a.map((e) => ({ n: +e.dataset.stickerItems, title: e.querySelector('title')?.textContent ?? '' })));
const nodeTexts = () => page.$$eval('[data-layer="nodes"] > [data-node-id]', (a) => a.map((g) => g.dataset.nodeText));
const chord = async (code) => { await page.keyboard.down('Control'); await page.keyboard.press(code); await page.keyboard.up('Control'); await pause(500); };

// 1) Штурм: отмечаем две идеи → стикер из них.
await menu(d, 'Этап 1', 'Мозговой штурм'); await d.tap('ai-allow');
await d.type('[data-testid="ai-build-input"]', 'реклама'); await d.tap('ai-build-run');
await d.tid('ai-build-list');
await page.$$eval('[data-testid="ai-build-idea"]', (a) => { a[0].click(); a[3].click(); });
const picked = await page.$$eval('[data-testid="ai-build-idea"]', (a) => a.filter((x) => x.checked).length);
assert.equal(picked, 2, 'отмечены две идеи');
await page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-build-sticker"]')].find((b) => b.innerText.includes('Создать стикер с предложениями')).click());
await d.wait(() => !document.querySelector('[data-testid="ai-build-dialog"]'));
await d.has('Стикер создан: 2 предложений');

const s = await stickers();
assert.equal(s.length, 1, 'один стикер на карте');
assert.equal(s[0].n, 2, 'в стикере только отмеченные идеи');
assert.ok(!(await nodeTexts()).some((t) => t.includes('\n')), 'текст узла не склеен');
assert.ok((await nodeTexts()).includes('Стикер · 2'), 'подпись узла — краткая');

// 2) Драг: стикер перемещается (узел — обычный, перетаскиваемый).
const pos = () => page.evaluate(() => { const g = document.querySelector('[data-sticker-items]').closest('[data-node-id]'); return { x: +g.dataset.nodeX, y: +g.dataset.nodeY, id: g.dataset.nodeId }; });
const before = await pos();
const box = await page.evaluate((id) => { const r = document.querySelector(`[data-node-id="${id}"] rect`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, before.id);
await page.mouse.move(box.x, box.y); await page.mouse.down();
for (let i = 1; i <= 20; i += 1) { await page.mouse.move(box.x + i * 8, box.y + i * 4); await pause(16); }
await page.mouse.up(); await pause(900);
const after = await pos();
assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 40, `стикер перетащен: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);

// 3) Удаление с тостом и отмена Ctrl+Z.
await d.selectNode('Стикер · 2'); await page.keyboard.press('Delete'); await pause(400);
await d.has('Отменить');
assert.equal((await stickers()).length, 0, 'стикер удалён');
await chord('KeyZ');
assert.equal((await stickers()).length, 1, 'Ctrl+Z возвращает стикер');

await finish('стикер: создание из отмеченных, список не склеен, драг, удаление с тостом, Ctrl+Z');
