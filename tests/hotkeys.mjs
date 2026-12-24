// 8.06 · 4.3. N, F, Del, Ctrl+Z, Ctrl+Y; в полях ввода и под окнами не срабатывают; русская раскладка.
import { assert, done, owner } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';
await owner(); const d = await device(); await d.create('Клавиши');
const count = () => d.page.evaluate(() => Number(document.body.innerText.match(/0\/(\d+)/)?.[1] ?? -1)), nodes = () => d.page.$$eval('[data-node-id]', (e) => new Set(e.map((x) => x.dataset.nodeId)).size); assert(count);
const chord = async (code) => { await d.page.keyboard.down('Control'); await d.page.keyboard.press(code); await d.page.keyboard.up('Control'); await pause(500); };
const start = await nodes(); assert(start >= 3, `узлов ${start}`);
await d.selectNode('Этап 1'); await d.page.keyboard.press('KeyN'); await pause(500); await d.page.keyboard.type('nf'); await d.page.keyboard.press('Enter'); await pause(500); await d.onMap('Новая веткаnf'); assert.equal(await nodes(), start + 1, 'N добавляет один узел, буквы в поле не команды');
await d.page.keyboard.press('Delete'); await pause(900); if (await d.page.$('[role="alertdialog"]')) await d.page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"] button')].at(-1).click()); await pause(700); assert.equal(await nodes(), start, 'Del удаляет');
await chord('KeyZ'); assert.equal(await nodes(), start + 1, 'Ctrl+Z возвращает'); await chord('KeyY'); assert.equal(await nodes(), start, 'Ctrl+Y повторяет');
const zoom = () => d.page.evaluate(() => [...document.querySelectorAll('button, span')].map((e) => e.innerText?.trim()).find((t) => /^\d+%$/.test(t) && t !== '0%'));
await d.page.mouse.move(700, 600); await pause(100); const fit = async () => { await d.page.keyboard.press('KeyF'); await pause(500); return zoom(); }; const fitted = await fit();
await d.page.mouse.wheel({ deltaY: -600 }); await pause(500); assert.notEqual(await zoom(), fitted); assert.equal(await fit(), fitted, 'F вписывает карту');
await d.page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'т', code: 'KeyN', bubbles: true }))); await pause(500); await d.page.keyboard.press('Enter'); await pause(400); assert.equal(await nodes(), start + 1, 'N в русской раскладке');
await d.press('Диаграмма'); await d.page.keyboard.press('KeyN'); await pause(400); assert.equal(await nodes(), start + 1, 'под открытым окном клавиши молчат');
await finish('N, F, Del, Ctrl+Z и Ctrl+Y работают, в полях и под окнами не мешают', done);
