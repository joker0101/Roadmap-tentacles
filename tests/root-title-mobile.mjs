// 8.08 (пункт 5). На телефоне и iPad заголовок центра карты виден и выделяется (HTML-подпись), не пропадает.
// 8.2.0 этап 4Б: на телефоне заголовок центра ниже шапки 48px.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['ipad', { width: 820, height: 1180 }]]) {
  const u = await user(await owner(), `root${name}`);
  const d = await device({ phone: true, viewport: { ...viewport, isMobile: true, hasTouch: true } }); // сенсорная эмуляция: и телефон, и планшет
  await d.login(u); await d.create('Голова карты'); await pause(1200);
  await d.page.waitForFunction(() => !!document.querySelector('[data-node-id][data-node-text="Голова карты"]'), { polling: 200, timeout: 8000 }).catch(() => {});
  const info = await d.page.evaluate(() => {
    const root = [...document.querySelectorAll('[data-node-id]')].find((g) => g.dataset.nodeText.replace(/\s/g, '') === 'Головакарты');
    if (!root) return null;
    const fo = root.parentElement?.querySelector('foreignObject div[data-tr-original]') ?? document.querySelector('[data-tr-original="Голова карты"]');
    if (!fo) return { found: false };
    const r = fo.getBoundingClientRect();
    return { found: true, text: fo.innerText.replace(/\s+/g, ' ').trim(), visible: r.width > 0 && r.height > 0, inside: r.right <= window.innerWidth + 1 && r.left >= -1, top: r.top };
  });
  assert.ok(info, `${name}: центр карты не найден на холсте`);
  assert.ok(info.found, `${name}: заголовок центра не отрисован (нет HTML-подписи)`);
  assert.ok(info.text.includes('Голова карты'), `${name}: текст заголовка «${info.text}»`);
  assert.ok(info.visible && info.inside, `${name}: заголовок центра не виден на экране`);
  // 8.2.0 этап 4Б: на телефоне шапка 48px сверху — заголовок центра не должен попадать под неё.
  if (name === 'phone') {
    const hb = await d.page.evaluate(() => document.querySelector('[data-testid="top-header"]')?.getBoundingClientRect().bottom ?? 0);
    assert.ok(info.top >= hb - 1, `${name}: заголовок центра под шапкой: top ${info.top} < ${hb}`);
  }
  await d.page.close().catch(() => {});
}
await finish('заголовок центра виден на телефоне и iPad и выделяется', done);
