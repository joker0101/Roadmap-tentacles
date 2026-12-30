// 8.2.5 (п.4). Баннер ошибки синхронизации закреплён у нижнего края целиком внутри окна, а не уезжает вверх справа.
import { assert, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'banner825'), d = await device();
await d.login(u); await d.create('Баннер'); await pause(1200);
const projectId = await d.page.evaluate(() => new URLSearchParams(location.search).get('project') ?? '');
for (const detail of [
  { projectId, kind: 'paused', message: 'Сервер отклонил правку (ошибка 400): Неподдерживаемая правка карты (node:n1: after). Правки сохранены на этом устройстве — «Повторить», «Перечитать» или «Сохранить локальную копию».' },
]) {
  await d.page.evaluate((x) => window.dispatchEvent(new CustomEvent('tentacles:sync-paused', { detail: x })), detail);
  await d.wait(() => document.querySelector('[data-testid="sync-banner"]'));
  const box = await d.page.$eval('[data-testid="sync-banner"]', (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, pos: cs.position, h: window.innerHeight, w: window.innerWidth, btns: [...e.querySelectorAll('button')].map((b) => b.getBoundingClientRect().right <= window.innerWidth + 1) }; });
  assert.equal(box.pos, 'fixed', 'баннер не закреплён');
  assert.ok(box.bottom <= box.h + 1 && box.top >= 0, `баннер вылез за экран по вертикали: ${JSON.stringify(box)}`);
  assert.ok(box.left >= 0 && box.right <= box.w + 1, `баннер вылез по горизонтали: ${JSON.stringify(box)}`);
  assert.ok(box.bottom > box.h / 2, `баннер не у нижнего края: ${JSON.stringify(box)}`);
  assert.ok(box.btns.every(Boolean), 'кнопка баннера вне окна');
  await d.page.evaluate(() => window.dispatchEvent(new CustomEvent('tentacles:sync-resumed', { detail: { projectId: '' } })));
}
await finish('баннер синхронизации внизу окна целиком; кнопки видны', null);
