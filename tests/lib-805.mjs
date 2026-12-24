// Общее для тестов 8.05: «браузер» с настоящей криптографией проекта, доступ к базе и письмам.
// Запуск любого теста: WORKSPACE_SETUP_CODE=… DATABASE_URL=… node tests/<имя>.mjs http://127.0.0.1:3000
// Нужны работающие сервер, SMTP (tests/smtp-mock.mjs) и служба backup. База — тестовая: сервер будет зашифрован.
import './ts-resolve.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
const core = await import('../src/collab/crypto/core.ts');
const env = await import('../src/collab/crypto/envelope.ts');
const seal = await import('../src/collab/crypto/chat-seal.ts');
const desk = await import('../src/collab/crypto/recovery-desk.ts');
await env.cryptoReady();
export { core, env, seal, desk, assert, randomUUID };

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
export const rows = async (q, a = []) => (await db.query(q, a)).rows;
export const done = async (text) => { await db.end(); console.log(`OK: ${text}`); };
export const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const PC = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130';
export const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile Safari/604.1';

export function browser(agent = PC, ip = '8.8.8.8') {
  let cookie = ''; const device = randomUUID();
  const go = async (path, body, status, method = body === undefined ? 'GET' : 'POST') => {
    const raw = body instanceof Uint8Array;
    const r = await fetch(`${base}/api/board/${path}`, { method, body: body == null ? undefined : raw ? body : JSON.stringify(body), headers: { Cookie: cookie, 'X-Device-Id': device, 'User-Agent': agent, 'X-Forwarded-For': ip, 'X-Real-IP': ip, ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) } });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const data = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer());
    assert.ok(status ? r.status === status : r.ok, `${method} ${path}: ${r.status} ${JSON.stringify(data)?.slice(0, 300)}`);
    return data;
  };
  return { go, device, patch: (p, b, s) => go(p, b, s, 'PATCH'), del: (p, s) => go(p, null, s, 'DELETE'), post: (p, s) => go(p, null, s, 'POST') };
}

