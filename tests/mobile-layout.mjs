// 8.08 · 1.1. Три брейкпоинта: мобильный (<768), планшет (768–1024), десктоп (>1024).
// Мобильный (8.2.0 этап 4Б): карточки в одну колонку, кнопки ≥44×44, нижняя панель и плавающая панель узла, чат на весь экран, F5 возвращает в ту же карту.
// Планшет: 2 колонки, поворот экрана без перезагрузки. Нужен настоящий браузер (см. lib-browser.mjs).
import { assert, done, owner, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const addTasks = async (d, node) => { await d.openNode(node); for (const t of ['а', 'б']) { await d.page.evaluate(() => document.querySelector('[data-testid="node-tasks"] button[aria-label="Добавить задачу"]')?.click()); await pause(80); await d.type('input[aria-label="Новая задача"]', t); await d.page.keyboard.press('Enter'); await pause(120); } await d.press('Закрыть заметку'); await pause(300); };
const u = await user(await owner(), 'phone');
const grid = (d, sel) => d.page.evaluate((s) => getComputedStyle(document.querySelector(s)).gridTemplateColumns.split(' ').length, sel);
const viewport = (page, v) => page.setViewport(v);

// --- Телефон 390×844 ---
const m = await device({ phone: true }); await m.login(u);
await m.create('Телефон'); await pause(600);
// 8.2.0 этап 4Б: колонки инструментов на телефоне нет — ни кнопки, ни состояния свёрнутости. Нижняя панель видна сразу.
assert.equal(await m.page.$('[data-testid="top-panel-toggle"]'), null, 'колонки и её кнопки на телефоне нет');
assert.ok(await m.page.$('[data-testid="phone-dock"]'), 'портрет: нижняя панель видна без раскрытия');
assert.equal(await m.page.evaluate(() => document.querySelector('[data-testid="mind-canvas"]').dataset.touch), 'true', 'холст знает, что это касание');
// Верхняя плавающая панель узла — снизу, кнопки ≥44×44.
const at = await m.nodeAt('Этап 1'); await m.tapAt(at.x, at.y);
await m.tid('node-toolbar');
const bar = await m.size('[data-testid="node-toolbar"]');
assert.equal(await m.page.$eval('[data-testid="node-toolbar"]', (e) => e.dataset.placement), 'bottom', 'панель плавает снизу');
assert(bar.bottom <= 844 && bar.top > 600 && bar.w >= 350, `панель снизу на всю ширину: ${JSON.stringify(bar)}`);
const small = await m.page.$$eval('[data-testid="node-toolbar"] button', (all) => all.filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect()).filter((r) => r.height < 43.5 || r.width < 43.5).length);
assert.equal(small, 0, 'кнопки панели не меньше 44×44');
// Узлы не меньше 60×60, текст от 16px, кольца крупнее на 20%.
await addTasks(m, 'Этап 1'); await m.wait(() => document.querySelector('[data-layer="nodes"] [data-ring]')); await pause(600);
const node = await m.page.evaluate(() => { const g = [...document.querySelectorAll('[data-node-id]')].find((x) => x.dataset.nodeText === 'Этап 1'); const r = g.getBoundingClientRect(), t = g.querySelector('foreignObject [data-node-label]'); return { w: +g.dataset.nodeW, h: +g.dataset.nodeH, sw: r.width, sh: r.height, font: parseFloat(getComputedStyle(t).fontSize) }; });
const zoom = await m.zoom();
await m.page.screenshot({ path: '/tmp/m2.png' });
assert(node.h >= 54 && node.w >= 60, `узел от 60 в единицах карты (рамка на 7 ниже): ${node.w}×${node.h}`);
assert(node.sh >= 44 && node.sw >= 44, `узел на экране удобен для пальца: ${node.sw}×${node.sh}`);
assert(node.font / zoom >= 16, `текст узла от 16px: ${node.font / zoom}`);
const ringScale = await m.page.$$eval('[data-ring-scale]', (all) => all.map((e) => Number(e.dataset.ringScale)));
assert(ringScale.length && ringScale.every((s) => s === 1.2), `кольца +20%: ${ringScale}`);
// «Ещё» раскрывает полный набор действий узла.
await m.page.evaluate(() => document.querySelectorAll('[data-testid="app-notice"] button[aria-label="Скрыть"]').forEach((b) => b.click())); await pause(200); // уведомления входа перекрывают низ экрана
await m.page.click('[data-testid="node-toolbar-more"]'); await pause(200);
assert.equal(await m.page.$eval('[data-testid="node-toolbar"]', (e) => e.dataset.expanded), 'true', '«Ещё» раскрыло панель узла');
// Чат на весь экран.
await m.tap('chat-toggle-button'); const chat = await m.size('[data-testid="chat-drawer"]');
assert(chat && chat.w >= 389 && chat.h >= 800, `чат полноэкранный: ${JSON.stringify(chat)}`); await m.tap('chat-toggle-button').catch(() => m.page.keyboard.press('Escape'));
await m.page.keyboard.press('Escape'); await pause(200);
await m.page.keyboard.press('Escape'); await m.page.mouse.click(200, 300); await pause(400);
// Стартовый экран: карточки в одну колонку, крупные кнопки.
await m.home();
assert.equal(await grid(m, '[data-testid="start-screen"] .preset-grid'), 1, 'шаблоны в одну колонку');
assert.equal(await grid(m, '[data-testid="start-screen"] .template-grid'), 1, 'свои карты в одну колонку');
// F5 на мобильном возвращает в ту же карту.
await m.card('Телефон'); await m.openCard('Телефон'); await m.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(800);
await m.reload(); if (await m.page.$('[data-testid="start-screen"]')) await m.card('Телефон'); await m.wait(() => document.querySelector('[data-layer="nodes"]')); await m.onMap('Этап 1');
assert(!(await m.page.$('[data-testid="start-screen"]')), 'после F5 мы в той же карте');

