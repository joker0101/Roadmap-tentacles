// 8.06 · 1.2. Новая карта появляется на втором устройстве без F5, в обе стороны; работает и до создания личного ключа.
import { assert, done, env, owner, rows, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const o = await owner(), u = await user(o, 'sync'), pc = await device(), phone = await device({ phone: true });
await pc.login(u); await phone.login(u);
let t = Date.now(); await pc.create('Карта с ПК'); await phone.card('Карта с ПК'); const a = Date.now() - t;
t = Date.now(); await phone.create('Карта с телефона'); await pc.home(); await pc.card('Карта с телефона'); const b = Date.now() - t;
assert(a < 8000 && b < 8000, `${a} мс, ${b} мс`);
const maps = await rows("select p.title, p.document, count(m2.*)::int as people from board_projects p join board_members m on m.project_id=p.id and m.profile_id=$1 and m.role='owner' join board_members m2 on m2.project_id=p.id group by p.id", [u.id]);
assert.equal(maps.length, 2); for (const m of maps) { assert.equal(m.people, 1, 'копия приватная'); assert.equal(env.findPlaintext(m.document), null); }
// Две карты подряд: вторая создана, пока отправлялась первая.
await pc.create('Быстрая 1'); await pc.home(); await pc.create('Быстрая 2'); await phone.home(); await phone.card('Быстрая 1'); await phone.card('Быстрая 2');

// Аккаунт без личного ключа: раньше карта оставалась только на устройстве.
const k = await user(o, 'nokeys', { keys: false }), w1 = await device(), w2 = await device();
for (const d of [w1, w2]) { await d.page.evaluate(async (login, password) => { await fetch('/api/board/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password }) }); }, k.login, k.password); await d.reload(); }
await w1.create('Без ключа'); await w2.card('Без ключа');
assert((await rows('select wrapped_key from board_map_keys where user_id=$1', [k.id])).every((r) => r.wrapped_key.startsWith('srv:')), 'в базе ключ закрыт секретом сервера');
await pause(300);
await finish(`новая карта видна на другом устройстве за ${Math.max(a, b)} мс, копия приватная и зашифрованная`, done);
