// 10.2. Порог: логин + согласие + (слово ИЛИ не меньше двух из 5–8). Кнопка закрыта, пока он не набран.
import { assert, askSupport, desk, done, openView, owner, recoveryKey, sendCode, ticketOf, user } from './lib-805.mjs';
const base = { status: 'review', expiresAt: 9e15, consentAt: 1, waitUntil: 10, waitSkippedAt: null, wordOk: false, checks: {} }, P = desk.DEFAULT_POLICY;
const ok = (x, p = P, now = 20) => desk.canRestore({ ...base, ...x }, p, now).ok;
assert.deepEqual(P, { minItems: 2, waitHours: 48 });
assert(!ok({ checks: { login: true } })); assert(!ok({ checks: { login: true, map: true } })); assert(ok({ checks: { login: true, map: true, file: true } }));
assert(!ok({ checks: { map: true, file: true, task: true } }), 'без логина нельзя'); assert(!ok({ checks: { login: true, word: true } }), 'слово не совпало');
assert(ok({ wordOk: true, checks: { login: true, word: true } })); assert(!ok({ consentAt: null, wordOk: true, checks: { login: true, word: true } }));
assert(!ok({ wordOk: true, checks: { login: true, word: true } }, P, 5), 'ещё ждём'); assert(ok({ waitSkippedAt: 3, wordOk: true, checks: { login: true, word: true } }, P, 5));
assert(ok({ checks: { login: true, map: true } }, { minItems: 1, waitHours: 0 }));
// Те же правила на сервере
const o = await owner(), key = await recoveryKey(o), u = await user(o, 'thresh');
await askSupport(u, key, { map: 'x' }); const t = await ticketOf(o, u), v = await openView(o, key, t.id);
const url = `keys/tickets/${t.id}`;
await assert.rejects(sendCode(o, t.id, v.privateKey), /409/);
await o.patch(url, { checks: { login: true, word: true } }, 400);
await o.patch(url, { checks: { login: true, map: true } }); await o.post(`${url}/skip-wait`, 409);
const r = await o.patch(url, { checks: { login: true, map: true, node: true } }), now = r.tickets.find((x) => x.id === t.id);
assert.equal(now.matched, 2); assert.equal(now.thresholdOk, true); assert.equal(now.canRestore, false);
await assert.rejects(sendCode(o, t.id, v.privateKey), /409/); await o.post(`${url}/skip-wait`); await sendCode(o, t.id, v.privateKey);
await u.patch('keys/settings', { minItems: 1 }, 403);
await done('порог и ожидание проверяет сервер, а не только кнопка.');
