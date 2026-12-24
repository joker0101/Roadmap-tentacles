// 10.1. Опросник: обязательные поля, согласие, раз в час, 7 дней, одинаковый ответ для чужого логина.
import { assert, askSupport, browser, done, owner, recoveryKey, rows, ticketOf, uniq, user } from './lib-805.mjs';
const o = await owner(), key = await recoveryKey(o), u = await user(o, 'asker', { email: 'asker@example.com' });
await askSupport(u, key, { map: 'Моя карта' }, { consent: false }, 400).then(() => assert.fail(), () => {});
for (const drop of ['login', 'lostEmail', 'contactEmail']) await assert.rejects(askSupport(u, key, null, { [drop]: '' }));
await assert.rejects(askSupport(u, key, null, { textVersion: 1 }));
const real = await askSupport(u, key, { map: 'Моя карта' }, { word: 'ежик в тумане' });
const fake = await askSupport({ login: `nobody_${uniq}` }, key, { map: 'Моя карта' });
assert.deepEqual(real, fake, 'по ответу нельзя узнать, есть ли логин');
await assert.rejects(askSupport(u, key, null), /429/); await assert.rejects(askSupport({ login: `nobody_${uniq}` }, key, null), /429/);
const t = await ticketOf(o, u);
assert.equal(t.wordOk, true); assert.equal(t.emailOk, true); assert.equal(t.lostEmail, 'asker@example.com');
assert(t.consent.ip && t.consent.device && t.consent.textVersion === 2);
assert(Math.abs(Date.parse(t.expiresAt) - Date.parse(t.createdAt) - 7 * 86_400_000) < 1000);
const raw = JSON.stringify(await rows('select * from board_recovery_tickets where id=$1', [t.id]));
for (const s of ['Моя карта', 'asker@example.com', 'тумане']) assert(!raw.includes(s), `в базе открыто: ${s}`);
await rows("update board_recovery_tickets set expires_at=now()-interval '1 minute' where id=$1", [t.id]);
assert.equal((await ticketOf(o, u)).status, 'expired'); await o.post(`keys/tickets/${t.id}/open`, 409);
await done('опросник: обязательные поля, согласие, лимит, срок, нейтральный ответ, ответы запечатаны.');