/** Последнее письмо пользователю. */
export async function mail(profileId, contains = '') {
  const [m] = await rows('select text, html, subject, type, "to" from email_queue where profile_id=$1 and (text like $2 or html like $2) order by created_at desc limit 1', [profileId, `%${contains}%`]);
  assert.ok(m, `нет письма «${contains}»`); return m;
}
export const linkFrom = (m, name) => { const hit = new RegExp(`#${name}=([A-Za-z0-9_-]+)`).exec(m.html.replace(/&#61;/g, '=')); assert.ok(hit, `в письме нет ссылки ${name}`); return hit[1]; };

/** Создаёт пару ключей как это делает программа сразу после входа. */
export async function makeKeys(b, password, word) {
  const { recovery } = await b.go('keys'), pair = await core.generateKeyPair();
  await b.go('keys', { publicKey: await core.toB64(pair.publicKey), wrap: await core.wrapPrivateKey(password, pair.privateKey), escrow: recovery ? await core.escrowPrivateKey(await core.fromB64(recovery.publicKey), pair.privateKey) : '', escrowVersion: recovery?.version ?? 0 });
  if (word) await b.go('keys/word', { answer: word, wrap: await core.wrapPrivateKey(desk.normalizeWord(word), pair.privateKey) }, undefined, 'PUT');
  return pair;
}
export async function owner() {
  const b = browser(), code = process.env.WORKSPACE_SETUP_CODE;
  const r = await b.go('auth/owner', { code });
  if (r.needsRegistration) await b.go('auth/register', { login: `owner${uniq}`, name: 'Владелец', password: 'owner-pass', secretAnswer: 'Барсик', ownerCode: code });
  const id = (await b.go('directory')).profile.id;
  b.id = id;
  return b;
}
/** Новый ключ владельца. Каждый тест создаёт свой: слова прошлого теста неизвестны, и это правильно. */
export async function recoveryKey(o) {
  const pair = await core.generateKeyPair();
  await o.go('keys/recovery', { publicKey: await core.toB64(pair.publicKey) });
  return { ...pair, phrase: core.phraseFromPrivateKey(pair.privateKey) };
}
export async function user(o, name, { email, word = 'Ёжик в тумане', password = 'pass-123', keys = true } = {}) {
  const map = await sealedMap(o, `Приглашение ${name}`), invite = await o.go(`projects/${map.id}/invites`, { role: 'editor', hours: 24 });
  const b = browser(), login = `${name}_${uniq}`.toLowerCase();
  const made = await b.go('auth/register', { login, name, password, secretQuestion: 'Фильм', secretAnswer: word, email, inviteToken: invite.token });
  Object.assign(b, { id: made.profile.id, login, password, word, email });
  if (keys) b.pair = await makeKeys(b, password, word);
  if (email) await b.go('account/email-confirm', { code: /\b(\d{6})\b/.exec((await mail(b.id, 'код')).text)[1] });
  return b;
}
const doc = (id, title, texts = {}) => ({
  id, title, rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
  nodes: { r: { id: 'r', parentId: null, text: texts.node ?? 'Корень', children: [], status: 'none', ...(texts.note ? { note: texts.note } : {}), ...(texts.task ? { tasks: [{ id: 't1', text: texts.task, done: false }] } : {}), ...(texts.file ? { attachments: [texts.file] } : {}) } },
});
/** Приватная зашифрованная карта, как её создаёт программа. */
export async function sealedMap(b, title, texts) {
  const me = (await b.go('keys')).keys ? await b.go('keys') : (await makeKeys(b, 'owner-pass'), await b.go('keys'));
  const key = await core.newContentKey(), id = randomUUID();
  await b.go('import', { maps: [env.sealDoc(doc(id, title, texts), key)], grants: { [id]: await core.wrapMapKeyFor(await core.fromB64(me.keys.publicKey), key) } });
  return { id, key, doc: doc(id, title, texts) };
}
export async function plainMap(b, title, texts) {
  const id = randomUUID();
  return (await b.go('import', { maps: [doc(id, title, texts)] })).projects[0];
}
/** «Зашифровать» и дождаться конца. */
export async function encryptServer(o) {
  await o.post('keys/encrypt-server', 202);
  for (let i = 0; i < 200; i++) { const s = await o.go('keys/encrypt-server'); if (!s.running) { assert.equal(s.error, null); return s; } await new Promise((r) => setTimeout(r, 200)); }
  assert.fail('шифрование не закончилось');
}
/** Опросник «Не могу войти». Каждый запрос идёт с чистого браузера. */
export async function askSupport(u, key, answers, extra = {}) {
  const sealed = answers ? await core.sealTo(key.publicKey, new TextEncoder().encode(JSON.stringify(answers))) : undefined;
  return browser(PHONE).go('auth/support/request', { login: u.login, lostEmail: u.email ?? 'lost@example.com', contactEmail: `new-${u.login}@example.com`, answers: sealed, consent: true, textVersion: desk.DESK_CONSENT_VERSION, ...extra });
}
export const ticketOf = async (o, u) => (await o.go('keys/tickets')).tickets.find((t) => t.login === u.login);
/** Владелец вводит ключ: копия ключа пользователя открывается в его браузере. */
export async function openView(o, key, ticketId) {
  const v = await o.post(`keys/tickets/${ticketId}/open`);
  const privateKey = await core.openEscrow(key.publicKey, key.privateKey, v.keys.escrow);
  return { ...v, privateKey, publicKey: await core.fromB64(v.keys.publicKey), answers: v.answers && JSON.parse(new TextDecoder().decode(await core.openSealed(key.publicKey, key.privateKey, v.answers))) };
}
export const CODE = 'ABCD-EFGH-JKLM-NPQR';
export async function sendCode(o, ticketId, privateKey, code = CODE) { return o.go(`keys/tickets/${ticketId}/restore`, { code, wrap: await core.wrapPrivateKey(code, privateKey), reason: 'тест' }); }
export async function audit(profileId) { return (await rows('select type, detail, actor from board_audit_log where profile_id=$1 order by at', [profileId])); }
