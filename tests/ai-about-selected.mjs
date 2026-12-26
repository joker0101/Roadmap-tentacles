// 8.09 П4. «О выбранном»: при выделенном узле контекст сужается до него (дети, задачи, родитель, связи); без выделения — вся карта.
import { assert, calls, done, ollama, owner, randomUUID, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

await ollama({ down: false, mode: 'normal', delay: 0 });
const nodes = {
  r: { id: 'r', parentId: null, text: 'Проект', children: ['n', 'x'], status: 'none' },
  n: { id: 'n', parentId: 'r', text: 'Навигация RTG', children: ['c1'], status: 'in_progress', note: 'Радиоизотопный генератор', tasks: [{ id: 't1', text: 'Расчёт мощности изотопа', done: false }] },
  c1: { id: 'c1', parentId: 'n', text: 'Изотоп Pu-238', children: [], status: 'todo' },
  x: { id: 'x', parentId: 'r', text: 'Другая ветка бюджета', children: [], status: 'none' },
};
const u = await user(await owner(), 'aboutsel'), d = await device();
await d.login(u);
await u.go('import', { maps: [{ id: randomUUID(), title: 'О выбранном', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });
await pause(800);
await d.openCard('О выбранном'); await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

// Без выделения: переключателя нет, контекст — вся карта.
await d.press('Закрыть ассистента').catch(() => {});
await d.page.evaluate(() => { document.activeElement?.blur?.(); });
await d.tap('ai-chat-open');
// Тексты карты уходят модели только с согласием: даём его, иначе сравнивать контексты нечего.
await d.tap('ai-allow');
assert.ok(!(await d.page.$('[data-testid="ai-about-selected"]')), 'переключатель без выделения не нужен');
await d.type('[data-testid="ai-chat"] form textarea', 'Что делать?'); await d.page.keyboard.press('Enter');
await d.page.waitForFunction(() => document.querySelector('[data-testid="ai-assistant"]') && !document.querySelector('[data-testid="ai-live"]'), { polling: 200, timeout: 20000 });
const whole = (await calls()).at(-1).body.messages[0].content;
assert.match(whole, /Другая ветка бюджета/, 'без выделения в контексте нет всей карты');

// Выделяем «Навигация RTG», включаем «О выбранном», спрашиваем. Согласие уже выдано выше (повторный клик его выключил бы).
await d.press('Закрыть ассистента');
await d.selectNode('Навигация RTG');
await d.tap('ai-chat-open');
await d.tid('ai-about-selected');
await d.page.evaluate(() => document.querySelector('[data-testid="ai-about-selected"]').click());
assert.equal(await d.page.$eval('[data-testid="ai-about-selected"]', (b) => b.getAttribute('aria-pressed')), 'true');
await d.type('[data-testid="ai-chat"] form textarea', 'Что делать?'); await d.page.keyboard.press('Enter');
await d.page.waitForFunction(() => document.querySelectorAll('[data-testid="ai-assistant"]').length >= 2 && !document.querySelector('[data-testid="ai-live"]'), { polling: 200, timeout: 20000 });
const narrow = (await calls()).at(-1).body.messages[0].content;
assert.match(narrow, /Вопрос о выбранном узле/, 'контекст не сужен до узла');
assert.match(narrow, /Изотоп Pu-238/, 'в контексте нет детей выбранного узла');
assert.match(narrow, /Расчёт мощности изотопа/, 'в контексте нет задач выбранного узла');
assert.match(narrow, /Родитель: Проект/, 'в контексте нет родителя');
assert.ok(!/Другая ветка бюджета/.test(narrow), 'в сужённом контексте есть другая ветка карты');
const reply = await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"]')].at(-1).innerText);
assert.match(reply, /RTG/, `ответ не про RTG: ${reply.slice(0, 120)}`);

await finish('«О выбранном» сужает контекст до узла с детьми, задачами и родителем; без выделения — вся карта', done);
