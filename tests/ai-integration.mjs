// 8.08 · 2.4. Интеграция ИИ-функций: все доступны из Ctrl+K, у каждой своё согласие, ничего не меняется без применения,
// каждое обращение попадает в журнал без текста, без Ollama функции честно показывают, что ИИ недоступен.
import { assert, done, nodes, ollama, owner, rows, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'aiint'), d = await device(); await d.login(u); await d.create('Интеграция'); await pause(1500);
await d.selectNode('Этап 1');
const palette = async (q) => { await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control'); await d.tid('command-palette'); await d.page.keyboard.type(q); await d.page.keyboard.press('Enter'); };
const titles = async () => { await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control'); await d.tid('command-palette'); const t = await d.page.$$eval('[data-testid="palette-item"]', (a) => a.map((x) => x.innerText.split('\n')[0])); await d.page.keyboard.press('Escape'); return t; };

// 1) Все функции в одном месте — палитра Ctrl+K.
const all = await titles();
for (const t of ['Развить с ИИ', 'Описание и задачи с ИИ', 'Мозговой штурм с ИИ', 'Подобрать название карты с ИИ', 'Подобрать название узла с ИИ', 'Проект с ИИ (новая карта)', 'GDD с ИИ (новая карта)', 'Протокол встречи с ИИ'])
  assert.ok(all.some((x) => x.includes(t)), `в Ctrl+K есть «${t}»`);

// 2) Каждая функция: без своего согласия не запускается; запуск даёт превью; закрытие ничего не меняет.
const cases = [
  ['Мозговой штурм с ИИ', true],
  ['Подбор названия карты', false],
  ['Проект с ИИ (новая карта)', true],
  ['GDD с ИИ (новая карта)', true],
  ['Протокол встречи с ИИ', true],
];
// 8.10: «Развить с ИИ» — авто-режим: без окна; без согласия только запрос разрешения, затем ИИ сам добавляет ветки.
await palette('Развить с ИИ'); await d.tid('ai-auto-card');
assert.equal(await d.page.$('[data-testid="ai-build-dialog"]'), null, 'окна «Развить с ИИ» нет');
await d.tap('ai-auto-allow');
await d.wait(() => !document.querySelector('[data-testid="ai-auto-card"]'));
const before = await nodes(d), titleBefore = await d.page.title();
for (const [name, needText] of cases) {
  await palette(name.replace('Подбор названия карты', 'Подобрать название карты с ИИ')); await d.tid('ai-build-dialog');
  assert.equal(await d.page.$eval('[data-testid="ai-build-run"]', (b) => b.disabled), true, `«${name}»: без согласия не запускается`);
  await d.tap('ai-allow');
  if (needText) await d.type('[data-testid="ai-build-input"]', `проверка: ${name}`);
  await d.wait(() => !document.querySelector('[data-testid="ai-build-run"]').disabled);
  await d.tap('ai-build-run');
  await d.wait(() => document.querySelector('[data-testid="ai-build-preview"]') || document.querySelector('[data-testid="ai-build-list"]'));
  await d.press('Закрыть', '[data-testid="ai-build-dialog"]');
  await pause(200);
}
assert.deepEqual(await nodes(d), before, 'закрытие превью ничего не меняет в узлах');
assert.equal(await d.page.title(), titleBefore, 'и название карты не меняется');

// 3) Журнал: каждое обращение с содержимым записано по виду операции, текста нет.
const audit = (await rows("select detail from board_audit_log where profile_id=$1 and type='ai_content' order by at", [u.id])).map((r) => r.detail).join('\n');
for (const label of ['развитие узла', 'мозговой штурм', 'подбор названия', 'проект с ИИ', 'GDD', 'протокол встречи'])
  assert.ok(audit.includes(label), `в журнале есть вид «${label}»`);
assert.ok(!audit.includes('проверка:'), 'текста запросов в журнале нет');

// 4) Без Ollama функции честно показывают, что ИИ недоступен, и кнопка выключена.
await ollama({ down: true });
// Статус ИИ читается при загрузке страницы (как в ollama-offline-fallback), поэтому перезагружаем.
await d.page.reload({ waitUntil: 'domcontentloaded' }); await pause(4200); await d.selectNode('Этап 1');
await palette('Мозговой штурм с ИИ'); await d.tid('ai-build-dialog'); await d.tid('ai-offline');
assert.equal(await d.page.$eval('[data-testid="ai-build-run"]', (b) => b.disabled), true, 'без Ollama запуск выключен');
await d.press('Закрыть', '[data-testid="ai-build-dialog"]');
await ollama({ down: false });

await finish('Все ИИ-функции в Ctrl+K; согласие отдельно; без применения карта не меняется; журнал без текста; без Ollama понятно', done);
