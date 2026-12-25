// 8.07 · 1.3. Календарь — раздел стартового экрана, а в карте иконка рядом с фильтрами.
import { assert, done, owner, user } from './lib-807.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'calplace'), d = await device(); await d.login(u);
const tab = await d.tid('start-calendar'); assert.deepEqual(await tab.evaluate((e) => [e.getAttribute('role'), getComputedStyle(e).position, Boolean(e.closest('nav'))]), ['tab', 'static', true]);
await d.tap('start-calendar'); await d.tid('calendar-view');
assert.deepEqual(await d.page.$eval('[data-testid="calendar-view"]', (e) => [e.getAttribute('role'), e.getAttribute('aria-modal'), getComputedStyle(e).position, Boolean(e.closest('[data-testid="start-screen"]'))]), ['tabpanel', null, 'static', true]);
assert.equal(await d.page.$('[data-testid^="preset-card-"]'), null, 'раздел занимает место карт'); await d.page.screenshot({ path: '/tmp/caltab.png' });
await d.tap('start-maps'); await d.tid('preset-card-game'); assert.equal(await d.page.$('[data-testid="calendar-view"]'), null);
await d.create('Место'); await pause(500);
const bar = await d.page.evaluate(() => { const b = document.querySelector('button[aria-label="Календарь"]'); return { near: ['Все', 'В работе', 'Готово', 'Вопросы', 'Сроки'].every((l) => b.parentElement.querySelector(`button[aria-label="${l}"]`)), icon: Boolean(b.querySelector('svg')), text: b.innerText.trim(), count: document.querySelectorAll('button[aria-label="Календарь"]').length }; });
assert.deepEqual(bar, { near: true, icon: true, text: '', count: 1 }); await d.press('Календарь'); await d.tid('calendar-view'); await d.press('Закрыть календарь');
await finish('календарь: раздел на стартовом экране и иконка в панели карты', done);
