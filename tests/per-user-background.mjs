// 8.09 П5. Личный фон поверх общего документа: меняет только вид владельца, общий фон карты не трогает, сохраняется после перезагрузки, сбрасывается.
import { assert, done, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'bgpref'), d = await device();
await d.login(u); await d.create('Личный фон'); await pause(1500);

const openStyle = async () => {
  if (await d.page.$('[data-testid="style-panel"]')) return;
  await d.page.click('button[aria-label="Стили и оформление карты"]'); await d.tid('style-panel'); await pause(300);
};
// Фоны, которые реально нарисованы на карте (мини-образцы в галерее не считаем).
const canvasBgs = () => d.page.evaluate(() => [...document.querySelectorAll('[data-background]')].filter((e) => !e.closest('[data-testid="style-panel"]')).map((e) => e.dataset.background));
const sharedChecked = () => d.page.$eval('[data-testid="background-gallery"] [aria-checked="true"]', (e) => e.dataset.testid);
const prefs = () => d.page.evaluate(async () => (await fetch('/api/board/user-prefs', { credentials: 'same-origin' })).json());

await openStyle();
assert.equal(await sharedChecked(), 'background-dots', 'стартовый общий фон — точки');
assert.match(await d.page.$eval('[data-testid="personal-background"]', (e) => e.textContent), /только у вас/, 'пометка «только у вас» не видна');
assert.equal(await d.page.$eval('[data-testid="personal-background-select"]', (e) => e.value), '', 'личного фона ещё нет');

// Выбираем личный фон «Космос»: на карте он, общий фон в галерее прежний.
await d.page.select('[data-testid="personal-background-select"]', 'space');
await d.page.waitForFunction(() => document.querySelector('[data-testid="personal-background-select"]').value === 'space');
await pause(800);
let bgs = await canvasBgs();
assert.ok(bgs.includes('space') && !bgs.includes('dots'), `у владельца на карте должен быть личный фон: ${bgs}`);
assert.equal(await sharedChecked(), 'background-dots', 'личный фон не должен менять общий фон карты в галерее');
assert.equal((await prefs()).prefs?.background, 'space', 'личный фон не сохранён на сервере');

// Перезагрузка: личный фон остаётся.
await d.reload();
if (await d.page.$('[data-testid="start-screen"]')) await d.openCard('Личный фон');
await pause(1200);
bgs = await canvasBgs();
assert.ok(bgs.includes('space'), `после перезагрузки личный фон потерян: ${bgs}`);

// Сброс: «Как у карты» возвращает фон карты.
await openStyle();
await d.page.select('[data-testid="personal-background-select"]', '');
await d.page.waitForFunction(() => document.querySelector('[data-testid="personal-background-select"]').value === '');
await pause(800);
bgs = await canvasBgs();
assert.ok(bgs.includes('dots') && !bgs.includes('space'), `после сброса фон карты не вернулся: ${bgs}`);
assert.equal((await prefs()).prefs, null, 'после сброса запись личного фона должна исчезнуть');

await finish('личный фон виден только владельцу поверх общей карты, сохраняется после перезагрузки и сбрасывается', done);
