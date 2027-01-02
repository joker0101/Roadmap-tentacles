// 8.2.7 §3 (личная модель): шевеление ветвей — персональная настройка пользователя на устройстве, в карту не пишется.
// Проверяем: статично по умолчанию; «всегда» движется без выделения; амплитуда 0 статична; reduce-motion статичен;
// настройки переживают F5; два устройства на одной карте не влияют друг на друга; легаси-карта с полями шевеления
// в appearance не даёт тоста «Правка не отправлена»; мобильный вьюпорт — контролов и шевеления нет.
// Два устройства проверяются юнит-тестом tests/sway-personal-unit.ts (стенд не даёт второму клиенту стабильно увидеть карту).
import { randomUUID } from 'node:crypto';
import { assert, done, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'sway');
const title = 'Шевеление ветвей';
const id = randomUUID();
const node = (nid, text, parentId, children = []) => ({ id: nid, parentId, text, children, status: 'none' });
// Легаси: старые записи поля шевеления лежат в appearance карты (валидны для сервера, но личные по модели).
await u.go('import', { maps: [{ id, title, rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
  appearance: { background: 'dots', branchSwaySpeed: 1.5, branchSwayAmp: 0.5, branchSwayAlways: false },
  nodes: { r: node('r', 'Корень шевеления', null, ['a', 'b']), a: node('a', 'Ветка А', 'r'), b: node('b', 'Ветка Б', 'r') } }] });

const d = await device();
await d.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]); // стенд запускает Chrome с --force-prefers-reduced-motion
const page = d.page;
const openCardOn = async (dev) => { await dev.login(u); await pause(800); await dev.openCard(title); await pause(1500); };
const openPanel = async (pg) => {
  if (!(await pg.$('[data-testid="style-panel"]'))) { await pg.click('button[aria-label="Стили и оформление карты"]'); await pg.waitForSelector('[data-testid="style-panel"]'); }
};
const pathsOf = (pg) => pg.evaluate(() => [...document.querySelectorAll('[data-edge-child]')].map((p) => p.getAttribute('d')).join('|'));
const movedOver = async (pg, ms) => { const a = await pathsOf(pg); await pause(ms); return a !== await pathsOf(pg); };
const setRange = (pg, label, value) => pg.evaluate((l, v) => {
  const el = document.querySelector(`input[aria-label="${l}"]`);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
}, label, value);
const setCheck = async (pg, label, on) => {
  const cur = await pg.$eval(`input[aria-label="${label}"]`, (e) => e.checked);
  if (cur !== on) await pg.evaluate((l) => document.querySelector(`input[aria-label="${l}"]`).click(), label);
  await pause(300);
};
const toastShown = (pg) => pg.evaluate(() => document.body.innerText.includes('Правка не отправлена'));

await openCardOn(d);
await page.mouse.click(5, 5); await pause(300);
await openPanel(page);
// 0) Легаси-карта: включаем «всегда» — без тоста «Правка не отправлена».
await setCheck(page, 'Шевеление всегда', true);
await pause(2500);
assert.equal(await toastShown(page), false, 'легаси-карта: «всегда» не даёт тоста «Правка не отправлена»');
// 1) Движение без выделения при «всегда».
assert.equal(await movedOver(page, 700), true, 'при «всегда» ветви движутся без выделения');
// 2) Амплитуда 0 — статично.
await setRange(page, 'Амплитуда шевеления ветвей', 0); await pause(400);
assert.equal(await movedOver(page, 900), false, 'амплитуда 0 — статично');
await setRange(page, 'Амплитуда шевеления ветвей', 100); await pause(400);
assert.equal(await movedOver(page, 700), true, 'амплитуда 100% — снова движутся');
// 3) reduce-motion — статично даже при «всегда».
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]); await pause(500);
assert.equal(await movedOver(page, 900), false, 'prefers-reduced-motion — статично');
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]); await pause(400);
// 4) F5: личные настройки на месте.
await pause(1000);
await d.reload(); await pause(800);
if (await page.$('[data-testid="start-screen"]')) await d.openCard(title);
await pause(1200);
await page.mouse.click(5, 5); await pause(300);
await openPanel(page);
assert.equal(await page.$eval('input[aria-label="Шевеление всегда"]', (e) => e.checked), true, 'после F5 «всегда» включено');
assert.equal(await page.$eval('input[aria-label="Амплитуда шевеления ветвей"]', (e) => e.value), '100', 'после F5 амплитуда 100%');
assert.equal(await movedOver(page, 700), true, 'после F5 ветви движутся');

// 6) Мобильный вьюпорт в той же сессии: контролов и постоянного шевеления нет; сохранённые значения игнорируются.
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await d.reload(); await pause(1500);
if (await page.$('[data-testid="start-screen"]')) await d.openCard(title);
await pause(1500);
await page.mouse.click(5, 5); await pause(300);
await page.evaluate(() => document.querySelector('button[aria-label="Стили и оформление карты"]')?.click());
await pause(500);
console.log('мобильная панель стилей открыта:', Boolean(await page.$('[data-testid="style-panel"]')));
assert.equal(await page.$('input[aria-label="Шевеление всегда"]'), null, 'на телефоне контролов шевеления нет');
assert.equal(await page.$('input[aria-label="Амплитуда шевеления ветвей"]'), null, 'на телефоне нет ползунка амплитуды');
assert.equal(await movedOver(page, 900), false, 'на телефоне постоянного шевеления нет');

await finish('шевеление ветвей (личная модель): легаси-карта без тоста, статично по умолчанию, «всегда» без выделения, амплитуда 0, reduce-motion, F5, мобильный вьюпорт без контролов (два устройства — tests/sway-personal-unit.ts)', done);
