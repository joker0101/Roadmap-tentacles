// 8.08 (пункт 4). «Развить с ИИ»: по умолчанию внутрь ветки; «От ветки» — соседями узла под его родителем.
import { assert, calls, done, menu, ollama, owner, user } from './lib-ai.mjs';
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

async function develop(target, choice) {
  await menu(d, target, '🧠 Развить с ИИ'); await d.tid('ai-build-dialog');
  // Согласие запоминается на карте: второй раз переключатель уже включён, повторный клик выключил бы его.
  const allowed = await d.page.$eval('[data-testid="ai-allow"]', (e) => e.checked === true || e.getAttribute('aria-checked') === 'true').catch(() => false);
  if (!allowed) await d.tap('ai-allow');
  await d.type('[data-testid="ai-build-input"]', 'разместить'); await d.tap('ai-build-run');
  await d.page.waitForSelector('[data-testid="ai-build-preview"]', { visible: true, timeout: 20000 }).catch(async (e) => { const t = await d.page.evaluate(() => document.querySelector('[data-testid="ai-build-dialog"]')?.innerText ?? 'НЕТ ДИАЛОГА'); throw new Error(`превью не появилось; диалог: ${t.slice(0, 300)}`); });
  if (choice) await d.tap(`ai-build-placement-${choice}`);
  await d.tap('ai-build-apply');
  await pause(1200);
}

// 1. Внутри ветки (по умолчанию): новые ветки «Дизайн» — дети «Сделать сайт».
assert.equal(await page.$('[data-testid="ai-build-placement-inside"]'), null, 'переключатель до превью не нужен');
await menu(d, 'Сделать сайт', '🧠 Развить с ИИ'); await d.tid('ai-build-dialog');
await d.tap('ai-allow'); await d.type('[data-testid="ai-build-input"]', 'разместить'); await d.tap('ai-build-run');
await d.tid('ai-build-preview');
const insideChecked = await page.$eval('[data-testid="ai-build-placement-inside"]', (e) => e.checked);
assert.equal(insideChecked, true, 'по умолчанию — внутрь ветки');
const caption = await page.evaluate(() => document.querySelector('[role="radiogroup"]')?.innerText ?? '');
assert.ok(caption.includes('подзадачи') && caption.includes('соседями'), 'оба режима видны в превью');
await d.tap('ai-build-apply'); await pause(1200);
const insideParents = await parentsOf('Дизайн');
assert.ok(insideParents.length > 0 && insideParents.every((p) => p === 'Сделать сайт'), `внутри ветки: родители ${JSON.stringify(insideParents)}`);

// 2. От ветки: новые ветки — соседи «Этап 2» под корнем карты.
await develop('Этап 2', 'beside');
const besideParents = await parentsOf('Дизайн');
assert.ok(besideParents.includes('Размещение'), `от ветки: родители ${JSON.stringify(besideParents)} (ждали корень «Размещение»)`);
assert.ok(!besideParents.slice(insideParents.length).includes('Этап 2'), 'от ветки не должно класть ветви внутрь выбранного узла');

await finish('развитие ИИ: внутрь ветки по умолчанию, «От ветки» — соседями под родителем', done);
