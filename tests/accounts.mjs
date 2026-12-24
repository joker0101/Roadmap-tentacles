// End-to-end test of accounts: owner code, invitation sign-up, login from another browser,
// password recovery, cabinet, avatars, QR sign-in, support and connection statistics.
// Usage: WORKSPACE_SETUP_CODE=<code> node tests/accounts.mjs http://localhost:8080
import assert from 'node:assert/strict';
import pg from 'pg';

/** Код подтверждения почты берём из письма в очереди (в проде он уходит только на ящик). */
async function latestMailCode(profileId, type) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query(
      "SELECT text FROM email_queue WHERE profile_id = $1 AND type = $2 ORDER BY created_at DESC LIMIT 1",
      [profileId, type],
    );
    const match = rows[0] && /\b(\d{6})\b/.exec(rows[0].text);
    assert(match, `в очереди нет письма типа ${type}`);
    return match[1];
  } finally { await client.end(); }
}

const base = (process.argv[2] || 'http://localhost:8080').replace(/\/$/, '');
const code = process.env.WORKSPACE_SETUP_CODE;
const uniq = Date.now().toString(36);
function browser(agent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130') {
  let cookie = '';
  const request = async (path, { method = 'GET', body, headers = {}, status = 200 } = {}) => {
    const payload = Buffer.isBuffer(body) ? body : body === undefined ? undefined : JSON.stringify(body);
    const res = await fetch(`${base}/api/board/${path}`, { method, body: payload, headers: { Cookie: cookie, 'User-Agent': agent, ...(typeof payload === 'string' ? { 'Content-Type': 'application/json' } : {}), ...headers } });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    const data = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    assert.equal(res.status, status, `${method} ${path}: ${JSON.stringify(data).slice(0, 300)}`);
    return data;
  };
  return { request };
}

const owner = browser(), friend = browser(), friendLaptop = browser(), phone = browser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile'), stranger = browser();
const status = await stranger.request('auth/status');
assert.equal(status.ownerCodeEnabled, Boolean(code));

// Strangers cannot register on a public server.
if (code) await stranger.request('auth/register', { method: 'POST', status: 403, body: { login: `x${uniq}`, password: 'secret1', secretAnswer: 'кот' } });
if (code) await stranger.request('auth/owner', { method: 'POST', status: 403, body: { code: 'wrong-code' } });

// Owner: sign in with the console code; if the server is empty, register the owner account with the code.
let ownerLogin = `owner${uniq}`;
const ownerTry = code ? await owner.request('auth/owner', { method: 'POST', body: { code } }) : { needsRegistration: true };
if (ownerTry.needsRegistration) {
  await owner.request('auth/register', { method: 'POST', status: 201, body: { login: ownerLogin, name: 'Владелец', password: 'owner-pass', secretQuestion: 'Питомец', secretAnswer: 'Барсик', ownerCode: code } });
} else if (ownerTry.needsPassword) {
  await owner.request('account/credentials', { method: 'POST', body: { login: ownerLogin, password: 'owner-pass', secretQuestion: 'Питомец', secretAnswer: 'Барсик' } });
} else ownerLogin = (await owner.request('account')).login;
const ownerAccount = await owner.request('account');
assert.equal(ownerAccount.isAdmin, true, 'owner must be admin');
assert.equal(ownerAccount.hasPassword, true);

// Owner invites a friend as editor.
const project = await owner.request('projects', { method: 'POST', status: 201, body: { title: `Аккаунты ${uniq}`, template: 'game' } });
const invite = await owner.request(`projects/${project.id}/invites`, { method: 'POST', status: 201, body: { role: 'editor', hours: 24 } });
// Приглашение письмом: без SMTP — понятная ошибка и никакой «висящей» ссылки; с SMTP — письмо уходит.
{
  const smtpOn = (await owner.request('auth/status')).emailRecovery;
  const mailed = await owner.request(`projects/${project.id}/invites`, { method: 'POST', status: smtpOn ? 201 : 400, body: { role: 'viewer', hours: 24, email: 'friend@example.com' } });
  if (smtpOn) assert.equal(mailed.emailed, true);
}

// Friend opens the link: name + login + password + secret word (+ optional e-mail).
const friendLogin = `Sasha_${uniq}`;
const joined = await friend.request('auth/register', { method: 'POST', status: 201, body: {
  login: friendLogin, name: 'Саша', password: 'pass-123', secretQuestion: 'Любимая игра', secretAnswer: 'Ёжик в тумане', email: 'sasha@example.com', inviteToken: invite.token,
} });
assert.equal(joined.projectId, project.id);
assert(joined.projects.some((p) => p.id === project.id && p.role === 'editor'), 'shared map must be on the friend start screen');
await stranger.request('auth/register', { method: 'POST', status: 409, body: { login: friendLogin.toLowerCase(), password: 'pass-123', secretAnswer: 'x1', inviteToken: invite.token } });

// Same friend on another browser: login is case-insensitive, password is checked.
await friendLaptop.request('auth/login', { method: 'POST', status: 401, body: { login: friendLogin, password: 'wrong' } });
const laptop = await friendLaptop.request('auth/login', { method: 'POST', body: { login: friendLogin.toUpperCase(), password: 'pass-123' } });
assert.equal(laptop.profile.id, joined.profile.id);
assert(laptop.projects.some((p) => p.id === project.id));

