// 8.06 · 3.4. Окно истории: миниатюра, сравнение двух версий, снимок и возврат.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { compareMaps } = await import('../src/collab/compare.ts');
const base = { title: 'К', layout: 'balanced', links: [], appearance: {}, nodes: { r: { id: 'r', text: 'К', status: 'none', children: ['a', 'b'] }, a: { id: 'a', text: 'А', status: 'todo', children: [], tasks: [{ id: 't', text: 'x', done: false }] }, b: { id: 'b', text: 'Б', status: 'none', children: [] } } };
const next = structuredClone(base); delete next.nodes.b; next.nodes.r.children = ['a', 'c']; next.nodes.c = { id: 'c', text: 'В', status: 'none', children: [] }; Object.assign(next.nodes.a, { status: 'done', dueAt: '2026-12-31' }); next.nodes.a.tasks[0].done = true;
assert.deepEqual(compareMaps(base, next).map((c) => [c.kind, c.text, c.details]), [['changed', 'А', 'статус: нужно сделать → готово; срок: нет → 31.12.2026; задачи: 0/1 → 1/1'], ['removed', 'Б', undefined], ['added', 'В', undefined]]); assert.deepEqual(compareMaps(base, base), []);
const u = await user(await owner(), 'history'), d = await device(); await d.login(u); await d.create('Прошлое'); await pause(2500);
await d.editNode('Этап 1', 'Новый этап'); await pause(2500);
const map = (await u.go('directory')).projects.find((p) => p.keyVersion > 0), before = (await u.go(`projects/${map.id}`)).revision;
await d.press('Файл'); await d.press('История версий'); await d.tid('history-window'); await d.tid('history-preview');
// 8.2.4: эскиз занимает почти всю правую часть (не 208 px) и не рисует чёрную рамку вокруг узлов.
const pv = await d.page.$eval('[data-testid="history-preview"]', (e) => ({ h: e.getBoundingClientRect().height, src: e.getAttribute('src') }));
assert.ok(pv.h >= 300, `эскиз низкий: ${pv.h}px`);
assert.match(decodeURIComponent(pv.src), /node-halo" fill="transparent"/, 'ореол узла без заливки: в эскизе будет чёрная рамка');
const win = await d.page.$eval('[data-testid="history-window"]', (e) => e.getBoundingClientRect().height / window.innerHeight);
assert.ok(win >= 0.9, `окно истории ниже 90% экрана: ${win.toFixed(2)}`);
await d.press('Сделать снимок'); await d.wait(() => [...document.querySelectorAll('[data-testid="history-item"]')].some((e) => e.dataset.key.startsWith('b')));
const versions = await d.page.$$eval('[data-testid="history-item"]', (e) => e.map((x) => x.dataset.key).filter((k) => k.startsWith('v'))); assert(versions.length >= 2, versions.join());
await d.press('Сравнить две'); const click = (key) => d.page.evaluate((k) => document.querySelector(`[data-testid="history-item"][data-key="${k}"]`).click(), key);
for (const k of await d.page.$$eval('[data-testid="history-item"][aria-pressed="true"]', (e) => e.map((x) => x.dataset.key))) await click(k);
await click(versions.at(-1)); await pause(100); await click(versions[0]); await d.tid('history-diff'); await d.has('«Этап 1» → «Новый этап»'); await d.wait(() => document.querySelectorAll('[data-testid="history-preview"]').length === 2); await d.page.screenshot({ path: '/tmp/hist.png' });
await d.press('Сравнить две'); await click(versions.at(-1)); await d.press('Вернуть', '[data-testid="history-window"]'); await d.has('Вернуть эту версию?'); await d.press('Вернуть', '[role="alertdialog"]');
await d.wait((n) => document.querySelectorAll('[data-testid="history-item"][data-key^="v"]').length > n, versions.length); assert.equal((await u.go(`projects/${map.id}`)).revision, before + 1);
await d.press('Закрыть историю'); await d.onMap('Этап 1');
await finish('история версий: миниатюра, сравнение, снимок и возврат', done);
