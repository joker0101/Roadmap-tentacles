// 10.2. Ожидание 48 часов: пользователь отменяет из письма или из программы, запрос закрывается навсегда.
import { assert, askSupport, browser, done, linkFrom, mail, openView, owner, recoveryKey, rows, sendCode, ticketOf, user } from './lib-805.mjs';
const o = await owner(), key = await recoveryKey(o); await o.patch('keys/settings', { waitHours: 48, minItems: 2 });
const a = await user(o, 'cancel1', { email: 'cancel1@example.com' }); await askSupport(a, key, null, { word: a.word });
let t = await ticketOf(o, a); assert(Math.abs(Date.parse(t.waitUntil) - Date.parse(t.createdAt) - 48 * 3600_000) < 1000);
assert((await a.go('account/notices')).notices.some((n) => n.kind === 'desk' && n.refId === t.id));
const letter = await mail(a.id, 'cancel-recovery'); assert.equal(letter.to, 'cancel1@example.com');
await o.patch(`keys/tickets/${t.id}`, { checks: { login: true, word: true } }); const v = await openView(o, key, t.id);
await assert.rejects(sendCode(o, t.id, v.privateKey), /409/);
await browser().go('auth/link/cancel-recovery', { token: linkFrom(letter, 'cancel-recovery') });
assert.equal((await ticketOf(o, a)).status, 'cancelled'); await o.go(`keys/tickets/${t.id}/data`, undefined, 409); await o.post(`keys/tickets/${t.id}/skip-wait`, 409); await assert.rejects(sendCode(o, t.id, v.privateKey), /409/);
// Из активной сессии; чужой отменить не может
const b = await user(o, 'cancel2'); await askSupport(b, key, null, { word: b.word }); t = await ticketOf(o, b);
await a.post(`keys/cancel/${t.id}`, 404); await b.post(`keys/cancel/${t.id}`); assert.equal((await ticketOf(o, b)).status, 'cancelled');
// Срок прошёл — код уходит без пропуска ожидания
const c = await user(o, 'cancel3'); await askSupport(c, key, null, { word: c.word }); t = await ticketOf(o, c);
await o.patch(`keys/tickets/${t.id}`, { checks: { login: true, word: true } }); await rows("update board_recovery_tickets set wait_until=now()-interval '1 second' where id=$1", [t.id]);
const w = await openView(o, key, t.id); await sendCode(o, t.id, w.privateKey); await c.post(`keys/cancel/${t.id}`); await browser().go('auth/support/reset-view', { login: c.login, code: 'ABCD-EFGH-JKLM-NPQR' }, 401);
await done('48 часов на отмену, отмена из письма и программы закрывает запрос и гасит код.');