// --- Планшет 820×1180, вертикально ---
const tabletUA = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const t = await device({ viewport: { width: 820, height: 1180, isMobile: true, hasTouch: true }, userAgent: tabletUA });
await t.tid('start-screen');
assert.equal(await t.page.evaluate(() => { const w = window.innerWidth; return w >= 768 && w <= 1024; }), true, 'ширина планшета');
assert.equal(await grid(t, '[data-testid="start-screen"] .preset-grid'), 2, 'планшет: шаблоны в 2 колонки');
assert.equal(await t.page.evaluate(() => { const u = navigator.userAgent; return /iPad|Tablet/.test(u) && 'ontouchstart' in window; }), true, 'user-agent планшета виден скрипту');
await t.create('Планшет'); await pause(500);
const ta = await t.nodeAt('Этап 1'); await t.tapAt(ta.x, ta.y); await t.tid('node-toolbar');
assert.equal(await t.page.$eval('[data-testid="node-toolbar"]', (e) => e.dataset.placement), 'bottom', 'планшет вертикально — как мобильный');
await addTasks(t, 'Этап 1'); await t.wait(() => document.querySelector('[data-layer="nodes"] [data-ring]')); await pause(600);
assert((await t.page.$$eval('[data-ring-scale]', (all) => all.map((e) => Number(e.dataset.ringScale)))).every((s) => s === 1.1), 'кольца на планшете +10%');
// Поворот: 1180×820 — как десктоп, без перезагрузки.
await t.page.evaluate(() => { window.__samePage = 1; });
await viewport(t.page, { width: 1180, height: 820, isMobile: true, hasTouch: true }); await pause(700);
assert.equal(await t.page.evaluate(() => window.__samePage), 1, 'без перезагрузки');
assert.equal(await t.page.$eval('[data-testid="node-toolbar"]', (e) => e.dataset.placement), 'top', 'планшет горизонтально — как десктоп');
await viewport(t.page, { width: 820, height: 1180, isMobile: true, hasTouch: true }); await pause(600);
assert.equal(await t.page.$eval('[data-testid="node-toolbar"]', (e) => e.dataset.placement), 'bottom', 'обратно в портрет');
// Кабинет на телефоне: вкладки в одну колонку, поля от 16px.
await m.page.keyboard.press('Escape'); await pause(200); await m.tap('account-chip'); await m.tid('cabinet-tabs');
const tabs = await m.page.$$eval('[data-testid="cabinet-tabs"] button', (all) => all.map((b) => b.getBoundingClientRect()).map((r) => Math.round(r.left)));
assert(new Set(tabs).size === 1 && tabs.length >= 6, `вкладки кабинета в одну колонку: ${tabs}`);
await m.page.keyboard.press('Escape');

// --- Десктоп 1400×900: всё как раньше ---
const k = await device();
await k.create('Десктоп'); await pause(400);
await k.selectNode('Этап 1'); await k.tid('node-toolbar');
assert.equal(await k.page.$eval('[data-testid="node-toolbar"]', (e) => e.dataset.placement), 'top', 'на десктопе панель сверху');
assert.equal(await k.page.evaluate(() => document.querySelector('[data-testid="mind-canvas"]').dataset.touch), 'false');
await k.home();
assert.equal(await grid(k, '[data-testid="start-screen"] .preset-grid'), 4, 'десктоп: 4 колонки шаблонов');
assert.equal(await k.page.$$eval('[data-ring-scale]', (all) => all.length), 0);
await finish('мобильный (1 колонка, 44×44, нижняя панель, чат на весь экран, F5), планшет (2 колонки, поворот без перезагрузки), десктоп как прежде', done);
