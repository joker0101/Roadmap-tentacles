// 8.08 (пункт 4) → 8.10 → 8.2.4: «Развить с ИИ» всегда кладёт ветки внутрь выбранного узла. Выбора «Куда» нет.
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
assert.equal(await page.$('[data-testid="ai-auto-placement"]'), null, 'переключателя «Куда» быть не должно');
await d.tap('ai-auto-allow');
await page.waitForFunction(() => !document.querySelector('[data-testid="ai-auto-card"]'), { timeout: 20000 });
await pause(800);
const insideParents = await parentsOf('Дизайн');
assert.ok(insideParents.length > 0 && insideParents.every((p) => p === 'Сделать сайт'), `внутри ветки: родители ${JSON.stringify(insideParents)}`);

await finish('развитие ИИ: ветки внутрь выбранного узла, переключателя «Куда» нет', done);
