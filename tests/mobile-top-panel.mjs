// 8.2.0 этап 4Б. Телефон: колонки инструментов больше нет. Шапка 48px (44 в ландшафте) без «ТЕНТАКЛИ» и фильтров;
// нижняя панель: портрет — 5 пунктов по ≥48px без прокрутки, ландшафт — все 8; «Ещё» — лист ≤82dvh с ✕ 44px.
// Планшет и десктоп нижней панели не получают: там прежняя раскладка.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'toppanel');
const d = await device({ phone: true });
const page = d.page;
await d.login(u); await d.create('Колонка'); await pause(1200);
const closeNotices = async () => { for (let i = 0; i < 5; i++) { const b = await page.$('[data-testid="app-notice"] button[aria-label="Скрыть"]'); if (!b) return; await b.click(); await pause(150); } };
await closeNotices();

const measure = () => page.evaluate(() => {
  const box = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom }; };
  const q = (s) => document.querySelector(s);
  const dock = q('[data-testid="phone-dock"]');
  const ps = q('[data-testid="project-summary"]');
  const header = q('[data-testid="top-header"]');
  return {
    vw: innerWidth, vh: innerHeight,
    panelGone: !q('[data-testid="top-panel"]') && !q('[data-testid="top-panel-toggle"]'),
    summaryHidden: !ps || getComputedStyle(ps).display === 'none',
    header: header ? box(header) : null,
    headerText: header ? header.innerText : '',
    dockBox: dock ? box(dock) : null,
    dock: dock ? [...dock.querySelectorAll('button')].map((b) => ({ t: b.innerText.replace(/\s+/g, ' ').trim(), ...box(b) })) : [],
    dockOverflow: dock ? dock.scrollWidth - dock.clientWidth : null,
  };
});

// --- Портрет 390×844 ---
let m = await measure();
assert.ok(m.panelGone, 'колонка «top-panel» и её кнопка удалены');
assert.ok(m.summaryHidden, 'сводка проекта с «ТЕНТАКЛИ» скрыта на телефоне');
assert.ok(m.header && Math.abs(m.header.h - 48) < 1 && m.header.y === 0, `шапка 48px сверху: ${JSON.stringify(m.header)}`);
assert.ok(!/ТЕНТАКЛИ/.test(m.headerText), `в шапке нет «ТЕНТАКЛИ»: «${m.headerText}»`);
assert.equal(await page.$eval('.tp-center', (e) => getComputedStyle(e).display), 'none', 'фильтры и поиск не висят в шапке (открываются листом)');
assert.ok(m.dockBox, 'нижняя панель есть');
assert.deepEqual(m.dock.map((b) => b.t), ['+ Ветка', '+ Задача', 'ИИ', 'Чат', 'Ещё'], `портрет: 5 пунктов: ${m.dock.map((b) => b.t)}`);
assert.ok(m.dock.every((b) => b.h >= 48 && b.w >= 48), `цели ≥48px: ${JSON.stringify(m.dock.map((b) => [b.w, b.h]))}`);
assert.equal(m.dockOverflow, 0, 'нижняя панель без прокрутки');
assert.ok(m.dock.every((b) => b.right <= m.vw), 'пункты не выходят за экран');
assert.ok(m.dockBox.bottom <= m.vh, 'нижняя панель у края экрана');

