// 6. Все способы вернуть доступ: письмо, слово, активная сессия, отказ. В 6.1–6.3 владелец не участвует.
import { assert, browser, core, desk, done, mail, owner, recoveryKey, user } from './lib-805.mjs';
const o = await owner(); await recoveryKey(o);
const same = (a, b) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);
// 6.1 письмо + копия ключа, если владелец её включил
await o.patch('keys/settings', { mailRecovery: true });
const a = await user(o, 'bymail', { email: 'bymail@example.com' });
await a.patch('keys', { publicKey: await core.toB64(a.pair.publicKey), mailCopy: await core.toB64(a.pair.privateKey) });
let b = browser(); await b.go('auth/recover/email-start', { login: a.login });
const code = /\b(\d{6})\b/.exec((await mail(a.id, 'парол')).text)[1];
await b.go('auth/recover/email-finish', { login: a.login, code: code === '000000' ? '111111' : '000000', newPassword: 'new-pass-1' }, 401);
const r1 = await b.go('auth/recover/email-finish', { login: a.login, code, newPassword: 'new-pass-1' });
same(await core.fromB64(r1.mailCopy), a.pair.privateKey);
await a.go('account', undefined, 401); await b.go('account');
await o.patch('keys/settings', { mailRecovery: false });
assert.equal((await b.go('keys')).keys.hasMailCopy, false, 'выключили — копии удалены');
// 6.2 слово открывает и пароль, и данные
const c = await user(o, 'byword'); b = browser();
await b.go('auth/recover/secret', { login: c.login, answer: 'не то', newPassword: 'new-pass-2' }, 401);
await b.go('auth/recover/secret', { login: c.login, answer: '  ежик В тумане ', newPassword: 'new-pass-2' });
same(await core.unwrapPrivateKey(desk.normalizeWord(c.word), (await b.go('keys/word', { answer: 'ежик в тумане' })).wrap), c.pair.privateKey);
await b.go('keys/word', { answer: 'мимо' }, 401);
// 6.3 активная сессия: новый пароль и новая почта
const d = await user(o, 'bysession', { email: 'old-s@example.com' }); b = browser();
const tmp = await core.generateKeyPair(), rq = await b.go('auth/request', { publicKey: await core.toB64(tmp.publicKey), purpose: 'reset', login: d.login });
const n = (await d.go('account/notices')).notices.find((x) => x.kind === 'approve-reset'); assert(n, 'вопрос появился в активной сессии');
const v = await d.go('devices/approve/view', { id: n.refId });
await d.go('devices/approve', { id: n.refId, accept: true, sealedKey: await core.sealTo(await core.fromB64(v.publicKey), d.pair.privateKey) });
const ok = await b.go('auth/request/poll', { poll: rq.poll });
const key = await core.openSealed(tmp.publicKey, tmp.privateKey, ok.sealedKey); same(key, d.pair.privateKey);
await b.go('auth/recover/session-finish', { grant: ok.grant, newPassword: 'new-pass-3', wrap: await core.wrapPrivateKey('new-pass-3', key), email: 'fresh@example.com' });
await browser().go('auth/recover/session-finish', { grant: ok.grant, newPassword: 'x-pass-9' }, 404);
const acc = await b.go('account'); assert(acc.emailPendingMasked, 'новая почта ждёт кода'); assert(acc.emailMasked.startsWith('o'), 'прежняя ещё работает');
same(await core.unwrapPrivateKey('new-pass-3', (await b.go('keys')).keys.wrap), d.pair.privateKey);
// 6.5 без доказательств
await browser().go('auth/login', { login: d.login, password: 'угадайка' }, 401);
await browser().go('auth/support/reset', { login: d.login, code: 'AAAA-AAAA-AAAA-AAAA', newPassword: 'new-pass-9' }, 401);
await done('письмо, слово и активная сессия возвращают пароль и данные без владельца; без доказательств отказ.');
