// 8.06 · 1.5. Новый запрос на восстановление: число на значке кабинета, письмо владельцу, событие без F5.
import { askSupport, assert, done, mail, owner, recoveryKey, rows, ticketOf, user } from './lib-805.mjs';
import { device, finish } from './lib-browser.mjs';
const o = await owner(), key = await recoveryKey(o), u = await user(o, 'notify');
if (!(await o.go('account')).emailMasked) { await o.go('account/email', { email: 'boss@example.com', password: 'owner-pass' }).catch(() => {}); await o.go('account/email-confirm', { code: /\b(\d{6})\b/.exec((await mail(o.id, 'код')).text)[1] }); }
const w = await device();
await w.page.evaluate(async (code) => { await fetch('/api/board/auth/owner', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }); }, process.env.WORKSPACE_SETUP_CODE);
await w.reload(); await w.tid('account-chip');
const before = (await o.go('support/badge')).recoveries;
await askSupport(u, key, { map: 'карта' });
assert.equal((await o.go('support/badge')).recoveries, before + 1); assert.equal((await u.go('support/badge')).recoveries, 0, 'обычный пользователь числа не видит');
await w.wait((n) => document.querySelector('[data-testid="account-badge"]')?.textContent === String(n), before + 1);
const [m] = await rows('select subject, text, "to" from email_queue where profile_id=$1 and subject like $2', [o.id, `%${u.login}%`]);
assert.match(m.text, new RegExp(`Логин: ${u.login}`)); assert.match(m.text, /Время: \d\d\.\d\d\.\d{4}/);
assert((await o.go('account/notices')).notices.some((n) => n.kind === 'desk-new' && n.text.includes(u.login)));
await w.tap('account-chip'); await w.tid('recovery-desk'); await w.has(u.login);
await o.go(`keys/tickets/${(await ticketOf(o, u)).id}/reject`, { reason: 'тест' });
assert.equal((await o.go('support/badge')).recoveries, before);
await finish('владелец видит новый запрос на значке, в уведомлении и в письме', done);
