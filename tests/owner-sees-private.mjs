// 8.06 · 1.3. Владелец через ключ видит все карты пользователя: личные, общие, из корзины и созданные прежним ключом.
import { askSupport, assert, core, done, env, makeKeys, openView, owner, recoveryKey, sealedMap, ticketOf, user } from './lib-805.mjs';
import { device, finish } from './lib-browser.mjs';
const o = await owner(), key = await recoveryKey(o), u = await user(o, 'private');
const old = await sealedMap(u, 'Личная прежним ключом');
// Ключи созданы заново: старая обёртка новой паре не подходит.
{ const pair = await core.generateKeyPair(), rec = (await u.go('keys')).recovery;
  await u.go('keys', { publicKey: await core.toB64(pair.publicKey), wrap: await core.wrapPrivateKey(u.password, pair.privateKey), escrow: await core.escrowPrivateKey(await core.fromB64(rec.publicKey), pair.privateKey), escrowVersion: rec.version, replace: true }); u.pair = pair; }
const live = await sealedMap(u, 'Личная новая'), trash = await sealedMap(u, 'Личная в корзине'); await u.del(`projects/${trash.id}`);
// И карта, созданная в программе.
const d = await device(); await d.login(u); await d.create('Личная из программы'); await d.home(); await d.card('Личная из программы');
for (let i = 0; i < 40 && (await u.go('directory')).projects.filter((p) => p.role === 'owner').length < 3; i++) await new Promise((r) => setTimeout(r, 250));
await askSupport(u, key, { map: 'личная' }); const t = await ticketOf(o, u), v = await openView(o, key, t.id), data = await o.go(`keys/tickets/${t.id}/data`);
const keys = new Map(), add = (id, k) => keys.set(id, [...(keys.get(id) ?? []), k]);
for (const g of data.grants) add(g.projectId, g.wrapped.startsWith('raw:') ? await core.fromB64(g.wrapped.slice(4)) : await core.openSealed(v.publicKey, v.privateKey, g.wrapped));
for (const p of data.previous) { const priv = await core.openEscrow(key.publicKey, key.privateKey, p.escrow); for (const g of p.maps) add(g.projectId, await core.openSealed(await core.fromB64(p.publicKey), priv, g.wrapped)); }
const titles = data.maps.filter((m) => m.role === 'owner').map((m) => env.openDoc({ ...m.document, id: m.id }, keys.get(m.id) ?? []).title).sort();
assert.deepEqual(titles, ['Личная в корзине', 'Личная из программы', 'Личная новая', 'Личная прежним ключом']);
assert.equal(data.maps.length, 5, 'и общая карта'); assert.equal(data.maps.find((m) => m.id === trash.id).inTrash, true); assert(old.id && live.id && makeKeys);
await o.post(`keys/tickets/${t.id}/close`);

// То же в окне владельца.
const w = await device();
await w.page.evaluate(async (code) => { await fetch('/api/board/auth/owner', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }); }, process.env.WORKSPACE_SETUP_CODE);
await w.reload(); await w.tap('account-chip'); await w.tid('recovery-desk');
await w.press(`Просмотр: ${u.login}`);
await w.type('[data-testid="recovery-desk"] textarea', key.phrase);
await w.page.evaluate(() => { [...document.querySelectorAll('[data-testid="recovery-desk"] button')].find((b) => /Открыть/.test(b.innerText)).click(); });
await w.tid('readonly-view');
for (const s of ['Личная новая', 'Личная в корзине (в корзине)', 'Личная прежним ключом', 'Личная из программы']) await w.has(s);
{ const t = (await w.text()).match(/[^\n]*\n?[^\n]*Нет ключа[^\n]*/)?.[0]; assert(!t, t); }
await finish('владелец видит все карты пользователя, включая личные, из корзины и закрытые прежним ключом', done);
