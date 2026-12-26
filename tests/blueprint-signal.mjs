// 8.09 П6. Чертёж: бегущий сигнал вдоль выбранной ветки; при prefers-reduced-motion импульса нет.
import { assert, done, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'bpsignal'), d = await device();
await d.login(u); await d.create('Сигнал'); await pause(1500);
await d.page.click('button[aria-label="Стили и оформление карты"]'); await d.tid('style-panel'); await pause(300);
await d.page.click('[data-testid="style-panel"] button[aria-label="Стиль Чертёж"]'); await pause(500);
// Тест выполняется с prefers-reduced-motion по умолчанию: включаем «без ограничений», чтобы проверить сам импульс.
await d.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
await d.selectNode('Этап 1'); await pause(600);

const signals = () => d.page.$$eval('[data-blueprint-signal="true"]', (ps) => ps.map((p) => ({ anim: getComputedStyle(p).animationName, dash: getComputedStyle(p).strokeDasharray })));
const s1 = await signals();
assert.ok(s1.length >= 1, 'у выбранной ветки нет бегущего сигнала');
assert.ok(s1.every((s) => s.anim === 'bp-signal'), `сигнал не анимируется: ${JSON.stringify(s1)}`);
// Сигнал только на ветках выбранного узла: не на всех ветках карты.
const total = await d.page.$$eval('path[data-edge-child]', (ps) => ps.length);
assert.ok(s1.length < total, `сигнал на всех ветках (${s1.length} из ${total}), а должен быть на выбранной`);

// Reduced motion: импульс выключается сразу, без перезагрузки.
await d.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await pause(500);
const s2 = await signals();
assert.equal(s2.length, 0, `при reduced-motion импульс остался: ${s2.length}`);

// Вернули движение: импульс снова есть.
await d.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
await pause(500);
assert.ok((await signals()).length >= 1, 'импульс не вернулся после выключения reduced-motion');

await finish('чертёж: сигнал бежит по выбранной ветке, при reduced-motion выключается, без него на всех ветках', done);
