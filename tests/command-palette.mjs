// 8.06 · 4.2. Ctrl+K: команды, карты и узлы на стартовом экране и в карте, в русской раскладке тоже.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'palette'), d = await device(); await d.login(u); await d.create('Первая'); await d.editNode('Этап 1', 'Ёлочный узел'); await pause(700); await d.home(); await d.create('Вторая');
const k = async () => { await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control'); await pause(150); };
const items = () => d.page.$$eval('[data-testid="palette-item"]', (e) => e.map((x) => x.innerText.split('\n')[0]));
const has = async (id) => Boolean(await d.page.$(`[data-testid="${id}"]`));
await k(); await d.tid('command-palette'); await d.page.screenshot({ path: '/tmp/palette.png' }); assert((await items()).includes('Новый узел')); assert((await items()).includes('Первая'));
await k(); assert.equal(await has('command-palette'), false, 'повторное Ctrl+K закрывает');
await k(); await d.page.keyboard.type('диагр'); await d.page.keyboard.press('Enter'); await d.tid('gantt-view'); await k(); assert.equal(await has('command-palette'), false, 'поверх окна не открывается'); await d.press('Закрыть диаграмму');
// Узел другой карты: ищется без учёта «ё» и регистра.
await k(); await d.page.keyboard.type('елочный'); assert.deepEqual(await items(), ['Ёлочный узел']); await d.page.keyboard.press('Enter'); await d.wait(() => document.title.startsWith('Первая')); await d.tid('node-tasks');
await d.home(); await k(); await d.page.keyboard.type('втор'); await d.page.keyboard.press('Enter'); await d.wait(() => document.title.startsWith('Вторая'));
await d.home(); await d.page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'л', code: 'KeyK', ctrlKey: true, bubbles: true }))); await d.tid('command-palette'); await d.page.keyboard.type('шаблон'); await d.page.keyboard.press('ArrowDown'); await d.page.keyboard.press('Enter'); await d.wait(() => { const r = document.querySelector('[data-testid="preset-card-gamedev"]')?.getBoundingClientRect(); return r && r.top >= 0 && r.top < innerHeight; });
await finish('Ctrl+K находит команды, карты и узлы и открывает их', done);
