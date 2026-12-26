// 8.08 (пункт 4) → 8.10: «Развить с ИИ» кладёт ветки внутрь выбранного узла (авто-режим, без окна).
import { assert, done, menu, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'aiplace'), d = await device();
const page = d.page;
await d.login(u); await d.create('Размещение'); await pause(1500);
await d.editNode('Этап 1', 'Сделать сайт');
await ollama({ mode: 'normal' });

// Текстовые родители всех узлов с данным текстом (по рёбрам карты).
const parentsOf = (text) => page.evaluate((t) => {
  const nodes = [...document.querySelectorAll('[data-node-id]')];
  const textOf = (id) => nodes.find((g) => g.dataset.nodeId === id)?.dataset.nodeText ?? null;
  return nodes.filter((g) => g.dataset.nodeText === t).map((g) => {
    const edge = [...document.querySelectorAll('[data-edge-child]')].find((p) => p.dataset.edgeChild === g.dataset.nodeId);
    return edge ? textOf(edge.dataset.edgeParent) : null;
  });
}, text);

// 8.10: авто-режим — ветки всегда внутрь выбранного узла; переключателя и окна нет.
await menu(d, 'Сделать сайт', '🧠 Развить с ИИ'); await d.tid('ai-auto-card');
assert.equal(await page.$eval('[data-testid="ai-auto-placement-inside"]', (e) => e.getAttribute('aria-checked')), 'true', 'по умолчанию — внутрь узла');
await d.tap('ai-auto-allow');
await page.waitForFunction(() => !document.querySelector('[data-testid="ai-auto-card"]'), { timeout: 20000 });
await pause(800);
const insideParents = await parentsOf('Дизайн');
assert.ok(insideParents.length > 0 && insideParents.every((p) => p === 'Сделать сайт'), `внутри ветки: родители ${JSON.stringify(insideParents)}`);

// «Рядом с узлом» — соседи под родителем: выбор запоминается и действует при следующем развитии.
await d.page.evaluate(() => localStorage.setItem('tentacles-ai-develop-placement', 'beside'));
await menu(d, 'Этап 2', '🧠 Развить с ИИ'); await d.has('ИИ добавил ветки');
await pause(800);
const besideParents = await parentsOf('Дизайн');
assert.ok(besideParents.includes('Размещение'), `рядом с узлом: родители ${JSON.stringify(besideParents)} (ждали корень «Размещение»)`);
await d.page.evaluate(() => localStorage.removeItem('tentacles-ai-develop-placement'));

await finish('развитие ИИ: ветки внутрь выбранного узла по умолчанию, «рядом» — соседями под родителем', done);
