// Устройства (1.3) и комментарии (2.2) на живом сервере.
// Запуск: WORKSPACE_SETUP_CODE=… DATABASE_URL=… node tests/devices-comments.mjs http://127.0.0.1:3000
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const rows = async (q, a) => (await client.query(q, a)).rows;
function browser(device = randomUUID()) {
  let cookie = '';
  const go = async (path, { method = 'GET', body, status } = {}) => {
    const r = await fetch(`${base}/api/board/${path}`, { method, body: body && JSON.stringify(body), headers: { Cookie: cookie, 'X-Device-Id': device, 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', ...(body ? { 'Content-Type': 'application/json' } : {}) } });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const data = await r.json().catch(() => null);
    assert.ok(status ? r.status === status : r.ok, `${method} ${path}: ${r.status} ${JSON.stringify(data)?.slice(0, 300)}`);
    return data;
  };
  return { go, device, forget: () => { cookie = ''; } };
}
const code = process.env.WORKSPACE_SETUP_CODE;
const owner = browser();
const me = await owner.go('bootstrap', { method: 'POST', body: { name: 'Владелец', code, seed: false } });
const project = await owner.go('projects', { method: 'POST', body: { title: 'Комментарии', template: 'game' } });
const invite = await owner.go(`projects/${project.id}/invites`, { method: 'POST', body: { role: 'editor', hours: 24 } });

// Повторный переход по ссылке в том же браузере: тот же профиль и одно устройство.
const guest = browser();
const first = await guest.go('join', { method: 'POST', body: { token: invite.token, name: 'Аня' } });
for (let i = 0; i < 3; i++) { guest.forget(); const again = await guest.go('join', { method: 'POST', body: { token: invite.token, name: 'Аня' } }); assert.equal(again.profile.id, first.profile.id, 'повторный вход не должен плодить участников'); }
const known = await rows('select id from board_devices where profile_id=$1 and client_id=$2', [first.profile.id, guest.device]);
assert.equal(known.length, 1, 'устройство должно быть одно');
assert.equal((await rows('select 1 from board_devices where profile_id=$1', [first.profile.id])).length, 1);
const members = (await owner.go(`projects/${project.id}/members`)).members;
assert.equal(members.length, 2);

// Второй браузер того же человека — второе устройство; отключение отзывает его сессию.
const second = browser();
await second.go('devices/redeem', { method: 'POST', body: { code: (await owner.go('devices/pair', { method: 'POST' })).code } });
const list = (await owner.go('devices')).devices;
const other = list.find((d) => !d.current);
assert.ok(other, 'второе устройство должно быть в списке'); assert.equal(new Set(list.map((d) => d.id)).size, list.length);
const target = (await rows('select id from board_devices where client_id=$1', [second.device]))[0].id;
await owner.go(`devices/${target}`, { method: 'DELETE' });
await second.go('account', { status: 401 });

// Комментарии.
const node = Object.keys(project.document.nodes)[0], path = `projects/${project.id}/comments`;
const c1 = await owner.go(path, { method: 'POST', body: { nodeId: node, text: 'Первый', mentions: [first.profile.id] } });
const c2 = await guest.go(path, { method: 'POST', body: { nodeId: node, text: 'Ответ', parentId: c1.id } });
assert.deepEqual((await owner.go(`${path}?node=${node}`)).comments.map((c) => [c.text, c.parentId, c.authorName]), [['Первый', null, me.profile.name], ['Ответ', c1.id, 'Аня']]);
assert.equal((await owner.go(path)).counts[node], 2);
await guest.go(`${path}/${c1.id}`, { method: 'DELETE', status: 403 });
await guest.go(`${path}/${c2.id}`, { method: 'DELETE' });
await guest.go(path, { method: 'POST', status: 404, body: { nodeId: 'missing-node', text: 'x' } });
await browser().go(path, { status: 401 });
await client.end();
console.log('OK: одно устройство при повторных входах, отзыв сессии, комментарии, ответы, права.');
