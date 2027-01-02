// 8.2.7 §3: «Сгенерировать иконку с ИИ» — превью до применения, санитайзер на пути, применение на 1 и 3 узла,
// один Ctrl+Z на все, сохранение после F5, честные ошибки при пустом и битом ответе.
import { randomUUID } from 'node:crypto';
import { assert, calls, done, ollama, owner, rows, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

await ollama({ down: false, mode: 'normal', delay: 0 });
const u = await user(await owner(), 'svgicon');
const title = 'Иконки SVG';
const id = randomUUID();
const node = (nid, text, parentId, children = []) => ({ id: nid, parentId, text, children, status: 'none' });
const doc = {
  id, title, rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
  nodes: {
    r: node('r', 'Корень', null, ['a', 'b', 'c']),
    a: node('a', 'Ветка А', 'r'), b: node('b', 'Ветка Б', 'r'), c: node('c', 'Ветка В', 'r'),
  },
};
await u.go('import', { maps: [doc] });

const d = await device();
await d.login(u); await pause(1000); await d.openCard(title); await pause(1500);
const page = d.page;
const at = (t) => page.evaluate((text) => {
  const el = [...document.querySelectorAll('svg text, svg tspan')].find((e) => e.textContent.trim() === text);
  if (!el) return null;
  const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, t);
const clickNode = async (t, ctrl = false) => {
  const p = await at(t); assert.ok(p, `на карте нет «${t}»`);
  if (ctrl) await page.keyboard.down('Control');
  await page.mouse.click(p.x, p.y);
  if (ctrl) await page.keyboard.up('Control');
  await pause(400);
};
const stored = async () => {
  const [r] = await rows('select p.document from board_projects p join board_members m on m.project_id=p.id where m.profile_id=$1 and p.id=$2 order by p.revision desc limit 1', [u.id, id]);
  return r.document.nodes;
};
// Иконка узла: открытый customSvg или шифртекст customSvgEnc (если карта зашифрована).
const svgOf = (n) => n?.customSvg ?? n?.customSvgEnc ?? null;
/** Ждём, пока у всех узлов ids появится иконка (в открытой или зашифрованной форме). */
const waitSvg = async (ids, label) => {
  let n = null;
  for (let i = 0; i < 60; i += 1) {
    n = await stored();
    if (ids.every((k) => svgOf(n[k]))) return n;
    await pause(300);
  }
  assert.fail(`${label}: ${JSON.stringify(ids.map((k) => svgOf(n[k])))}`);
};
const openIcon = async () => {
  await page.click('button[title="Иконка ветки"]'); await pause(300);
  await page.waitForSelector('[data-testid="icon-svg-ai"]', { visible: true, timeout: 8000 });
};
/** Нажать «Сгенерировать»; при первом запуске кнопка сначала показывает согласие, затем нужен второй клик. */
const generate = async () => {
  await page.evaluate(() => document.querySelector('[data-testid="icon-svg-ai"]').click());
  await pause(300);
  if (await page.$('[data-testid="ai-allow"]')) {
    await page.evaluate(() => document.querySelector('[data-testid="ai-allow"]').click()); await pause(300);
    await page.evaluate(() => document.querySelector('[data-testid="icon-svg-ai"]').click());
  }
};
const press = async (key) => { await page.keyboard.down('Control'); await page.keyboard.press(key); await page.keyboard.up('Control'); await pause(500); };

// 1) Один узел: превью до применения, вредоносное срезано, применение, сохранение после F5.
await clickNode('Ветка А');
await openIcon();
await generate();
await page.waitForSelector('[data-testid="icon-svg-apply"]', { visible: true, timeout: 10000 });
// Проверяем разметку самой иконки; текст «Убрано небезопасное: …» — это перечень срезанного, он в разметку не входит.
const preview = await page.$eval('[data-testid="icon-svg-preview"]', (e) => ({ html: [...e.querySelectorAll('svg')].map((s) => s.outerHTML).join('').toLowerCase(), text: e.textContent }));
assert.equal(await page.$$eval('[data-testid="icon-svg-item"]', (l) => l.length), 1, 'одно превью на один узел');
assert.ok(preview.html.includes('<circle'), 'в превью видна безопасная фигура');
for (const bad of ['script', 'onload', 'onclick', 'href', 'evil', 'alert', '<text']) assert.equal(preview.html.includes(bad), false, `в превью не должно быть «${bad}»`);
assert.match(preview.text, /Убрано небезопасное/, 'честно сказано, что убрано');
assert.equal((await calls()).filter((c) => /SVG-иконку/.test(c.body?.prompt ?? '')).length, 1, 'ИИ вызван один раз');
// До нажатия «Применить» карта не меняется.
assert.equal(svgOf((await stored()).a), null, 'до применения иконки в карте нет');
await page.evaluate(() => document.querySelector('[data-testid="icon-svg-apply"]').click());
const one = await waitSvg(['a'], 'иконка узла сохранилась');
const a1 = svgOf(one.a);
if (one.a.customSvg) {
  assert.ok(a1.startsWith('<svg width="24" height="24" viewBox="0 0 24 24">'), 'в карте только очищенный канонический SVG');
  assert.equal(/script|onload|onclick|href|evil/.test(a1), false, 'в карте нет вредоносного');
}
await page.waitForFunction(() => !document.querySelector('[data-testid="icon-dialog"]'), { timeout: 5000 }).catch(() => {});
await d.reload(); await pause(800);
if (await page.$('[data-testid="start-screen"]')) await d.openCard(title);
await pause(800);
assert.ok(await page.$('[data-testid="svg-icon-rendered"]'), 'после F5 иконка видна на карте');

// 2) Три выделенных узла: одна правка; один Ctrl+Z убирает иконки всех трёх, Ctrl+Y возвращает.
await clickNode('Ветка А'); await clickNode('Ветка Б', true); await clickNode('Ветка В', true);
await openIcon();
await generate();
await page.waitForSelector('[data-testid="icon-svg-apply"]', { visible: true, timeout: 12000 });
assert.equal(await page.$$eval('[data-testid="icon-svg-item"]', (l) => l.length), 3, 'по превью на каждый из трёх узлов');
assert.match(await page.$eval('[data-testid="icon-svg-apply"]', (e) => e.textContent), /3 узлам/, 'кнопка говорит про три узла');
await page.evaluate(() => document.querySelector('[data-testid="icon-svg-apply"]').click());
await waitSvg(['a', 'b', 'c'], 'три узла получили иконку');
await press('z');
// Откат уходит на сервер с небольшой задержкой: опрашиваем, а не читаем один раз.
let afterUndo = null;
for (let i = 0; i < 60 && !(afterUndo && !svgOf(afterUndo.b) && !svgOf(afterUndo.c)); i += 1) { afterUndo = await stored(); if (!(!svgOf(afterUndo.b) && !svgOf(afterUndo.c))) await pause(300); }
assert.equal(svgOf(afterUndo.b), null, 'Ctrl+Z: у «Ветки Б» иконки нет');
assert.equal(svgOf(afterUndo.c), null, 'Ctrl+Z: у «Ветки В» иконки нет');
assert.ok(svgOf(afterUndo.a), 'Ctrl+Z одной правкой откатил только последнюю массовую правку: «Ветка А» осталась с прежней иконкой');
await press('y');
await waitSvg(['a', 'b', 'c'], 'Ctrl+Y вернул иконки трёх узлов');

// 3) 8.2.7: пустой и битый ответ ИИ — три повтора, затем иконка из библиотеки. Ошибок пользователю нет.
await clickNode('Ветка В');
const cBefore = svgOf((await stored()).c);
await openIcon();
for (const mode of ['svg-empty', 'svg-bad']) {
  await ollama({ down: false, mode, delay: 0 });
  await page.evaluate(() => document.querySelector('[data-testid="icon-svg-ai"]').click());
  await page.waitForSelector('[data-testid="icon-svg-item"] [data-testid="icon-svg-redraw"]', { visible: true, timeout: 20000 });
  assert.equal(await page.$('[data-testid="icon-svg-preview"] [role="alert"]'), null, `режим ${mode}: ошибок пользователю не показываем`);
  assert.match(await page.$eval('[data-testid="icon-svg-item"]', (e) => e.textContent), /Из библиотеки/, `режим ${mode}: иконка из библиотеки`);
  assert.ok(await page.$('[data-testid="icon-svg-apply"]'), `режим ${mode}: кнопка «Применить» есть`);
  await page.evaluate(() => document.querySelector('[data-testid="icon-svg-cancel"]').click()); await pause(200);
  assert.equal(svgOf((await stored()).c), cBefore, `режим ${mode}: отмена не меняет иконку`);
  await page.evaluate(() => document.querySelector('[data-testid="icon-svg-ai"]').click());
  await pause(200);
}
await ollama({ down: false, mode: 'normal', delay: 0 });
await page.keyboard.press('Escape'); await pause(300);
assert.equal(svgOf((await stored()).c), cBefore, 'после ошибок иконка «Ветки В» не изменилась');

await finish('иконка из ИИ: превью до применения, вредоносное срезано, один и три узла одной правкой, Ctrl+Z, F5, без ошибок пользователю: библиотечная подстановка и отмена', done);
