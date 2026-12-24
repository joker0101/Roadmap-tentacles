// 8.06 · 1.4. Любая смена пароля: письмо и уведомление в программе.
import { assert, browser, done, linkFrom, mail, owner, rows, user } from './lib-805.mjs';
const o = await owner(), u = await user(o, 'pwmail', { email: 'pw@example.com' });
const letters = async () => (await rows("select count(*)::int as n from email_queue where profile_id=$1 and subject like '%пароль изменён%'", [u.id]))[0].n;
const notices = async () => (await u.go('account/notices')).notices.filter((n) => n.title === 'Пароль изменён').length;
await u.go('account/password', { current: 'pass-123', next: 'pass-456' });
assert.equal(await letters(), 1); assert.equal(await notices(), 1);
const m = await mail(u.id, 'запросите сброс'); assert.match(m.text, /Если не вы — запросите сброс пароля/); assert.equal(m.to, 'pw@example.com'); assert(!m.text.includes('pass-456'));
assert(linkFrom(m, 'not-me'));
// Сброс секретным словом тоже считается сменой пароля.
await browser().go('auth/recover/secret', { login: u.login, answer: u.word, newPassword: 'pass-789' });
assert.equal(await letters(), 2);
const again = browser(); await again.go('auth/login', { login: u.login, password: 'pass-789' });
assert((await again.go('account/notices')).notices.filter((n) => n.title === 'Пароль изменён').length === 2);
await done('после смены и после сброса пароля приходят письмо и уведомление');