// E-mail is NOT active until the code from the letter is entered (Stage 2).
const pending = await friend.request('account');
assert.equal(pending.emailMasked, null, 'непроверенная почта не должна использоваться');
assert(pending.emailPendingMasked, 'адрес должен ждать подтверждения');
assert(!JSON.stringify(pending).includes('sasha@example.com'), 'адрес не должен попадать в API открытым');
await friend.request('account/email-confirm', { method: 'POST', status: 401, body: { code: '000001' } }).catch(() => {});
await friend.request('account/email-confirm', { method: 'POST', body: { code: await latestMailCode(joined.profile.id, 'emailConfirm') } });
const friendAccount = await friend.request('account');
assert.equal(friendAccount.emailMasked.startsWith('s'), true);
assert.equal(friendAccount.emailPendingMasked, null);
assert(!JSON.stringify(friendAccount).includes('sasha@example.com'));

// «Это были вы?»: вход с нового браузера после подтверждения почты создаёт письмо.
const alertBrowser = browser('Mozilla/5.0 (X11; Linux x86_64) Firefox/130.0');
await alertBrowser.request('auth/login', { method: 'POST', body: { login: friendLogin, password: 'pass-123' } });
{
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT count(*)::int AS n FROM email_queue WHERE profile_id = $1 AND type = 'securityAlert'", [joined.profile.id]);
    assert(rows[0].n >= 1, 'нет письма «Это были вы?» после входа с нового браузера');
  } finally { await client.end(); }
}

// Forgot password → secret word (case/ё insensitive) → new password; every old device is signed out.
const question = await stranger.request('auth/recover/question', { method: 'POST', body: { login: friendLogin } });
assert.equal(question.question, 'Любимая игра');
await stranger.request('auth/recover/secret', { method: 'POST', status: 401, body: { login: friendLogin, answer: 'неверно', newPassword: 'new-pass-1' } });
const recovered = await friendLaptop.request('auth/recover/secret', { method: 'POST', body: { login: friendLogin, answer: '  ЕЖИК в Тумане ', newPassword: 'new-pass-1' } });
assert.equal(recovered.profile.id, joined.profile.id);
assert.equal((await friend.request('directory')).profile, null, 'old session must be revoked after reset');
await friend.request('auth/login', { method: 'POST', body: { login: friendLogin, password: 'new-pass-1' } });

// Cabinet: password, secret word, e-mail, name, avatar from the library and an uploaded picture.
await friend.request('account/password', { method: 'POST', status: 401, body: { current: 'bad', next: 'pass-456' } });
await friend.request('account/password', { method: 'POST', body: { current: 'new-pass-1', next: 'pass-456' } });
assert.equal((await friendLaptop.request('directory')).profile, null, 'other devices sign out after password change');
await friend.request('account/secret', { method: 'POST', body: { password: 'pass-456', question: 'Город', answer: 'Казань' } });
await friend.request('account/email', { method: 'POST', body: { password: 'pass-456', email: null } });
await friend.request('account', { method: 'PATCH', body: { name: 'Саша К.', avatar: 'lib:fox' } });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const withAvatar = await friend.request('account/avatar', { method: 'POST', body: png });
assert(withAvatar.avatar.startsWith('img:'));
assert.equal((await owner.request(`avatars/${joined.profile.id}`)).length, png.length);
const members = await owner.request(`projects/${project.id}/members`);
assert(members.members.some((m) => m.id === joined.profile.id && m.avatar?.startsWith('img:') && m.name === 'Саша К.'));

// Phone: QR code from the cabinet opens the same account without a password; the link works once.
const qr = await friend.request('devices/qr', { method: 'POST', status: 201, body: {} });
const qrToken = new URL(qr.url).hash.split('login=')[1];
const phoneDir = await phone.request('devices/qr-login', { method: 'POST', body: { token: qrToken, deviceName: 'Телефон' } });
assert.equal(phoneDir.profile.id, joined.profile.id);
await stranger.request('devices/qr-login', { method: 'POST', status: 404, body: { token: qrToken } });
const devs = await friend.request('devices');
assert(devs.devices.some((d) => d.name === 'Телефон'));

// Support: a message reaches the server owner, the reply comes back to the author.
const ticket = await friend.request('support', { method: 'POST', status: 201, body: { subject: 'Вопрос', text: 'Как подключить планшет?' } });
const inbox = await owner.request('support');
assert(inbox.isAdmin && inbox.inbox.some((t) => t.id === ticket.id));
await friend.request(`support/${ticket.id}`, { method: 'PATCH', status: 403, body: { reply: 'сам себе' } });
await owner.request(`support/${ticket.id}`, { method: 'PATCH', body: { reply: 'Кабинет → Устройства → QR-код' } });
assert.equal((await friend.request('support/badge')).unreadReplies, 1);
const mine = await friend.request('support');
assert.equal(mine.mine[0].reply, 'Кабинет → Устройства → QR-код');
assert.equal((await friend.request('support/badge')).unreadReplies, 0);

// Owner sees connection statistics.
const system = await owner.request('system');
assert(system.connections && system.connections.activeUsers >= 2 && system.connections.accounts >= 2, JSON.stringify(system.connections));

// Owner code also signs the owner in on a new browser.
if (code) {
  const ownerPhone = browser('Mozilla/5.0 (Android 14) Mobile');
  const again = await ownerPhone.request('auth/owner', { method: 'POST', body: { code } });
  assert.equal(again.profile.id, ownerAccount.id);
}

// Log out on one device only.
await phone.request('auth/logout', { method: 'POST' });
assert.equal((await phone.request('directory')).profile, null);
assert.equal((await friend.request('directory')).profile.id, joined.profile.id);

await owner.request(`projects/${project.id}`, { method: 'DELETE' });
await owner.request(`projects/${project.id}?permanent=1`, { method: 'DELETE' });
console.log('OK: owner code, invite sign-up, login from another browser, secret-word recovery, password/secret/e-mail/login changes, avatars, QR phone sign-in, support inbox+reply, connection stats, logout.');
