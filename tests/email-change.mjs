// 8. Смена почты: старая работает до подтверждения, на неё приходит откат на 48 часов.
import { assert, browser, done, linkFrom, mail, owner, recoveryKey, rows, user } from './lib-805.mjs';
const o = await owner(); await recoveryKey(o); const u = await user(o, 'mailer', { email: 'first@example.com' });
const masked = async (b = u) => (await b.go('account')).emailMasked;
const first = await masked();
await u.go('account/email', { password: 'чужой', email: 'second@example.com' }, 401);
await u.go('account/email', { email: 'second@example.com' }); // активной сессии достаточно
assert.equal(await masked(), first, 'до подтверждения работает старая');
const link = linkFrom(await mail(u.id, 'confirm-email'), 'confirm-email');
await browser().go('auth/link/confirm-email', { token: link }); await browser().go('auth/link/confirm-email', { token: link }, 404);
const second = await masked(); assert.notEqual(second, first);
const undo = linkFrom(await mail(u.id, 'email-undo'), 'email-undo');
const [t] = await rows("select expires_at from board_action_tokens where kind='email_rollback' and profile_id=$1", [u.id]);
assert(Math.abs(t.expires_at - Date.now() - 48 * 3600_000) < 60_000, 'откат живёт 48 часов');
await browser().go('auth/link/email-undo', { token: undo });
await u.go('account', undefined, 401); await browser().go('auth/login', { login: u.login, password: u.password }, 401);
const b = browser(); await b.go('auth/recover/secret', { login: u.login, answer: u.word, newPassword: 'after-undo' });
assert.equal(await masked(b), first);
await done('смена почты с подтверждением, откат возвращает прежнюю и закрывает все сессии.');
