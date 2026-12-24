// 9. Вход с нового устройства: письмо и уведомление. «Это не я» отзывает все сессии.
import { assert, audit, browser, done, linkFrom, mail, owner, PHONE, recoveryKey, user } from './lib-805.mjs';
const o = await owner(); await recoveryKey(o); const u = await user(o, 'alert', { email: 'alert@example.com' });
const count = async () => (await u.go('account/notices')).notices.filter((n) => n.kind === 'login').length;
const before = await count(), stranger = browser(PHONE, '77.88.8.8');
await stranger.go('auth/login', { login: u.login, password: u.password }); assert.equal(await count(), before + 1);
await stranger.go('auth/login', { login: u.login, password: u.password }); assert.equal(await count(), before + 1, 'знакомое устройство не повторяем');
const m = await mail(u.id, 'not-me'), all = m.html + m.text;
for (const t of ['Россия', '77.88.8.8', 'Если это вы', 'ничего делать не нужно', 'запросите сброс пароля и смените пароль', 'Это не я']) assert(all.includes(t), `в письме нет «${t}»`);
await browser().go('auth/link/not-me', { token: linkFrom(m, 'not-me') });
for (const b of [u, stranger]) await b.go('account', undefined, 401);
await browser().go('auth/login', { login: u.login, password: u.password }, 401);
const types = (await audit(u.id)).map((a) => a.type); assert(types.includes('new_device') && types.includes('not_me'));
// То же из программы: остальные выходят, пароль меняется без прежнего.
const w = await user(o, 'alert2'), x = browser(); await x.go('auth/login', { login: w.login, password: w.password });
await w.post('account/not-me'); await x.go('account', undefined, 401);
await w.go('account/password', { next: 'brand-new-1' }); await browser().go('auth/login', { login: w.login, password: 'brand-new-1' });
await done('уведомление и письмо приходят один раз, «Это не я» закрывает доступ.');
