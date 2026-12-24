// 10.3. Просмотр: только чтение, 15 минут, записи в журналах, уведомление пользователю.
import { assert, askSupport, audit, core, done, env, openView, owner, recoveryKey, rows, sealedMap, ticketOf, user } from './lib-805.mjs';
const o = await owner(), key = await recoveryKey(o), u = await user(o, 'viewed'), map = await sealedMap(u, 'Личная карта');
await askSupport(u, key, { map: 'личная' }); const t = await ticketOf(o, u), url = `keys/tickets/${t.id}`;
await o.go(`${url}/data`, undefined, 403); await u.post(`${url}/open`, 403);
const before = JSON.stringify(await rows('select id, password_hash, email_enc from board_profiles where id=$1', [u.id])), devices = (await rows('select id from board_devices where profile_id=$1', [u.id])).length;
const v = await openView(o, key, t.id), left = Date.parse(v.until) - Date.now(); assert(left > 14 * 60_000 && left <= 15 * 60_000);
const data = await o.go(`${url}/data`), g = data.grants.find((x) => x.projectId === map.id), m = data.maps.find((x) => x.id === map.id);
assert.equal(env.openDoc({ ...m.document, id: m.id }, [await core.openSealed(v.publicKey, v.privateKey, g.wrapped)]).title, 'Личная карта');
assert(!JSON.stringify(data).includes('Личная карта'), 'сервер отдаёт шифртекст');
// Только чтение: карта пользователя для владельца по-прежнему чужая, новых сессий нет.
await o.go(`projects/${map.id}`, undefined, 404); await o.patch(`projects/${map.id}`, { operationId: crypto.randomUUID(), label: 'x', changes: [] }, 404);
assert.equal(JSON.stringify(await rows('select id, password_hash, email_enc from board_profiles where id=$1', [u.id])), before);
assert.equal((await rows('select id from board_devices where profile_id=$1', [u.id])).length, devices);
assert((await u.go('account/notices')).notices.some((n) => n.kind === 'view'));
await o.post(`${url}/close`); await o.go(`${url}/data`, undefined, 403);
await openView(o, key, t.id); await rows("update board_recovery_tickets set view_until=now()-interval '1 second' where id=$1", [t.id]); await o.go(`${url}/data`, undefined, 403);
const mine = (await u.go('account/audit')).audit.map((a) => a.type), all = (await o.go('account/audit')).audit.filter((a) => a.login === u.login).map((a) => a.type);
for (const x of ['recovery_view_open', 'recovery_view_close', 'owner_key_used']) { assert(mine.includes(x), `нет ${x} у пользователя`); assert(all.includes(x), `нет ${x} у владельца`); }
await assert.rejects(rows('delete from board_audit_log where profile_id=$1', [u.id])); await assert.rejects(rows("update board_audit_log set type='x'")); assert((await audit(u.id)).length);
await done('просмотр только на чтение, закрывается через 15 минут, оба журнала заполнены и неизменяемы.');
