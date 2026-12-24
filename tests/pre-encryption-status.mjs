// 8.06 · 1.6. До активации — ни замков, ни «зашифровано»; после — «Зашифровано везде». Запускать на чистой базе.
import { assert, done, encryptServer, owner, recoveryKey, user } from './lib-805.mjs';
import { device, finish } from './lib-browser.mjs';
const o = await owner(), u = await user(o, 'status'), d = await device();
assert.equal((await u.go('keys')).serverEncrypted, false, 'нужна чистая база');
await d.login(u); await d.create('Карта статуса'); await d.home(); await d.card('Карта статуса');
const locks = () => d.page.$$eval('[aria-label="Карта зашифрована"]', (l) => l.length);
const tab = async () => { await d.tap('account-chip'); await d.press('Шифрование', '[data-testid="cabinet-tabs"]'); await d.tid('encryption-tab'); await new Promise((r) => setTimeout(r, 400)); return d.text(); };
assert.equal(await locks(), 0);
const before = await tab(); assert.match(before, /Локальная копия зашифрована; сервер ещё нет/); assert(!/Зашифровано везде|Все ваши карты на сервере зашифрованы|На сервере и в бэкапах лежит шифртекст/.test(before));
await recoveryKey(o); await encryptServer(o); await d.reload();
await d.card('Карта статуса'); await d.wait(() => document.querySelectorAll('[aria-label="Карта зашифрована"]').length > 0);
assert.match(await tab(), /Зашифровано везде/);
await finish('до активации программа честно говорит, что сервер не зашифрован; после — «Зашифровано везде»', done);
