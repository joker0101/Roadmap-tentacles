// 8.08 · 2.1 / 2.3.3. Общее окно «ИИ предлагает — человек применяет»: отмена, мозговой штурм, GDD в новой карте, согласие по функции.
import { assert, calls, done, menu, nodes, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { parseIdeas, parseProject } = await import('../src/collab/ai-text.ts');
assert.equal(parseIdeas('{"ideas":["а"]}'), null);
assert.equal(parseProject('{"nodes":[{"id":"a","text":"Один"}]}'), null);
const u = await user(await owner(), 'aibuild'), d = await device(); await d.login(u); await d.create('Игра'); await pause(1500);
const count = () => d.page.$$eval('[data-layer="nodes"] > [data-node-id]', (a) => a.length);

// 1) Отмена ничего не меняет.
await menu(d, 'Этап 1', 'Мозговой штурм'); await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'реклама'); await d.tap('ai-build-run');
await d.tid('ai-build-list'); const beforeCancel = await count();
await d.press('Отменить', '[data-testid="ai-build-dialog"]');
assert.equal(await count(), beforeCancel, 'отмена не меняет карту');

// 2) Мозговой штурм: отмечаем две идеи и добавляем.
await menu(d, 'Этап 1', 'Мозговой штурм'); await d.type('[data-testid="ai-build-input"]', 'реклама'); await d.tap('ai-build-run');
await d.tid('ai-build-list');
await d.page.$$eval('[data-testid="ai-build-idea"]', (a) => { a[0].click(); a[3].click(); });
await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-apply"]').click());
await d.wait(() => !document.querySelector('[data-testid="ai-build-dialog"]'));
// 2.3.3: по умолчанию идеи становятся задачами узла, неотмеченные не добавляются.
await d.openNode('Этап 1');
const taskTexts = () => d.page.$$eval('[data-testid="task-item"] textarea', (a) => a.map((e) => e.value));
const got = await taskTexts();
assert.ok(got.includes('Приз за первый отзыв') && got.includes('Видео-обзор за минуту'), 'отмеченные идеи — задачи узла');
assert.equal(got.includes('Скидка для друзей'), false, 'неотмеченная идея не добавлена');
assert.equal((await nodes(d)).includes('Приз за первый отзыв'), false, 'по умолчанию идеи не становятся узлами');
// Переключатель «Как ветки (узлы)» — те же идеи создают дочерние узлы.
await menu(d, 'Этап 1', 'Мозговой штурм'); await d.type('[data-testid="ai-build-input"]', 'реклама'); await d.tap('ai-build-run');
await d.tid('ai-build-list'); await d.tap('ai-build-as-nodes');
await d.page.$$eval('[data-testid="ai-build-idea"]', (a) => a[1].click());
await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-apply"]').click());
await d.wait(() => !document.querySelector('[data-testid="ai-build-dialog"]'));
assert.ok((await nodes(d)).includes('Письмо с кейсом'), 'ветка создана узлом');

// 3) GDD в новой карте: согласие отдельное для каждой функции.
await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control');
await d.tid('command-palette'); await d.page.keyboard.type('GDD с ИИ'); await d.page.keyboard.press('Enter');
await d.tid('ai-build-dialog');
assert.equal(await d.page.$eval('[data-testid="ai-build-run"]', (b) => b.disabled), true, 'GDD без своего согласия не запускается');
await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'RPG про космических пиратов'); await d.tap('ai-build-run');
await d.tid('ai-build-preview');
await d.press('Применить', '[data-testid="ai-build-dialog"]');
await d.wait(() => document.title.startsWith('GDD:'));
await d.onMap('Механики'); await d.onMap('Монетизация');
await finish('Функции 2.1 и 2.3.3: отмена, идеи задачами или ветками, GDD в новой карте и отдельное согласие', done);
