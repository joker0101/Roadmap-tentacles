// 8.2.6 §2 (правка владельца): иконка и подбор ИИ применяются ко всем выделенным узлам одной правкой.
// Выделены «Ветка А» и «Ветка Б» (Ctrl-клик); «Ветка В» не выделена и иконки не получает.
import { randomUUID } from 'node:crypto';
import { assert, calls, done, ollama, owner, rows, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

await ollama({ down: false, mode: 'normal', delay: 0 });
const u = await user(await owner(), 'iconbulk');
const title = 'Иконки выделения';
const id = randomUUID();
const node = (nid, text, parentId, children = []) => ({ id: nid, parentId, text, children, status: 'none' });
const doc = {
  id, title, rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
  nodes: {
    r: node('r', 'Корень', null, ['a', 'b', 'c']),
    a: node('a', 'Ветка А', 'r'), b: node('b', 'Ветка Б', 'r'), c: node('c', 'Ветка В', 'r'),
  },
};
await u.go('import', { maps: [doc] });

const d = await device();
await d.login(u); await pause(1000); await d.openCard(title); await pause(1500);
const page = d.page;
const at = (t) => page.evaluate((text) => {
  const el = [...document.querySelectorAll('svg text, svg tspan')].find((e) => e.textContent.trim() === text);
  if (!el) return null;
  const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, t);
const clickNode = async (t, ctrl = false) => {
  const p = await at(t); assert.ok(p, `на карте нет «${t}»`);
  if (ctrl) await page.keyboard.down('Control');
  await page.mouse.click(p.x, p.y);
  if (ctrl) await page.keyboard.up('Control');
  await pause(400);
};
const icons = async () => {
  const [r] = await rows('select p.document from board_projects p join board_members m on m.project_id=p.id where m.profile_id=$1 and p.id=$2 order by p.revision desc limit 1', [u.id, id]);
  const n = r.document.nodes; return { a: n.a.icon ?? null, b: n.b.icon ?? null, c: n.c.icon ?? null };
};
const waitIcons = async (pred, label) => {
  for (let i = 0; i < 60; i += 1) { const v = await icons(); if (pred(v)) return v; await pause(300); }
  assert.fail(`${label}: ${JSON.stringify(await icons())}`);
};

// 1) Выделено два узла → панель узла → иконка → подбор ИИ для обоих.
await clickNode('Ветка А'); await clickNode('Ветка Б', true);
await page.click('button[title="Иконка ветки"]'); await pause(300);
await page.waitForSelector('[data-testid="icon-ai"]', { visible: true, timeout: 8000 });
assert.match(await page.$eval('[data-testid="icon-ai"]', (e) => e.textContent), /для 2 узлов/, 'подпись кнопки: для 2 узлов');
await page.evaluate(() => document.querySelector('[data-testid="icon-ai"]').click()); await pause(300);
if (await page.$('[data-testid="ai-allow"]')) { await page.evaluate(() => document.querySelector('[data-testid="ai-allow"]').click()); await pause(300); }
await page.evaluate(() => document.querySelector('[data-testid="icon-ai"]').click());
const after = await waitIcons((v) => v.a && v.b, 'иконки выделенных узлов');
assert.equal(after.a, after.b, 'одна иконка на оба узла (мок отвечает одинаково)');
assert.equal(after.c, null, '«Ветка В» не выделена — иконки нет');
// Один Ctrl+Z отменяет подбор сразу для обоих узлов (одна правка карты).
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
await waitIcons((v) => !v.a && !v.b, 'Ctrl+Z отменяет иконки обоих узлов');
await page.keyboard.down('Control'); await page.keyboard.press('y'); await page.keyboard.up('Control');
await waitIcons((v) => v.a && v.b, 'Ctrl+Y возвращает иконки обоих узлов');
const calls1 = await calls();
assert.equal(calls1.filter((c) => /Подбери один эмодзи/.test(c.body?.prompt ?? '')).length, 2, 'ИИ вызван по одному разу на каждый узел');

// 2) Галерея из меню правой кнопки для выделения: ручной выбор применяется ко всем выделенным.
await clickNode('Ветка А'); await clickNode('Ветка Б', true);
const p = await at('Ветка Б'); await page.mouse.click(p.x, p.y, { button: 'right' }); await pause(300);
await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"], button')].find((b) => /Иконка/.test(b.innerText))?.click());
await page.waitForSelector('[data-testid="icon-dialog"]', { visible: true, timeout: 8000 });
const manual = await page.$eval('[data-testid="icon-dialog"] [role="list"] button', (b) => b.getAttribute('aria-label'));
await page.evaluate(() => document.querySelector('[data-testid="icon-dialog"] [role="list"] button').click());
const manualIcons = await waitIcons((v) => v.a && v.b && v.a !== after.a, 'ручной выбор для выделения');
assert.equal(manualIcons.a, manualIcons.b, `ручная иконка «${manual}» на оба узла`);
assert.equal(manualIcons.c, null, 'не выделенный узел не менялся');

await finish('иконка и подбор ИИ применяются ко всем выделенным узлам одной правкой; не выделенный узел не меняется', done);
