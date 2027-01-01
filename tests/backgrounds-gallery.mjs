// 8.07 · 2.1. Галерея фонов: выбор меняет фон у обоих, хранится в карте открыто и переживает F5.
import { assert, done, owner, rows, user } from './lib-807.mjs';
import { device, finish, pause } from './lib-browser.mjs';
// Анкета показывается один раз на устройство через 30 с после загрузки: в этом тесте она не нужна.
// Отмечаем её показанной и перезагружаем страницу, чтобы таймер показа не стартовал без отметки.
const markSurveySeen = async (d) => { await d.page.evaluate(() => { try { localStorage.setItem('tentacles-survey-v1', '1'); } catch { /* нет хранилища */ } }); await d.page.reload(); await pause(500); };
const u = await user(await owner(), 'bg'), a = await device(); await markSurveySeen(a); await a.login(u); await a.create('Фон'); await pause(2500);
const b = await device(); await markSurveySeen(b); await b.login(u); await b.card('Фон'); await b.openCard('Фон'); await b.onMap('Этап 1'); await pause(1500);
// Анкета (один показ на пользователя) может открыться поверх карты у нового клиента: закрываем её штатной кнопкой.
const now = (d) => d.page.evaluate(() => document.querySelector('[data-testid="map-svg"] [data-background]')?.dataset.background ?? null);
const doc = async () => (await rows('select p.document from board_projects p join board_members m on m.project_id=p.id where m.profile_id=$1 order by p.revision desc limit 1', [u.id]))[0].document;
assert.equal(await now(a), 'dots'); await a.press('Оформление').catch(() => a.page.click('button[title*="формление"]')); await a.tid('background-gallery');
const ids = await a.page.$$eval('[data-testid="background-gallery"] button', (all) => all.map((e) => e.dataset.testid.slice(11)));
for (const id of ['dots', 'grid', 'blueprint', 'space', 'organic', 'circuit', 'paper', 'dark-plain']) assert(ids.includes(id), id);
for (const id of ids) { await a.tap(`background-${id}`); assert.equal(await now(a), id === 'plain' ? null : id); await a.page.screenshot({ path: `/tmp/bg-${id}.png` }); const o = await a.page.evaluate(() => Number(document.querySelector('[data-testid="map-svg"] pattern g')?.getAttribute('opacity') ?? .1)); assert(o >= .06 && o <= .12, `${id}: ${o}`); }
await a.tap('background-space'); await b.wait(() => document.querySelector('[data-testid="map-svg"] [data-background="space"]')); await pause(500);
const saved = await doc(); assert.equal(saved.appearance.background, 'space', 'фон в документе открыт'); assert(!JSON.stringify(saved).includes('Этап 1'), 'тексты зашифрованы');
// Одновременный выбор: побеждает последний, конфликта нет.
await b.press('Оформление').catch(() => b.page.click('button[title*="формление"]')); await Promise.all([a.tap('background-circuit'), b.tap('background-paper')]); await pause(5000);
assert.equal(await now(a), await now(b)); assert.equal((await doc()).appearance.background, await now(a)); assert(!(await a.text()).includes('Конфликт') && !(await b.text()).includes('Конфликт'));
const last = await now(a); await b.reload(); if (await b.page.$('[data-testid="start-screen"]')) { await b.card('Фон'); await b.openCard('Фон'); } await b.onMap('Этап 1'); assert.equal(await now(b), last);
// Стиль щупалец остаётся личным.
await a.page.click('button[aria-label="Стиль Неон"]'); await pause(2500); assert.notEqual((await doc()).appearance.style, 'neon');
await finish('фоны меняются у всех участников, сохраняются в карте, стиль остаётся личным', done);
