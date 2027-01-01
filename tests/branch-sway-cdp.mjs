// 8.2.7 §3: шевеление ветвей (ПК). Статично по умолчанию; «всегда» — движется без выделения; амплитуда 0 — статично;
// reduce-motion — статично; настройки переживают F5; на телефоне контролов нет и постоянного шевеления нет.
import { randomUUID } from 'node:crypto';
import { assert, done, owner, rows, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'sway');
const title = 'Шевеление ветвей';
const id = randomUUID();
const node = (nid, text, parentId, children = []) => ({ id: nid, parentId, text, children, status: 'none' });
await u.go('import', { maps: [{ id, title, rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
  nodes: { r: node('r', 'Корень шевеления', null, ['a', 'b']), a: node('a', 'Ветка А', 'r'), b: node('b', 'Ветка Б', 'r') } }] });

const d = await device();
// Стенд запускает Chrome с --force-prefers-reduced-motion; для сценария шевеления снимаем принудительный режим.
await d.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
await d.login(u); await pause(1000); await d.openCard(title); await pause(1500);
const page = d.page;
const openPanel = async () => {
  if (!(await page.$('[data-testid="style-panel"]'))) { await page.click('button[aria-label="Стили и оформление карты"]'); await d.tid('style-panel'); }
};
/** Путь ветки: снимаем два кадра с паузой и сравниваем. */
const movedOver = async (ms) => {
  const a = await page.evaluate(() => [...document.querySelectorAll('[data-edge-child]')].map((p) => p.getAttribute('d')).join('|'));
  await pause(ms);
  const b = await page.evaluate(() => [...document.querySelectorAll('[data-edge-child]')].map((p) => p.getAttribute('d')).join('|'));
  return a !== b;
};
const setRange = (label, value) => page.evaluate((l, v) => {
  const el = document.querySelector(`input[aria-label="${l}"]`);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
}, label, value);
const setCheck = async (label, on) => {
  const cur = await page.$eval(`input[aria-label="${label}"]`, (e) => e.checked);
  if (cur !== on) await page.evaluate((l) => document.querySelector(`input[aria-label="${l}"]`).click(), label);
  await pause(300);
};

await page.mouse.click(5, 5); await pause(300); // без выделения
await openPanel();
// 1) По умолчанию: статично.
assert.equal(await movedOver(900), false, 'по умолчанию ветви статичны');
// 2) «Шевеление всегда» включено: движутся без выделения.
await setCheck('Шевеление всегда', true);
assert.equal(await movedOver(700), true, 'при «всегда» ветви движутся без выделения');
// 3) Амплитуда 0: статично.
await setRange('Амплитуда шевеления ветвей', 0);
await pause(400);
assert.equal(await movedOver(900), false, 'амплитуда 0 — статично');
await setRange('Амплитуда шевеления ветвей', 100);
await pause(400);
assert.equal(await movedOver(700), true, 'амплитуда 100% — снова движутся');
// 4) reduce-motion: статично даже при «всегда».
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]); await pause(500);
assert.equal(await movedOver(900), false, 'prefers-reduced-motion — статично');
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]); await pause(400);
// 5) Сохранение: состояние живёт в зашифрованной карте (localStorage зашифрован) — проверяем через F5 и UI.
await pause(3000);
await d.reload(); await pause(800);
if (await page.$('[data-testid="start-screen"]')) await d.openCard(title);
await pause(1200);
await page.mouse.click(5, 5); await pause(300);
await openPanel();
assert.equal(await page.$eval('input[aria-label="Шевеление всегда"]', (e) => e.checked), true, 'после F5 «всегда» включено');
assert.equal(await page.$eval('input[aria-label="Амплитуда шевеления ветвей"]', (e) => e.value), '100', 'после F5 амплитуда 100%');
assert.equal(await movedOver(700), true, 'после F5 ветви движутся');
await setCheck('Шевеление всегда', false);
assert.equal(await movedOver(900), false, 'выключили «всегда» — статично');

// 6) Телефон: контролов нет; сохранённый «всегда» не даёт постоянного шевеления.
await setCheck('Шевеление всегда', true); await pause(600);
// 6) Мобильный вьюпорт в той же сессии (без второго клиента: синхронизация на телефон асинхронна).
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await d.reload(); await pause(1500);
if (await page.$('[data-testid="start-screen"]')) await d.openCard(title);
await pause(1500);
await page.mouse.click(5, 5); await pause(300);
// Открываем панель стилей через DOM (на мобильном виде кнопка может быть в другом меню); контролов в ней быть не должно.
await page.evaluate(() => document.querySelector('button[aria-label="Стили и оформление карты"]')?.click());
await pause(500);
console.log('мобильная панель стилей открыта:', Boolean(await page.$('[data-testid="style-panel"]')));
assert.equal(await page.$('input[aria-label="Шевеление всегда"]'), null, 'на телефоне контролов шевеления нет');
assert.equal(await page.$('input[aria-label="Амплитуда шевеления ветвей"]'), null, 'на телефоне нет ползунка амплитуды');
// Сохранённый «всегда» не даёт постоянного шевеления на телефоне.
assert.equal(await movedOver(900), false, 'на телефоне постоянного шевеления нет');

await finish('шевеление ветвей: статично по умолчанию, «всегда» без выделения, амплитуда 0, reduce-motion, F5, мобильный вьюпорт без контролов и без шевеления', done);
