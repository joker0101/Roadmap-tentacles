// 8.08 · 2.1. «Развить с ИИ» по узлам и картам: ИИ предлагает, человек правит превью и применяет. Без кнопки карта не меняется.
import { assert, calls, done, menu, nodes, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { NODES_PROMPT, parseNodes, parseIdeas, parseProject } = await import('../src/collab/ai-text.ts');
// Пустой и негодный ответ не превращаются в предложения.
assert.equal(parseNodes('{"nodes":[]}'), null); assert.equal(parseIdeas('{"ideas":["а"]}'), null);
assert.equal(parseProject('{"nodes":[{"id":"a","text":"Один"}]}'), null);
const u = await user(await owner(), 'aibuild'), d = await device(); await d.login(u); await d.create('Игра'); await pause(1500);
const count = () => d.page.$$eval('[data-layer="nodes"] > [data-node-id]', (a) => a.length);

// 1) Узлы: превью, правка текста, удаление одного узла, применение. Удалённый узел и его связи не создаются.
await menu(d, 'Этап 1', 'Создать как отдельные узлы');
await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'производство'); await d.tap('ai-build-run');
await d.tid('ai-build-preview');
assert.deepEqual(await d.page.$$eval('[data-testid="ai-build-item"] input', (a) => a.map((e) => e.value)), ['Концепт', 'Прототип', 'Арт', 'Звук', 'Плейтест'], 'превью показывает всё, что предложил ИИ');
const [c] = await calls(); assert.equal(c.body.system, NODES_PROMPT, 'промпт берётся из ai-text.ts');
assert.equal(await d.page.$$eval('[data-testid="ai-build-link"]', (a) => a.length), 3, 'связи видны в превью');
await d.page.evaluate(() => document.querySelectorAll('[data-testid="ai-build-remove"]')[2].click()); // убрать «Арт»
await d.type('[data-testid="ai-build-item"] input', 'Концепт игры');
const before = await count();
await d.press('Применить', '[data-testid="ai-build-dialog"]');
await d.wait(() => !document.querySelector('[data-testid="ai-build-dialog"]'));
const names = await nodes(d);
assert.ok(names.includes('Концепт игры'), 'правка текста применилась');
assert.ok(!names.includes('Арт'), 'удалённый в превью узел не создан');
assert.ok(names.includes('Плейтест') && names.includes('Звук'), 'остальные узлы созданы');
assert.equal(await count(), before + 4, 'создано ровно четыре узла');
await d.openNode('Концепт игры');
assert.ok((await d.page.$$eval('[data-testid="task-item"] textarea', (a) => a.map((e) => e.value))).includes('Описать механику'), 'задачи из предложения попали в узел');

// 2) Отмена ничего не меняет.
await menu(d, 'Этап 1', 'Мозговой штурм'); await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'реклама'); await d.tap('ai-build-run');
await d.tid('ai-build-list'); const beforeCancel = await count();
await d.press('Отменить', '[data-testid="ai-build-dialog"]');
assert.equal(await count(), beforeCancel, 'отмена не меняет карту');

// 3) Мозговой штурм: отмечаем две идеи и добавляем.
await menu(d, 'Этап 1', 'Мозговой штурм'); await d.type('[data-testid="ai-build-input"]', 'реклама'); await d.tap('ai-build-run');
await d.tid('ai-build-list');
await d.page.$$eval('[data-testid="ai-build-idea"]', (a) => { a[0].click(); a[3].click(); });
await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-apply"]').click());
await d.wait(() => !document.querySelector('[data-testid="ai-build-dialog"]'));
await d.has('Приз за первый отзыв'); await d.has('Видео-обзор за минуту');

// 4) Проект с ИИ — новая карта. Согласие действует отдельно для каждой функции.
await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control');
await d.tid('command-palette'); await d.page.keyboard.type('GDD с ИИ'); await d.page.keyboard.press('Enter');
await d.tid('ai-build-dialog');
assert.equal(await d.page.$eval('[data-testid="ai-build-run"]', (b) => b.disabled), true, 'GDD без своего согласия не запускается');
await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'RPG про космических пиратов'); await d.tap('ai-build-run');
await d.tid('ai-build-preview');
await d.press('Применить', '[data-testid="ai-build-dialog"]');
await d.wait(() => document.title.startsWith('GDD:'));
await d.onMap('Механики'); await d.onMap('Монетизация');
await finish('Функции 2.1: превью, правка, отмена, мозговой штурм, GDD в новой карте и отдельное согласие по функции', done);
