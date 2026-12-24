// 8.06 · 1.7. Гость: карты только на устройстве. После выхода карты аккаунта скрыты и возвращаются при входе.
import { assert, done, owner, rows, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const o = await owner(), u = await user(o, 'guest'), d = await device(), sent = [];
d.page.on('request', (r) => { if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()} ${(r.postData() ?? '').slice(0, 80)}`); });
const total = async () => (await rows('select count(*)::int as n from board_projects'))[0].n, before = await total();
await d.create('Гостевая карта'); await d.editNode('Этап 1', 'Секрет гостя'); await pause(4000); await d.home(); await d.tid('guest-note');
assert.deepEqual(sent, [], 'на сервер ничего не отправлено'); assert.equal(await total(), before);
await d.press('Сохранить в файл'); await d.reload(); await d.card('Гостевая карта');
// Вход: гостевая карта уходит в аккаунт. Выход: на экране её нет.
await d.login(u); for (let i = 0; i < 60 && (await total()) === before; i++) await pause(250); assert.equal(await total(), before + 1);
const signOut = async () => { await d.tap('account-chip'); await d.press('Устройства', '[data-testid="cabinet-tabs"]'); await d.press('Выйти на этом устройстве'); await d.press('Выйти', '[role="alertdialog"]'); await d.tid('guest-note'); await pause(1500); };
await signOut(); assert(!(await d.text()).includes('Гостевая карта'));
assert.equal(await d.page.$$eval('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]', (l) => l.length), 0);
assert(!(await d.page.evaluate(() => JSON.stringify(localStorage))).includes('Секрет гостя'));
await d.create('Снова гость'); await d.home(); await d.login(u); await d.card('Гостевая карта');
await finish('карты гостя не уходят на сервер, карты аккаунта после выхода скрыты', done);
