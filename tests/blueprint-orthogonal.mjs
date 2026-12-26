// 8.09 П6. Чертёж: ветки ортогональные (только H и V, без кривых), щупальца не качаются; «Органика» остаётся плавной.
import { assert, done, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'blueprint'), d = await device();
await d.login(u); await d.create('Чертёж'); await pause(1500);
const style = async (label) => {
  if (!(await d.page.$('[data-testid="style-panel"]'))) { await d.page.click('button[aria-label="Стили и оформление карты"]'); await d.tid('style-panel'); await pause(300); }
  await d.page.click(`[data-testid="style-panel"] button[aria-label="Стиль ${label}"]`); await pause(700);
};
const edges = () => d.page.$$eval('path[data-edge-child]', (ps) => ps.map((p) => ({ d: p.getAttribute('d') ?? '', route: p.dataset.route, animated: p.dataset.animated })));
const orthogonal = /^M -?[\d.]+ -?[\d.]+( [HV] -?[\d.]+)+$/;

await style('Чертёж');
let list = await edges();
assert.ok(list.length >= 2, `веток мало: ${list.length}`);
for (const e of list) {
  assert.ok(e.d && orthogonal.test(e.d), `ветка не ортогональна: «${e.d}»`);
  assert.equal(e.animated, 'false', 'на чертеже щупальца не должны качаться');
}
// Выбор ветки ничего не меняет по геометрии: по-прежнему только H и V.
await d.selectNode('Этап 1'); await pause(500);
list = await edges();
assert.ok(list.every((e) => orthogonal.test(e.d)), 'после выбора ветка на чертеже стала кривой');
assert.ok(list.every((e) => !e.d.includes('C')), 'кривые Безье в чертеже');

// Вертикальная раскладка: V-H-V тоже без кривых — если включена, проверяем её отдельно через data-route.
// Органика по-прежнему плавная: возвращаем стиль и проверяем, что кривые вернулись.
await style('Органика'); await pause(500);
list = await edges();
assert.ok(list.some((e) => /C/.test(e.d)), 'органика должна рисовать плавные ветки');

await finish('чертёж: ветки только H/V, без качания; выбор не ломает геометрию; органика плавная', done);
