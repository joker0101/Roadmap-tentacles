// 8.2.7 п.1 · «Дерево вправо» → «Карта в обе стороны»: ветви снова делятся на две стороны (не остаются справа из-за side).
import { assert, done, owner, randomUUID, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'laysides');
const nodes = { r: { id: 'r', parentId: null, text: 'Корень', children: [], status: 'none' } };
for (let i = 1; i <= 6; i++) { const id = `n${i}`; nodes[id] = { id, parentId: 'r', text: `Ветка ${i}`, children: [], status: 'none', side: 'right' }; nodes.r.children.push(id); }
await u.go('import', { maps: [{ id: randomUUID(), title: 'Стороны', rootId: 'r', layout: 'right', links: [], updatedAt: new Date().toISOString(), nodes }] });

const d = await device({ viewport: { width: 1400, height: 900 } }); const page = d.page;
await page.evaluate(() => { try { localStorage.setItem('tentacles-survey-v1', '1'); } catch { /* */ } }); await page.reload(); await pause(500);
await d.login(u); await pause(800);
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Это я'), { polling: 200, timeout: 5000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Это я')?.click()); await pause(300);
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes('Узлов: 6')), { polling: 200, timeout: 20000 });
await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 6')).querySelector('button.block').click());
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

const sides = () => page.evaluate(() => {
  const root = document.querySelector('[data-node-id="r"]'); const rx = +root.dataset.nodeX;
  return [...document.querySelectorAll('[data-node-id]')].filter((g) => g.dataset.nodeId !== 'r').map((g) => (+g.dataset.nodeX < rx ? 'L' : 'R')).join('');
});
const before = await sides();
assert.ok(!before.includes('L'), `в «Дерево вправо» все ветви должны быть справа: ${before}`);
await page.click('button[title*="обе стороны"]'); // из режима «дерево вправо» заголовок «Вернуться к карте в обе стороны»
await pause(1500);
const after = await sides();
assert.ok(after.includes('L') && after.includes('R'), `после «Карта в обе стороны» ветви не разделились: ${after}`);
await finish('дерево вправо → обе стороны: ветви делятся на две стороны', done);
