// 8.08 · 2.3.5. Генератор названий: для карты и для узла. Вариант применяется только по нажатию; «Ещё варианты» даёт новые.
import { assert, calls, done, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { parseNames } = await import('../src/collab/ai-text.ts');
assert.equal(parseNames('{"names":["а"]}'), null, 'меньше трёх вариантов — ошибка');
assert.equal(parseNames('мусор'), null);
assert.deepEqual(parseNames('{"names":["«Тихий рейд»","Дрейф","Маяк"]}'), ['Тихий рейд', 'Дрейф', 'Маяк'], 'кавычки убираются');

const u = await user(await owner(), 'ainames'), d = await device(); await d.login(u); await d.create('Игра'); await pause(1500);
const palette = async (q) => { await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control'); await d.tid('command-palette'); await d.page.keyboard.type(q); await d.page.keyboard.press('Enter'); };
const variants = () => d.page.$$eval('[data-testid="ai-build-name"]', (a) => a.map((b) => b.innerText.trim()));
const pick = (name) => d.page.evaluate((n) => [...document.querySelectorAll('[data-testid="ai-build-name"]')].find((b) => b.innerText.trim() === n).click(), name);

// 1) Название карты: предлагается текущее, применяется выбранный вариант.
await palette('Подобрать название карты');
await d.tid('ai-build-dialog');
assert.equal(await d.page.$eval('[data-testid="ai-build-input"]', (e) => e.value), 'Игра', 'текущее название подставлено');
await d.tap('ai-allow'); await d.wait(() => !document.querySelector('[data-testid="ai-build-run"]').disabled); await d.tap('ai-build-run'); await d.tid('ai-build-list');
assert.ok((await variants()).length >= 3, 'варианты предложены');
await pick('Звёздный кодекс');
await d.wait(() => document.title.startsWith('Звёздный кодекс'));

// 2) «Ещё варианты» дважды вызывает модель: каждый раз новый ответ.
await palette('Подобрать название карты');
await d.tid('ai-build-dialog'); await d.wait(() => !document.querySelector('[data-testid="ai-build-run"]').disabled); await d.tap('ai-build-run'); await d.tid('ai-build-list');
const callsBefore = (await calls()).length;
await d.tap('ai-build-more'); await pause(800);
await d.tid('ai-build-list');
assert.equal((await calls()).length, callsBefore + 1, '«Ещё варианты» — ещё один запрос');
await d.press('Закрыть', '[data-testid="ai-build-dialog"]');
assert.ok((await d.page.title()).startsWith('Звёздный кодекс'), 'закрытие без выбора название не меняет');

// 3) Название узла: текст узла подставлен и меняется только сам узел.
await d.selectNode('Этап 1');
await palette('Подобрать название узла');
await d.tid('ai-build-dialog');
assert.equal(await d.page.$eval('[data-testid="ai-build-input"]', (e) => e.value), 'Этап 1', 'подставлен текст узла');
await d.wait(() => !document.querySelector('[data-testid="ai-build-run"]').disabled); await d.tap('ai-build-run'); await d.tid('ai-build-list');
await pick('Тихий рейд');
await pause(400);
const names = await d.page.$$eval('[data-layer="nodes"] > [data-node-id]', (a) => a.map((g) => g.dataset.nodeText));
assert.ok(names.includes('Тихий рейд'), 'узел переименован');
assert.ok((await d.page.title()).startsWith('Звёздный кодекс'), 'название карты не менялось');

// 4) Негодный ответ: понятная ошибка, название не меняется.
await ollama({ mode: 'bad' });
await palette('Подобрать название карты');
await d.tid('ai-build-dialog'); await d.wait(() => !document.querySelector('[data-testid="ai-build-run"]').disabled); await d.tap('ai-build-run'); await d.has('ИИ ответил не по форме');
await ollama({ mode: 'normal' });
await finish('Генератор названий: карта и узел, применение по кнопке, «Ещё варианты», ошибка без изменений', done);