// Лист «Ещё»: ручка, заголовок, ✕ 44px, высота ≤82dvh, в нём Календарь/Диаграмма/Стили первым рядом.
await page.click('[data-testid="dock-more"]'); await d.tid('phone-more-sheet'); await pause(250);
const sheet = await page.evaluate(() => {
  const s = document.querySelector('[data-testid="phone-more-sheet"]'); const b = s.getBoundingClientRect();
  const x = s.querySelector('.phone-head button[aria-label="Закрыть"]').getBoundingClientRect();
  return { top: b.top, bottom: b.bottom, h: b.height, vh: innerHeight, x: { w: x.width, h: x.height },
    primary: [...s.querySelectorAll('[data-testid="phone-more-primary"] button')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()),
    rows: s.querySelectorAll('.phone-more-list button').length };
});
assert.ok(sheet.h <= sheet.vh * 0.82 + 1, `лист ≤82dvh: ${sheet.h} из ${sheet.vh}`);
assert.ok(Math.abs(sheet.bottom - sheet.vh) < 2, `лист у нижнего края: ${sheet.bottom}`);
assert.ok(sheet.x.w >= 43.5 && sheet.x.h >= 43.5, `✕ 44px: ${JSON.stringify(sheet.x)}`);
assert.deepEqual(sheet.primary, ['Календарь', 'Диаграмма', 'Стили'], `первый ряд листа: ${sheet.primary}`);
assert.ok(sheet.rows >= 8, `остальные действия в листе: ${sheet.rows}`);
await page.click('[data-testid="phone-sheet-head"] button[aria-label="Закрыть"]'); await pause(200);
assert.equal(await page.$('[data-testid="phone-more-sheet"]'), null, '✕ закрывает лист');

// Выбор узла: плавающая панель над нижней панелью.
const pos = await page.evaluate(() => { const g = [...document.querySelectorAll('[data-node-id]')].find((x) => x.dataset.nodeText === 'Колонка'); const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
await page.mouse.click(pos.x, pos.y); await d.tid('node-toolbar'); await pause(300);
const bar = await page.evaluate(() => { const b = document.querySelector('[data-testid="node-toolbar"]').getBoundingClientRect(); const dk = document.querySelector('[data-testid="phone-dock"]').getBoundingClientRect(); return { bottom: b.bottom, dockTop: dk.top, labels: [...document.querySelectorAll('[data-testid="node-toolbar"] button')].filter((e) => e.offsetParent).map((e) => e.innerText.trim()).filter(Boolean) }; });
assert.ok(bar.bottom <= bar.dockTop, `панель узла над нижней панелью: ${bar.bottom} ≤ ${bar.dockTop}`);
assert.ok(bar.labels.includes('Ветка') && bar.labels.includes('Задача') && bar.labels.includes('Ещё'), `состав панели узла: ${bar.labels}`);
await page.mouse.click(12, 400); await pause(200);

// --- Ландшафт 844×390 ---
await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true }); await pause(700);
await closeNotices();
m = await measure();
assert.deepEqual(m.dock.map((b) => b.t), ['+ Ветка', '+ Задача', 'ИИ', 'Чат', 'Календарь', 'Диаграмма', 'Стили', 'Ещё'], `ландшафт: все 8 в ряд: ${m.dock.map((b) => b.t)}`);
assert.ok(Math.abs(m.header.h - 44) < 1, `ландшафт: шапка 44px: ${m.header.h}`);
assert.equal(m.dockOverflow, 0, 'ландшафт: без прокрутки');
assert.ok(m.dock.every((b) => b.h >= 44 && b.right <= m.vw), 'ландшафт: цели не меньше 44px, в экране');
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await pause(600);

// --- Планшет 820×1180: нижней панели нет, шапка — прежняя ---
const tablet = await device({ viewport: { width: 820, height: 1180, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
await tablet.login(u); await tablet.openCard('Колонка'); await pause(900);
const tab = await tablet.page.evaluate(() => ({ dock: !!document.querySelector('[data-testid="phone-dock"]'), pills: document.querySelectorAll('.top-pill').length, header: getComputedStyle(document.querySelector('[data-testid="top-header"]')).display }));
assert.equal(tab.dock, false, 'на планшете нижней панели телефона нет');
assert.equal(tab.header, 'contents', 'на планшете шапка прежняя (display: contents)');
assert.equal(tab.pills, 2, 'на планшете две прежние пилюли');

await finish('телефон: шапка 48px без «ТЕНТАКЛИ»; портрет — 5 пунктов ≥48px без прокрутки; лист «Ещё» ≤82dvh с ✕ 44px; ландшафт — 8 пунктов; планшет без нижней панели', done);
