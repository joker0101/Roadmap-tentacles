// 8.09 (пункт 11). Клик по версии открывает «Что нового в 8.1.0»; Esc и кнопка закрывают; текст совпадает с CHANGES.md.
import { readFileSync } from 'node:fs';
import { assert, done } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const d = await device({ phone: true, viewport: { width: 390, height: 844 } });
const page = d.page;
await page.goto(`${(process.argv[2] || 'http://127.0.0.1:8080').replace(/\/$/, '')}/`, { waitUntil: 'domcontentloaded' });
await d.tid('start-screen');

const btn = await d.tid('start-screen').then(() => page.waitForSelector('[aria-label="Что нового в версии 8.2.7"]', { visible: true, polling: 200, timeout: 8000 }));
// Телефон: плашка гостя внизу не должна закрывать версию; кнопка прокручивается в центр.
await btn.evaluate((e) => e.scrollIntoView({ block: 'center' })); await pause(200);
const covered = await btn.evaluate((e) => { const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(top === e || e.contains(top)); });
assert.equal(covered, false, 'версию перекрывает другой элемент');
await btn.click(); await pause(300);
const modal = await page.waitForSelector('[data-testid="changelog-modal"]', { visible: true, timeout: 5000 });
const titleText = await page.$eval('#changelog-title', (e) => e.textContent);
assert.ok(titleText.includes('8.2.7'), `заголовок: ${titleText}`);
const box = await modal.boundingBox();
assert.ok(box.x >= 0 && box.x + box.width <= 390 + 1, `окно вылезает за экран: ${JSON.stringify(box)}`);
const sections = await page.$$eval('[data-testid="changelog-modal"] h3', (hs) => hs.map((h) => h.textContent));
assert.deepEqual(sections, ['Добавлено', 'Изменено', 'Исправлено']);

// Текст из модуля совпадает с CHANGES.md (единый источник).
const md = readFileSync('CHANGES.md', 'utf8').split('## Версия 8.2.6')[0];
const items = await page.$$eval('[data-testid="changelog-modal"] li', (ls) => ls.map((l) => l.textContent));
for (const t of items) assert.ok(md.includes(t), `в CHANGES.md нет пункта: ${t}`);

await page.keyboard.press('Escape'); await pause(300);
assert.equal(await page.$('[data-testid="changelog-modal"]'), null, 'Esc не закрыл окно');
await btn.evaluate((e) => e.scrollIntoView({ block: 'center' })); await btn.click(); await pause(300);
await page.click('[aria-label="Закрыть"]'); await pause(300);
assert.equal(await page.$('[data-testid="changelog-modal"]'), null, 'кнопка «Закрыть» не сработала');
await finish('клик по версии открывает список 8.1.0 без обрезки; Esc и кнопка закрывают', done);
