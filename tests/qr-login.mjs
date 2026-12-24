// 7. Вход по QR: одобряет только активная сессия, ключ идёт запечатанным, код одноразовый.
import { assert, browser, core, done, owner, PHONE, recoveryKey, rows, user } from './lib-805.mjs';
const o = await owner(); await recoveryKey(o); const u = await user(o, 'qr');
const start = async (b, purpose = 'login') => { const pair = await core.generateKeyPair(); return { ...await b.go('auth/request', { publicKey: await core.toB64(pair.publicKey), purpose }), pair }; };
const tok = (r) => /#approve=(.+)$/.exec(r.url)[1];
const fresh = browser(PHONE, '77.88.8.8'), r = await start(fresh);
assert.equal((await fresh.go('auth/request/poll', { poll: r.poll })).status, 'waiting');
await browser().go('devices/approve/view', { token: tok(r) }, 401); // без сессии подтвердить нельзя
const v = await u.go('devices/approve/view', { token: tok(r) });
assert.match(v.device, /iPhone|Телефон|iOS/i); assert.equal(v.region, 'Россия');
await u.go('devices/approve', { token: tok(r), accept: true, sealedKey: await core.sealTo(await core.fromB64(v.publicKey), u.pair.privateKey) });
assert(!JSON.stringify(await rows('select * from board_login_requests')).includes(await core.toB64(u.pair.privateKey)));
const got = await fresh.go('auth/request/poll', { poll: r.poll });
assert.equal(got.status, 'approved'); assert.equal(got.profile.id, u.id);
assert.equal(Buffer.compare(Buffer.from(await core.openSealed(r.pair.publicKey, r.pair.privateKey, got.sealedKey)), Buffer.from(u.pair.privateKey)), 0);
assert.equal((await fresh.go('account')).login, u.login);
assert.equal((await fresh.go('auth/request/poll', { poll: r.poll })).status, 'expired', 'второй раз не срабатывает');
assert((await rows('select 1 from board_devices where client_id=$1 and profile_id=$2', [fresh.device, u.id])).length, 'у устройства свой номер');
assert((await u.go('account/notices')).notices.some((n) => n.kind === 'login' && n.text.includes('Россия')));
// Отказ и код вручную
const other = browser(), r2 = await start(other);
await u.go('devices/approve', { code: r2.code, accept: false }); assert.equal((await other.go('auth/request/poll', { poll: r2.poll })).status, 'denied'); await other.go('account', undefined, 401);
// Чужой по номеру запроса подтвердить не может, просроченный не работает
const r3 = await start(other), [{ id }] = await rows("select id from board_login_requests where status='waiting' order by expires_at desc limit 1");
await o.go('devices/approve/view', { id }, 404);
await rows("update board_login_requests set expires_at=now()-interval '1 minute' where id=$1", [id]);
await u.go('devices/approve', { token: tok(r3), accept: true }, 404); assert.equal((await other.go('auth/request/poll', { poll: r3.poll })).status, 'expired');
await done('QR-вход: подтверждает только активная сессия, ключ запечатан, код одноразовый и на 5 минут.');
