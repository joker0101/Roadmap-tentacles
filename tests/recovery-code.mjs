// 10.4. Код на новую почту: одноразовый, 1 час. Ключ прежний, почта новая, старые сессии отозваны.
import { assert, askSupport, audit, browser, CODE, core, done, mail, openView, owner, recoveryKey, rows, sealedMap, sendCode, ticketOf, user } from './lib-805.mjs';
const o = await owner(), key = await recoveryKey(o), u = await user(o, 'coded', { email: 'coded-old@example.com' }), map = await sealedMap(u, 'Карта до сброса');
const prepare = async () => { await askSupport(u, key, null, { word: u.word }); const t = await ticketOf(o, u), v = await openView(o, key, t.id); await o.patch(`keys/tickets/${t.id}`, { checks: { login: true, word: true } }); await o.post(`keys/tickets/${t.id}/skip-wait`); return { t, v }; };
const { t, v } = await prepare(), sent = await sendCode(o, t.id, v.privateKey); assert.equal(sent.sentTo, `new-${u.login}@example.com`);
const letter = await mail(u.id, CODE); assert.equal(letter.to, sent.sentTo);
const [row] = await rows('select reset_token_hash h, reset_expires_at e from board_recovery_tickets where id=$1', [t.id]); assert(!row.h.includes(CODE)); assert(Math.abs(row.e - Date.now() - 3600_000) < 60_000);
const b = browser(); await b.go('auth/support/reset-view', { login: u.login, code: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ' }, 401);
const { wrap } = await b.go('auth/support/reset-view', { login: u.login, code: CODE }), priv = await core.unwrapPrivateKey(CODE, wrap);
await b.go('auth/support/reset', { login: u.login, code: CODE, newPassword: 'reborn-77', wrap: await core.wrapPrivateKey('reborn-77', priv) });
await browser().go('auth/support/reset', { login: u.login, code: CODE, newPassword: 'again-777' }, 401);
await u.go('account', undefined, 401); assert.equal((await b.go('account')).emailMasked[0], 'n');
const k = await b.go('keys'), p2 = await core.unwrapPrivateKey('reborn-77', k.keys.wrap);
assert.equal(Buffer.compare(Buffer.from(await core.openSealed(await core.fromB64(k.keys.publicKey), p2, k.grants.find((g) => g.projectId === map.id).wrapped)), Buffer.from(map.key)), 0, 'ключ карты прежний'); assert(k.keys.hasEscrow);
assert.equal((await ticketOf(o, u)).status, 'resolved'); assert.equal((await mail(u.id, 'Доступ восстановлен')).to, 'coded-old@example.com');
const types = (await audit(u.id)).map((a) => a.type); for (const x of ['recovery_request', 'recovery_consent', 'recovery_checks', 'recovery_wait_skipped', 'recovery_pressed', 'recovery_code_sent', 'recovery_code_used', 'email_changed', 'recovery_done', 'sessions_revoked']) assert(types.includes(x), `в журнале нет ${x}`);
assert((await audit(u.id)).some((a) => a.detail === 'личная уверенность, период пропущен'));
await done('код одноразовый и на час, данные целы, почта заменена, сессии отозваны, журнал полон.');
