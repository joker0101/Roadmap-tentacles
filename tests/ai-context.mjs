// 8.09 П3. Контекст узла в промптах ИИ: «Развить с ИИ» и «Описание и задачи» получают детей, задачи, описание,
// родителя и связи; без согласия тексты скрыты. Тест связности: на узле «Навигация RTG» подзадачи про RTG и изотоп.
import { assert, calls, done, menu, ollama, owner, randomUUID, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { nodeContext, treePrompt } = await import('../src/collab/ai-text.ts');

// Карта: корень → «Навигация RTG» (описание, задачи) → дети и связь.
const nodes = {
  r: { id: 'r', parentId: null, text: 'Проект', children: ['n'], status: 'none' },
  n: { id: 'n', parentId: 'r', text: 'Навигация RTG', children: ['c1', 'c2'], status: 'in_progress', note: 'Радиоизотопный генератор для навигации аппарата', tasks: [{ id: 't1', text: 'Расчёт мощности изотопа', done: false }, { id: 't2', text: 'Схема питания', done: true }] },
  c1: { id: 'c1', parentId: 'n', text: 'Изотоп Pu-238', children: [], status: 'todo' },
  c2: { id: 'c2', parentId: 'n', text: 'Корпус термоизоляции', children: [], status: 'none' },
};
const map = { id: randomUUID(), title: 'Контекст RTG', rootId: 'r', layout: 'balanced', links: [{ id: 'l1', fromId: 'n', toId: 'c2', label: 'защищает' }], updatedAt: new Date().toISOString(), nodes };

// 1. Юнит: контекст узла с согласием и без него.
const withConsent = nodeContext({ nodes, links: map.links }, 'n', true);
assert.match(withConsent, /Навигация RTG/); assert.match(withConsent, /Изотоп Pu-238/); assert.match(withConsent, /Расчёт мощности изотопа/);
assert.match(withConsent, /Родитель: Проект/); assert.match(withConsent, /Описание: Радиоизотопный/); assert.match(withConsent, /защищает: Корпус термоизоляции/);
const noConsent = nodeContext({ nodes, links: map.links }, 'n', false);
assert.ok(!/RTG|Изотоп|Расчёт|Корпус|Радиоизотоп|Проект/.test(noConsent), `без согласия тексты утекли:\n${noConsent}`);
assert.match(noConsent, /Задач: 2, сделано 1/); assert.match(noConsent, /Дочерних узлов: 2/);
assert.match(treePrompt('Навигация RTG', withConsent), /Контекст узла[\s\S]*Изотоп Pu-238/);
assert.ok(!/Контекст узла/.test(treePrompt('Навигация RTG')), 'без контекста промпт прежний');

// 2. Браузер: «Развить с ИИ» на «Навигация RTG» → промпт несёт контекст, превью — подзадачи про RTG и изотоп.
await ollama({ down: false, mode: 'normal', delay: 0 });
const u = await user(await owner(), 'aictx'), d = await device();
await d.login(u);
await u.go('import', { maps: [map] });
await pause(800);
await d.openCard('Контекст RTG'); await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

await menu(d, 'Навигация RTG', '🧠 Развить с ИИ'); await d.tid('ai-build-dialog');
await d.tap('ai-allow');
await d.tap('ai-build-run');
await d.tid('ai-build-preview');
const tree = (await calls()).find((c) => /Разбей задачу/.test(c.body.system ?? ''));
assert.ok(tree, 'запрос дерева не ушёл');
assert.match(tree.body.system, /Контекст узла/, 'в промпте нет контекста узла');
assert.match(tree.body.system, /Изотоп Pu-238/, 'в промпте нет детей узла');
assert.match(tree.body.system, /Расчёт мощности изотопа/, 'в промпте нет задач узла');
const preview = await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-preview"]')?.innerText ?? '');
assert.match(preview, /RTG/, `в превью нет RTG: ${preview.slice(0, 200)}`);
assert.match(preview, /изотоп/i, `в превью нет изотопа: ${preview.slice(0, 200)}`);
await d.press('Отменить', '[data-testid="ai-build-dialog"]');

// 3. «Описание и задачи с ИИ»: задачи из текста получают контекст узла в системном промпте.
await menu(d, 'Навигация RTG', 'Описание и задачи с ИИ'); await d.tid('ai-dialog');
await d.tap('ai-allow');
await d.tap('ai-mode-tasks');
await d.type('[data-testid="ai-dialog"] textarea', 'Купить датчик и проверить плату');
await d.tap('ai-generate');
await d.page.waitForFunction(() => document.querySelector('[data-testid="ai-dialog"]')?.innerText.includes('Купить датчик'), { polling: 200, timeout: 20000 }).catch(() => {});
const tasksCall = (await calls()).reverse().find((c) => /Извлеки из текста/.test(c.body.system ?? ''));
assert.ok(tasksCall, 'запрос задач не ушёл');
assert.match(tasksCall.body.system, /Контекст узла[\s\S]*Навигация RTG/, 'в промпте задач нет контекста');
assert.ok(!/Купить датчик/.test(tasksCall.body.system), 'текст для задач попал в системный промпт');

await finish('контекст узла в промптах: с согласием — дети, задачи, описание, родитель, связи; без — только структура; «Развить с ИИ» даёт подзадачи про RTG', done);
