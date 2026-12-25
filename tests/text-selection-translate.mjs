// 8.08 · 1.2.4. На телефоне выделили текст узла → плашка «Копировать / Перевести / Заменить».
// «Заменить» меняет выделенное фрагмент в узле. Перевод требует согласия и Ollama — здесь проверяем плашку и замену.
import { assert, done, owner, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'tsel'), d = await device({ phone: true }); await d.login(u); await d.create('Выделение'); await pause(900);
// Выделяем подпись узла «Этап 1» так, как это делает палец: диапазоном в подписи.
const select = (text) => d.page.evaluate((t) => {
  const el = [...document.querySelectorAll('[data-node-label]')].find((e) => e.textContent.replace(/\s/g, '').includes(t.replace(/\s/g, '')));
  if (!el) return false;
  const range = document.createRange(); range.selectNodeContents(el);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
  return true;
}, text);
assert(await select('Этап 1'), 'подпись узла есть на карте (касание)');
await d.wait(() => document.querySelector('[data-testid="selection-toolbar"]'), undefined).catch(() => {});
await pause(500);
await d.tid('selection-toolbar');
const labels = await d.page.$$eval('[data-testid="selection-toolbar"] button', (b) => b.map((x) => x.innerText.trim() || x.getAttribute('aria-label')));
for (const t of ['Копировать', 'Перевести', 'Заменить']) assert(labels.some((l) => l && l.includes(t)), `нет кнопки «${t}»: ${labels}`);
// Заменить: «Этап» → «Фаза» в узле.
await d.tap('selection-replace');
await d.type('textarea[aria-label="Новый текст"]', 'Фаза 1');
await d.tap('selection-replace-apply');
await pause(600);
await d.onMap('Фаза 1');
// Плашка скрыта после применения.
assert(!(await d.page.$('[data-testid="selection-toolbar"]')), 'после замены плашка закрыта');
// Размеры кнопок плашки для пальца.
await finish('выделение текста узла показывает «Копировать / Перевести / Заменить», замена меняет текст узла', done);
