// 8.2.6 §1 (приёмка, пункты 2–3). Драг ветки: её поддерево и корень идут за указателем без отставания (CDP).
import { assert, done, owner, randomUUID, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'dragins');
const nodes = {
  r: { id: 'r', parentId: null, text: 'Корень', children: ['p', 'c'], status: 'none' },
  p: { id: 'p', parentId: 'r', text: 'Ветка-родитель', children: ['a', 'b'], status: 'none', side: 'right', color: 'cyan' },
  a: { id: 'a', parentId: 'p', text: 'Первый брат', children: [], status: 'none' },
  b: { id: 'b', parentId: 'p', text: 'Второй брат', children: [], status: 'none' },
  c: { id: 'c', parentId: 'r', text: 'Приходящий', children: [], status: 'none', side: 'right', color: 'blue' },
};
await u.go('import', { maps: [{ id: randomUUID(), title: 'Вставка в зазор', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes }] });

const d = await device({ viewport: { width: 1400, height: 900 } }); const page = d.page;
await d.login(u); await pause(800);
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Это я'), { polling: 200, timeout: 5000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Это я')?.click()); await pause(300);
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes('Узлов: 4')), { polling: 200, timeout: 20000 });
await page.evaluate(() => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes('Узлов: 4')).querySelector('button.block').click());
await d.wait(() => document.querySelector('[data-layer="nodes"]')); await pause(900);

const rect = (id) => page.evaluate((i) => { const g = document.querySelector(`[data-node-id="${i}"]`); const r = g.querySelector('rect:not(.node-halo)').getBoundingClientRect(); return { cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, id);
const P = await rect('p');
const dx = 260, dy = 120;
const start = { x: Math.round(P.cx), y: Math.round(P.cy) };
const end = { x: start.x + dx, y: start.y + dy };
const ids = ['p', 'a', 'b', 'r'];
const frames = [];
const R0 = {}; for (const id of ['p', 'a', 'b', 'r']) R0[id] = await rect(id); // стартовые центры каждого узла
await page.mouse.move(start.x, start.y); await page.mouse.down();
for (let i = 1; i <= 24; i += 1) {
  const x = Math.round(start.x + dx * i / 24), y = Math.round(start.y + dy * i / 24);
  await page.mouse.move(x, y);
  await pause(16);
  // Кадр отрисован: два rAF подряд — раскладка React и холста успели применить это движение.
  await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))));
  const r = {}; for (const id of ids) r[id] = await rect(id);
  frames.push({ pointer: { x, y }, r });
}
await page.mouse.up(); await pause(900);

// Для каждого кадра: смещение узла на экране = смещение указателя (с точностью до 1.5 px). Без отставания.
const moving = frames.filter((f) => Math.abs(f.r.p.cx - frames[0].r.p.cx) > 2).length;
assert.ok(moving >= 20, `ветка не двигалась по кадрам: ${moving}`);
for (const id of ['p', 'a', 'b']) {
  let worst = 0;
  frames.forEach((f) => {
    const ex = f.pointer.x - start.x, ey = f.pointer.y - start.y;
    const gx = f.r[id].cx - R0[id].cx, gy = f.r[id].cy - R0[id].cy;
    worst = Math.max(worst, Math.hypot(gx - ex, gy - ey));
  });
  assert.ok(worst <= 1.5, `${id}: отставание от указателя до ${worst.toFixed(2)} px (нужно ≤1.5)`);
}
// Относительная геометрия поддерева не меняется во время драга: смещение a относительно p постоянно.
const rel = (f) => [f.r.a.cx - f.r.p.cx, f.r.a.cy - f.r.p.cy, f.r.b.cx - f.r.p.cx, f.r.b.cy - f.r.p.cy];
const r0 = rel(frames[0]);
frames.forEach((f, i) => {
  const r = rel(f);
  assert.ok(r.every((v, k) => Math.abs(v - r0[k]) <= 1.5), `кадр ${i}: геометрия поддерева сместилась: ${r.map((v) => v.toFixed(1))} vs ${r0.map((v) => v.toFixed(1))}`);
});
// Корень не отстаёт: его позиция стабильна (он не тянется за веткой, а сидит на месте раскладки).
const rootDrift = Math.max(...frames.map((f) => Math.hypot(f.r.r.cx - frames[0].r.r.cx, f.r.r.cy - frames[0].r.r.cy)));
assert.ok(rootDrift <= 1.5, `корень сдвинулся по кадрам на ${rootDrift.toFixed(2)} px`);
console.log('LAG ' + JSON.stringify({ кадров: frames.length, двигались: moving, корень_дрейф: +rootDrift.toFixed(2) }));

await finish('ПК: перетаскиваемая ветка и её поддерево идут за указателем без отставания (≤1.5 px на каждом кадре), геометрия поддерева неизменна, корень на месте', done);
