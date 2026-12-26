// 8.08 · 2.3.1. «Развить с ИИ» — дерево подзадач. Пункта «Авто-декомпозиция» и переключателя режимов больше нет.
import { assert, calls, done, menu, nodes, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { parseTree, treePrompt } = await import('../src/collab/ai-text.ts');

// Разбор: JSON в обёртке, ссылки по id, цикл не зависает и не теряет узлы, мусор — null.
const g = parseTree('Вот: ```json\n{"nodes":[{"id":"a","text":"Корень","children":["b"]},{"id":"b","text":"Ветка","children":[]}],"links":[{"from":"a","to":"b"}]}\n``` готово');
assert.equal(g.roots.length, 1); assert.equal(g.roots[0].children.length, 1); assert.equal(g.links.length, 1);
const cyc = parseTree('{"nodes":[{"id":"a","text":"А","children":["b"]},{"id":"b","text":"Б","children":["a"]}],"links":[]}');
assert.ok(cyc && cyc.roots.length >= 1, 'цикл не зависает и узлы не теряются');
assert.equal(parseTree('{"nodes":[]}'), null); assert.equal(parseTree('нет'), null);
assert.match(treePrompt('Сделать сайт'), /Разбей задачу "Сделать сайт" на дерево подзадач глубиной 2-3/);

const u = await user(await owner(), 'aitree'), d = await device(); await d.login(u); await d.create('Игра'); await pause(1500);
await d.editNode('Этап 1', 'Сделать сайт');
const ring = (text) => d.page.evaluate((t) => { const g = [...document.querySelectorAll('[data-node-id]')].find((x) => x.dataset.nodeText === t); return g?.querySelector('[data-ring]')?.dataset.ring ?? null; }, text);
const items = () => d.page.$$eval('[data-testid="ai-build-item"]', (a) => a.length);

// Меню: нет дублей, есть «Развить с ИИ» и описание.
const at = await d.selectNode('Сделать сайт'); await d.page.mouse.click(at.x, at.y, { button: 'right' }); await pause(250);
const menuText = await d.page.evaluate(() => document.body.innerText);
assert.ok(!menuText.includes('Авто-декомпозиция'), 'пункта «Авто-декомпозиция» нет');
assert.ok(!menuText.includes('Создать как отдельные узлы'), 'пункта «Создать как отдельные узлы» нет');
assert.ok(menuText.includes('🧠 Развить с ИИ') && menuText.includes('Описание и задачи с ИИ'), 'нужные пункты на месте');
await d.page.keyboard.press('Escape');

// Превью дерева: вложенность видна, без согласия не запускается, отмена не меняет карту.
const before = await nodes(d);
await menu(d, 'Сделать сайт', '🧠 Развить с ИИ'); await d.tid('ai-build-dialog');
assert.equal(await d.page.$eval('[data-testid="ai-build-run"]', (b) => b.disabled), true, 'без согласия кнопка выключена');
await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'упор на бюджет'); await d.tap('ai-build-run');
await d.tid('ai-build-preview');
const [c] = await calls();
// 8.09 П3: промпт дерева несёт текст узла и его контекст (родитель и т.д.).
assert.match(c.body.system, /Разбей задачу "Сделать сайт" на дерево подзадач/, 'промпт дерева с текстом узла');
assert.match(c.body.system, /Контекст узла[\s\S]*Родитель: Игра/, 'в промпте есть контекст узла');
assert.match(c.body.prompt, /упор на бюджет/);
assert.equal(await items(), 6, 'в превью все 6 узлов дерева');
assert.equal(await d.page.$$eval('[data-testid="ai-build-item"] [data-testid="ai-build-item"]', (a) => a.length), 3, 'вложенность видна: 3 узла на втором уровне');
assert.equal(await d.page.$$eval('[data-testid="ai-build-link"]', (a) => a.length), 2, 'связи между узлами видны');
await d.press('Отменить', '[data-testid="ai-build-dialog"]');
assert.deepEqual(await nodes(d), before, 'отмена не меняет карту');

// Применение: дети текущего узла, узел не удалён и не перезаписан.
await menu(d, 'Сделать сайт', '🧠 Развить с ИИ'); await d.tid('ai-build-dialog');
await d.type('[data-testid="ai-build-input"]', 'упор на бюджет'); await d.tap('ai-build-run'); await d.tid('ai-build-preview');
await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-apply"]').click());
await d.wait(() => !document.querySelector('[data-testid="ai-build-dialog"]'));
const after = await nodes(d);
for (const n of ['Дизайн', 'Макеты экранов', 'Иконки', 'Разработка', 'Вёрстка', 'Запуск']) assert.ok(after.includes(n), `«${n}» создан`);
assert.equal(after.filter((n) => n === 'Сделать сайт').length, 1, 'текущий узел на месте, не перезаписан');

// Кольца по правилу 8.07: у родителя своих задач нет → считаются прямые дочерние; у узла со своими задачами — свои.
assert.equal(await ring('Сделать сайт'), '0/3', 'родитель: прямые дочерние');
assert.equal(await ring('Дизайн'), '0/1', 'у «Дизайн» есть своя задача — кольцо по ней');
// Прогресс пересчитывается: закрываем «Запуск» → родитель 1/3.
await d.openNode('Запуск');
await d.page.evaluate(() => document.querySelector('[data-testid="task-item"] input[type="checkbox"]').click());
await pause(300);
assert.equal(await ring('Сделать сайт'), '1/3', 'прогресс родителя обновлён после закрытия подзадачи');

// Негодный ответ: понятная ошибка, ничего не создаётся.
await menu(d, 'Сделать сайт', '🧠 Развить с ИИ'); await d.tid('ai-build-dialog');
await ollama({ mode: 'bad' }); await d.tap('ai-build-run'); await d.has('ИИ ответил не по форме'); await ollama({ mode: 'normal' });
await d.press('Закрыть', '[data-testid="ai-build-dialog"]');

// «Описание и задачи с ИИ» — прежние режимы, без вкладки развития.
await menu(d, 'Сделать сайт', 'Описание и задачи с ИИ'); await d.tid('ai-dialog');
assert.deepEqual(await d.page.$$eval('[data-testid^="ai-mode-"]', (a) => a.map((e) => e.dataset.testid)), ['ai-mode-describe', 'ai-mode-tasks'], 'только описание и задачи');
await d.tap('ai-allow'); await d.tap('ai-generate'); await d.has('Блок собирает показания датчиков.'); await d.press('Добавить в описание');
await d.tap('ai-mode-tasks'); await d.type('[data-testid="ai-dialog"] textarea', 'Надо купить датчик и проверить плату'); await d.tap('ai-generate'); await d.has('Купить датчик');
await d.press('Добавить задачи'); await d.press('Готово', '[data-testid="ai-dialog"]');
await d.openNode('Сделать сайт');
const tasks = await d.page.$$eval('[data-testid="task-item"] textarea', (a) => a.map((e) => e.value));
assert.ok(tasks.includes('Купить датчик'), 'задачи из текста добавлены в узел');

await finish('Развить с ИИ строит дерево: превью, отмена, применение к узлу, кольца и прогресс по 8.07; дублей меню нет', done);
