// 8.2.7 п.5 · Log фиксирует действия приложения: код, время, уровень, источник. Без текстов карт.
// Проверка: записи в localStorage, после F5, во вкладке Log владельца и в скачанном TXT; маркер текста узла отсутствует.
import { assert, done, owner, randomUUID, uniq } from './lib-806.mjs';
// Вкладка Log только у владельца (is_admin): входим владельцем, карту создаём им же.
import { device, finish, pause } from './lib-browser.mjs';

const MARK = 'МАРКЕР-ТЕКСТ-42';
const o = await owner();
const u = { login: `owner${uniq}`, password: 'owner-pass' };
const nodes = { r: { id: 'r', parentId: null, text: 'Корень', children: ['c'], status: 'none' }, c: { id: 'c', parentId: 'r', text: MARK, children: [], status: 'none' } };
await o.go('import', { maps: [{ id: randomUUID(), title: 'Журнал действий', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });

const d = await device({ viewport: { width: 1400, height: 900 } }); const page = d.page;
await page.evaluate(() => { try { localStorage.setItem('tentacles-survey-v1', '1'); } catch { /* */ } }); await page.reload(); await pause(500);
await d.login(u); await pause(800);
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Это я'), { polling: 200, timeout: 5000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Это я')?.click()); await pause(300);
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes('Узлов: 1')), { polling: 200, timeout: 20000 });
await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 1')).querySelector('button.block').click());
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

const entries = () => page.evaluate(() => JSON.parse(localStorage.getItem('tentacles-app-log-v1') ?? '[]'));
const before = (await entries()).length;

// Действия: добавить ветку (Tab у выбранного корня), сменить раскладку.
await d.selectNode('Корень'); await pause(300);
await page.keyboard.press('Tab'); await pause(700);
await page.evaluate(() => { const b = document.querySelector('button[title*="обе стороны"]'); b?.click(); }); await pause(700);

const mid = await entries();
const codes = mid.slice(before).map((e) => e.code);
assert.ok(codes.includes('node-add-child'), `нет записи о добавлении ветки: ${codes}`);
assert.ok(codes.includes('layout-change'), `нет записи о смене раскладки: ${codes}`);
const all = JSON.stringify(mid);
assert.ok(!all.includes(MARK), 'текст узла попал в журнал');
assert.ok(mid.every((e) => e.t && e.level && e.source && typeof e.code === 'string'), 'запись без времени/уровня/источника/кода');

// F5: записи на месте.
await page.reload(); await pause(900);
const afterF5 = await entries();
assert.ok(afterF5.length >= mid.length, `после F5 записи потерялись: ${afterF5.length} < ${mid.length}`);

// Вкладка Log владельца: записи видны, маркера нет.
await d.tap('account-chip'); await d.tid('cabinet-tabs'); await d.press('Log', '[data-testid="cabinet-tabs"]'); await pause(500);
await d.tid('app-log-view');
const shown = await page.$eval('[data-testid="app-log-view"]', (e) => e.textContent ?? '');
assert.ok(shown.includes('node-add-child'), 'вкладка Log не показывает добавление ветки');
assert.ok(!shown.includes(MARK), 'маркер узла виден во вкладке Log');

// Скачивание TXT: перехватываем Blob.
await page.evaluate(() => { window.__logBlobs = []; const orig = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__logBlobs.push(b); return orig(b); }; });
await page.evaluate(() => document.querySelector('[data-testid="app-log-download"]').click()); await pause(400);
const txt = await page.evaluate(async () => (window.__logBlobs.at(-1) ? await window.__logBlobs.at(-1).text() : ''));
assert.ok(txt.includes('node-add-child') && txt.includes('layout-change'), 'TXT не содержит действий');
assert.ok(!txt.includes(MARK), 'маркер узла попал в TXT');

await finish('Log: действия приложения видны во вкладке и в TXT, переживают F5, без текстов карт', done);
