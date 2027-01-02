// 8.2.0 этап 3. Глубина в интерфейсе: «Добавить ветку» на узле 20-го уровня ничего не создаёт и говорит почему;
// карта глубиной 25, импортированная JSON-ом, открывается, редактируется и синхронизируется без баннера.
import { assert, done, nodes, owner, user } from './lib-ai.mjs';
import { randomUUID } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'depthui');
// Карта: корень (уровень 1) и цепочка «Ур k» (уровень k) или с префиксом.
const chainDoc = (title, levels, prefix = 'Ур') => {
  const id = randomUUID(), map = { r: { id: 'r', parentId: null, text: 'Корень', children: ['c2'], status: 'none' } };
  for (let k = 2; k <= levels; k += 1) {
    const parent = k === 2 ? 'r' : `c${k - 1}`;
    map[parent].children = [`c${k}`];
    map[`c${k}`] = { id: `c${k}`, parentId: parent, text: `${prefix} ${k}`, children: [], status: 'none' };
  }
  return { id, title, rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes: map };
};
const deep = (await u.go('import', { maps: [chainDoc('Глубина 25', 25, 'Глуб')] })).projects[0];
const cap = (await u.go('import', { maps: [chainDoc('Предел 20', 20)] })).projects[0];
assert.ok(deep && cap, 'карты импортированы');

// 1. Предел: «Ур 19» (уровень 19) создаёт ветку; «Ур 20» (уровень 20) — нет, с тостом.
const d = await device();
await d.login(u); await pause(1000); await d.openCard('Предел 20'); await pause(1500);
// «Добавить ветку»: выбираем узел кликом и жмём N (тот же handleAddChild, что и пункт меню).
const addBranch = async (text) => { const at = await d.selectNode(text); await pause(300); await d.page.mouse.click(at.x, at.y); await pause(300); await d.page.keyboard.press('KeyN'); await pause(900); };
const before = (await nodes(d)).length;
await addBranch('Ур 19');
const afterOk = (await nodes(d)).length;
assert.equal(afterOk, before + 1, `на 19-м уровне ветка создаётся: ${before} → ${afterOk}`);
await addBranch('Ур 20');
await d.has('Достигнут предел глубины: 20 уровней');
await pause(800);
const afterBlocked = (await nodes(d)).length;
assert.equal(afterBlocked, afterOk, `на 20-м уровне ничего не создаётся: ${afterOk} → ${afterBlocked}`);
console.log('LIMIT_LOG', JSON.stringify({ before, afterOk, afterBlocked, toast: 'Достигнут предел глубины: 20 уровней' }));

// 2. Карта глубиной 25 открывается и редактируется, синхронизация без баннера (отдельная сессия).
const dd = await device();
await dd.login(u); await pause(1000); await dd.openCard('Глубина 25'); await pause(1500);
assert.ok((await nodes(dd)).includes('Глуб 25'), 'узел 25-го уровня виден');
await dd.openNode('Глуб 25');
await dd.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await dd.type('input[aria-label="Новая задача"]', 'Задача на глубине 25'); await dd.page.keyboard.press('Enter');
await dd.page.waitForFunction(() => [...document.querySelectorAll('[data-testid="task-item"] textarea')].some((e) => e.value === 'Задача на глубине 25'), { polling: 200, timeout: 15000 });
await pause(5000);
const banner = await dd.page.evaluate(() => document.querySelector('[data-testid="sync-banner"]')?.dataset.kind ?? null);
assert.equal(banner, null, `баннер синхронизации на глубине 25: ${banner}`);
await dd.reload(); await pause(1500);
if (await dd.page.$('[data-testid="start-screen"]')) await dd.openCard('Глубина 25');
await dd.openNode('Глуб 25');
const tasks = await dd.page.$$eval('[data-testid="task-item"] textarea', (a) => a.map((e) => e.value));
assert.ok(tasks.includes('Задача на глубине 25'), 'после перезагрузки задача на глубине 25 сохранилась');
await finish('предел 20 уровней: «+» на 20-м уровне с тостом; карта глубиной 25 открывается, редактируется и синхронизируется', done);
