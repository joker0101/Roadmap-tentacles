// 8.08 (п.7). Портретный телефон: одна прокручиваемая колонка слева; все действия доступны; планшет и десктоп — прежние.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'toppanel');
const d = await device({ phone: true, viewport: { width: 390, height: 844, isMobile: true, hasTouch: true } });
const page = d.page;
await d.login(u); await d.create('Колонка'); await pause(1200);

const panel = () => page.evaluate(() => {
  const w = document.querySelector('[data-testid="top-panel"]');
  if (!w) return null;
  const r = w.getBoundingClientRect(), cs = getComputedStyle(w);
  return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, display: cs.display, position: cs.position, overflowY: cs.overflowY, collapsed: w.classList.contains('tp-collapsed'), vh: window.innerHeight, vw: window.innerWidth };
});
const p = await panel();
assert.equal(p.position, 'fixed', 'колонка должна быть фиксированной слева');
assert.equal(p.overflowY, 'auto', 'колонка прокручивается');
assert.ok(p.x >= 0 && p.x < 16, `колонка слева: x=${p.x}`);
assert.ok(p.bottom > p.vh - 24, `колонка на всю высоту: bottom=${p.bottom}, экран ${p.vh}`);
assert.ok(p.x + p.w <= p.vw, 'колонка не выходит за экран справа');

// Все нужные действия есть в колонке, видимы и доступны.
const actions = {
  'карты (переключатель)': '[title="Переключить или создать карту"]',
  'Отменить': '[title="Отменить (Ctrl+Z)"]',
  'Вернуть': '[title="Вернуть (Ctrl+Y)"]',
  'привязка к сетке': '[data-testid="snap-toggle"]',
  'поиск': '[title="Поиск на карте (Ctrl+F)"]',
  'фильтр «Все»': '[data-testid="top-panel"] button[aria-label="Все"]',
  'статус сервера': '[aria-label^="Сервер:"]',
};
const boxes = await page.evaluate((sel) => Object.fromEntries(Object.entries(sel).map(([k, s]) => {
  const el = document.querySelector(s);
  if (!el) return [k, null];
  const r = el.getBoundingClientRect();
  return [k, { x: r.x, right: r.right, w: r.width, h: r.height, visible: el.getClientRects().length > 0 }];
})), actions);
for (const [name, b] of Object.entries(boxes)) {
  assert.ok(b && b.visible, `в колонке нет действия «${name}»`);
  assert.ok(b.x >= 0 && b.right <= 390, `«${name}» выходит за экран: ${JSON.stringify(b)}`);
  assert.ok(b.h >= 40, `«${name}» мала для касания: высота ${b.h}`);
}

// Все видимые кнопки колонки лежат в экране по горизонтали.
const outside = await page.evaluate(() => [...document.querySelectorAll('[data-testid="top-panel"] button')].filter((b) => b.getClientRects().length && (b.getBoundingClientRect().right > window.innerWidth + 1 || b.getBoundingClientRect().x < -1)).map((b) => b.getAttribute('title') || b.getAttribute('aria-label') || b.textContent.trim()));
assert.deepEqual(outside, [], `кнопки вне экрана: ${outside.join(', ')}`);

// Выпадающее меню карт открывается вправо от колонки и помещается в экран.
await page.click('[title="Переключить или создать карту"]'); await pause(300);
const menu = await page.evaluate(() => {
  const m = [...document.querySelectorAll('.animate-pop-in')].find((e) => /Карты проекта/.test(e.textContent));
  if (!m) return null;
  const r = m.getBoundingClientRect();
  return { x: r.x, right: r.right, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight };
});
assert.ok(menu, 'меню карт не открылось');
assert.ok(menu.x >= 160 && menu.right <= menu.vw + 1, `меню карт вне экрана: ${JSON.stringify(menu)}`);
await page.keyboard.press('Escape'); await pause(200);

// Свернуть и развернуть колонку.
await d.tap('top-panel-toggle');
assert.equal((await panel()).collapsed, true, 'колонка не свернулась');
await d.tap('top-panel-toggle');
assert.equal((await panel()).collapsed, false, 'колонка не развернулась');

// Планшет (820×1180) и ландшафт сохраняют прежнюю раскладку: обёртка без своей коробки.
const tablet = await device({ phone: true, viewport: { width: 820, height: 1180, isMobile: true, hasTouch: true } });
await tablet.login(u); await tablet.openCard('Колонка'); await tablet.page.waitForSelector('[data-testid="top-panel"]', { timeout: 20000 }); await pause(500);
const tabletDisplay = await tablet.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="top-panel"]')).display);
assert.equal(tabletDisplay, 'contents', 'на планшете раскладка должна остаться прежней');

await finish('портретный телефон: одна прокручиваемая колонка слева, все действия доступны и не выходят за экран; планшет без изменений', done);
