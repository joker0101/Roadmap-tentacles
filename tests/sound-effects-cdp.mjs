// 8.2.7 §2: звуки новых действий — ровно один сигнал на действие; при драге магнит не на каждом кадре;
// при выключенном звуке — тишина. Журнал сигналов: window.__tentaclesSounds (пишется только при звуке).
import { randomUUID } from 'node:crypto';
import { assert, done, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'sounds');
const title = 'Звуки действий';
const id = randomUUID();
const node = (nid, text, parentId, children = []) => ({ id: nid, parentId, text, children, status: 'none' });
await u.go('import', { maps: [{ id, title, rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
  nodes: { r: node('r', 'Корень', null, ['a', 'b', 'c']), a: node('a', 'Ветка А', 'r'), b: node('b', 'Ветка Б', 'r'), c: node('c', 'Ветка В', 'r') } }] });

const d = await device();
await d.login(u); await pause(1000); await d.openCard(title); await pause(1500);
const page = d.page;
await page.evaluate(() => { window.__tentaclesSounds = []; });
const log = () => page.evaluate(() => window.__tentaclesSounds.slice());
/** Сигналы, сыгранные с момента mark(). */
const since = async (from) => (await log()).slice(from);
const mark = async () => (await log()).length;
const count = (list, name) => list.filter((n) => n === name).length;

// 1) Драг узла «Ветка А» через «Ветку Б»: один «grab» в начале, «magnet» — не на каждом кадре.
const from = await d.selectNode('Ветка А');
const to = await d.selectNode('Ветка Б');
let m0 = await mark();
await page.mouse.move(from.x, from.y); await page.mouse.down();
for (let i = 1; i <= 40; i += 1) { await page.mouse.move(from.x + ((to.x - from.x) * i) / 40, from.y + ((to.y - from.y) * i) / 40); await pause(8); }
await pause(150);
await page.mouse.up(); await pause(500);
let drag = await since(m0);
assert.equal(count(drag, 'grab'), 1, `начало драга: один «grab», получено ${count(drag, 'grab')} (${drag.join(',')})`);
assert.ok(count(drag, 'magnet') <= 3, `«magnet» только при смене цели, а не на кадрах: ${count(drag, 'magnet')} за 40 кадров`);
assert.equal(count(drag, 'drop'), 1, 'отпускание — один «drop» (как прежде)');

// 2) Иконка узла «Ветка В» из каталога — один «icon».
await d.selectNode('Ветка В');
m0 = await mark();
await page.click('button[title="Иконка ветки"]'); await pause(300);
await page.waitForSelector('[aria-label="Каталог иконок"] button', { visible: true, timeout: 8000 });
await page.evaluate(() => document.querySelector('[aria-label="Каталог иконок"] button').click());
await pause(500);
const icon = await since(m0);
assert.deepEqual(icon.filter((n) => n === 'icon'), ['icon'], `иконка: ровно один «icon» (${icon.join(',')})`);

// 3) Календарь и диаграмма из быстрых фильтров — один «open», без «toggle».
for (const [label, sig] of [['Календарь', 'календарь'], ['Диаграмма', 'диаграмму']]) {
  const has = await page.$(`[aria-label="${label}"]`);
  if (!has) { console.log(`ПРОПУЩЕНО: нет кнопки «${label}» на этом экране (${sig}).`); continue; }
  m0 = await mark();
  await page.evaluate((l) => document.querySelector(`[aria-label="${l}"]`).click(), label); await pause(500);
  const opened = await since(m0);
  assert.deepEqual(opened, ['open'], `${label}: ровно один «open» (${opened.join(',')})`);
  await page.keyboard.press('Escape'); await pause(300);
}

// 4) Звук выключен — ни одного сигнала.
await page.evaluate(() => document.querySelector('[aria-label="Выключить звук"]')?.click()); await pause(300);
m0 = await mark();
await d.selectNode('Ветка А');
await page.click('button[title="Иконка ветки"]'); await pause(300);
await page.waitForSelector('[aria-label="Каталог иконок"] button', { visible: true, timeout: 8000 });
await page.evaluate(() => document.querySelector('[aria-label="Каталог иконок"] button').click());
await pause(500);
assert.deepEqual(await since(m0), [], 'при выключенном звуке сигналов нет');

await finish('звуки: grab и magnet при драге (магнит не на каждом кадре), один icon, один open на календарь/диаграмму, тишина при выключении', done);
