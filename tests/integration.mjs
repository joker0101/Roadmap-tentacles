import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import WebSocket from 'ws';

const base = (process.argv[2] || 'http://localhost:8080').replace(/\/$/, '');
function browser() {
  let cookie = '';
  const request = async (path, { method = 'GET', body, headers = {}, status = 200 } = {}) => {
    const payload = Buffer.isBuffer(body) ? body : body === undefined ? undefined : JSON.stringify(body);
    const result = await fetch(`${base}/api/board/${path}`, { method, body: payload, headers: { Cookie: cookie, ...(typeof payload === 'string' ? { 'Content-Type': 'application/json' } : {}), ...headers } });
    const session = result.headers.get('set-cookie');
    if (session) cookie = session.split(';')[0];
    const content = result.headers.get('content-type') ?? '';
    const data = content.includes('application/json') ? await result.json() : Buffer.from(await result.arrayBuffer());
    assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(data).slice(0, 400)}`);
    return data;
  };
  return { request, cookie: () => cookie };
}

const owner = browser(), editor = browser(), viewer = browser(), stranger = browser();
const main = await owner.request('bootstrap', { method: 'POST', status: 201, body: { name: 'Тест: владелец', code: process.env.WORKSPACE_SETUP_CODE } });
assert.equal(main.projects.length, 0, 'fresh owner bootstrap should not inject demo maps');

const created = await owner.request('projects', { method: 'POST', status: 201, body: { title: 'Тестовая карта', template: 'game' } });

// Publishing one local map sends only a new-ID copy; the private local ID stays off the server.
const privateMapId = randomUUID();
const sharedCopyId = randomUUID();
const privateMap = { ...created.document, id: privateMapId, title: `Карта публикации ${Date.now()}` };
const sharedCopy = { ...privateMap, id: sharedCopyId };
const imported = await owner.request('import', { method: 'POST', status: 201, body: { maps: [sharedCopy] } });
assert.equal(imported.projects.length, 1, 'publishing one map must create exactly one server project');
assert.equal(imported.projects[0].id, sharedCopyId);
assert.equal(imported.projects[0].document.id, sharedCopyId);
const publishedDirectory = await owner.request('directory');
assert(publishedDirectory.projects.some((p) => p.id === sharedCopyId));
assert(!publishedDirectory.projects.some((p) => p.id === privateMapId), 'the private local map ID must remain absent from the server');
await owner.request(`projects/${sharedCopyId}`, { method: 'DELETE' });
await owner.request(`projects/${sharedCopyId}?permanent=1`, { method: 'DELETE' });

const id = created.id, room = `projects/${id}`;
const first = await owner.request(room);
assert.equal(first.revision, 1);

const editorLink = await owner.request(`${room}/invites`, { method: 'POST', status: 201, body: { role: 'editor', hours: 24 } });
const viewerLink = await owner.request(`${room}/invites`, { method: 'POST', status: 201, body: { role: 'viewer', hours: 24 } });
assert.equal((await editor.request('invite-preview', { method: 'POST', body: { token: editorLink.token } })).title, first.title);
const participant = await editor.request('join', { method: 'POST', body: { name: 'Тест: редактор', token: editorLink.token } });
await viewer.request('join', { method: 'POST', body: { name: 'Тест: наблюдатель', token: viewerLink.token } });
await stranger.request(room, { status: 401 });
await viewer.request(`${room}/invites`, { method: 'POST', status: 403, body: { role: 'editor', hours: 24 } });

// ===== Test Internal Team Chat, Groups, Files & Reactions =====
const chatBoot = await owner.request('chat/bootstrap');
assert(chatBoot.groups.length >= 1 && chatBoot.groups[0].isGeneral, 'general chat group must exist');
const generalId = chatBoot.groups[0].id;

const privateGroup = await owner.request('chat/groups', {
  method: 'POST',
  status: 201,
  body: { title: 'Закрытый отдел', emoji: '🔒', isPublic: false, memberIds: [participant.profile.id] },
});
await viewer.request(`chat/groups/${privateGroup.id}/messages`, { status: 403 });

const chatAttachment = await editor.request(`chat/groups/${privateGroup.id}/files`, {
  method: 'POST',
  status: 201,
  headers: { 'X-File-Name': encodeURIComponent('скриншот.txt') },
  body: Buffer.from('Скриншот из буфера'),
});
const sentMsg = await editor.request(`chat/groups/${privateGroup.id}/messages`, {
  method: 'POST',
  status: 201,
  body: { text: 'Привет, команда! 🔥', attachmentIds: [chatAttachment.id] },
});
assert.equal(sentMsg.attachments.length, 1);
assert.equal(String(await owner.request(`chat/groups/${privateGroup.id}/files/${chatAttachment.id}`)), 'Скриншот из буфера');

const reacted = await owner.request(`chat/groups/${privateGroup.id}/messages/${sentMsg.id}`, {
  method: 'PATCH',
  body: { emoji: '👍' },
});
assert.deepEqual(reacted.reactions['👍'], [main.profile.id]);
const listedMsgs = await editor.request(`chat/groups/${privateGroup.id}/messages`);
assert.equal(listedMsgs.messages.length, 1);
assert.equal(listedMsgs.messages[0].text, 'Привет, команда! 🔥');
assert(generalId !== privateGroup.id);

let ws;
const events = [];
if (main.realtime) {
  // REALTIME_WS_URL — прямой адрес realtime-сервиса (в проде WebSocket идёт через тот же адрес, что и приложение).
  const wsOverride = process.env.REALTIME_WS_URL;
  const address = wsOverride ? new URL(`/realtime/${id}`, wsOverride) : new URL(`/realtime/${id}`, base);
  address.protocol = address.protocol === 'https:' || address.protocol === 'wss:' ? 'wss:' : 'ws:';
  const origin = wsOverride ? new URL(wsOverride.replace(/^ws/, 'http')).origin : new URL(base).origin;
  ws = new WebSocket(address, { headers: { Cookie: editor.cookie(), Origin: origin } });
  ws.on('message', (data) => events.push(JSON.parse(String(data))));
  await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
}
try {
  const taskNodes = Object.values(first.document.nodes).filter((n) => n.parentId && n.parentId !== first.document.rootId);
  const one = taskNodes[0], two = taskNodes[taskNodes.length - 1];
  const edit = (before, after) => ({ operationId: randomUUID(), label: 'Интеграционная правка', changes: [{ scope: 'node', key: before.id, before, after: { ...before, ...after } }] });
  const nextStatus = two.status === 'done' ? 'in_progress' : 'done';
  const a = edit(one, { text: 'Обновлённый референс' }), b = edit(two, { status: nextStatus });
  await Promise.all([
    owner.request(room, { method: 'PATCH', body: a }),
    editor.request(room, { method: 'PATCH', body: b }),
  ]);
  let latest = await editor.request(room);
  assert.equal(latest.document.nodes[one.id].text, 'Обновлённый референс');
  assert.equal(latest.document.nodes[two.id].status, nextStatus);
  assert.equal(latest.revision, 3);
  if (ws) {
    for (let i = 0; i < 30 && !events.some((event) => event.type === 'revision' && event.revision === 3); i++) await new Promise((r) => setTimeout(r, 50));
    assert(events.some((event) => event.type === 'revision' && event.revision === 3), 'WebSocket did not deliver the new revision');
  }
  assert.equal((await owner.request(room, { method: 'PATCH', body: a })).revision, 3, 'retry must be idempotent');
  const conflict = await editor.request(room, { method: 'PATCH', status: 409, body: edit(one, { text: 'Конфликт' }) });
  assert.equal(conflict.project.revision, 3);
  await viewer.request(room, { method: 'PATCH', status: 403, body: edit(one, { text: 'Запрещено' }) });

  const attached = await editor.request(`${room}/files`, { method: 'POST', status: 201, headers: { 'X-File-Name': encodeURIComponent('план.txt') }, body: Buffer.from('Локальное вложение') });
  const filePath = `${room}/files/${attached.id}`;
  assert.equal(String(await viewer.request(filePath)), 'Локальное вложение');
  await stranger.request(filePath, { status: 401 });
  const node = latest.document.nodes[two.id];
  latest = await editor.request(room, { method: 'PATCH', body: edit(node, { attachments: [attached] }) });
  assert.equal(latest.document.nodes[node.id].attachments[0].id, attached.id);
  assert.equal((await owner.request(`${room}/history`)).versions.length, 4);

  await owner.request(`${room}/invites/${editorLink.invite.id}`, { method: 'DELETE' });
  await stranger.request('join', { method: 'POST', status: 404, body: { token: editorLink.token } });
  await editor.request(room);
  await owner.request(`${room}/members/${participant.profile.id}`, { method: 'DELETE' });
  await editor.request(room, { status: 404 });
  await editor.request(filePath, { status: 404 });
  if (ws && ws.readyState !== WebSocket.CLOSED) assert.equal((await once(ws, 'close', { signal: AbortSignal.timeout(5000) }))[0], 1008);
  // ===== Test Pessimistic Node/Branch Editing Locks =====
  const editor2 = browser();
  const editorLink2 = await owner.request(`${room}/invites`, { method: 'POST', status: 201, body: { role: 'editor', hours: 24 } });
  const participant2 = await editor2.request('join', { method: 'POST', body: { name: 'Тест: редактор 2', token: editorLink2.token } });
  await viewer.request(`${room}/locks`, { method: 'POST', status: 403, body: { nodeId: one.id, clientId: 'tab-v' } });
  const lockedByOwner = await owner.request(`${room}/locks`, { method: 'POST', body: { nodeId: one.id, clientId: 'tab-o' } });
  assert.equal(lockedByOwner.lock.nodeId, one.id);
  await owner.request(`${room}/locks`, { method: 'POST', body: { nodeId: one.id, clientId: 'tab-o' } }); // idempotent renew
  await editor2.request(`${room}/locks`, { method: 'POST', status: 423, body: { nodeId: one.id, clientId: 'tab-e2' } });
  await editor2.request(room, { method: 'PATCH', status: 423, headers: { 'x-client-id': 'tab-e2' }, body: edit(latest.document.nodes[one.id], { text: 'Перехват' }) });
  const listedLocks = await editor2.request(`${room}/locks`);
  assert.equal(listedLocks.locks.length, 1);
  // Owner can edit their own locked node with the same clientId.
  const ownerSelfEdit = await owner.request(room, { method: 'PATCH', headers: { 'x-client-id': 'tab-o' }, body: edit(latest.document.nodes[one.id], { text: 'Правка с замком' }) });
  assert.equal(ownerSelfEdit.document.nodes[one.id].text, 'Правка с замком');
  latest = ownerSelfEdit;
  await owner.request(`${room}/locks/${encodeURIComponent(one.id)}?clientId=tab-o`, { method: 'DELETE' });
  const lockByEditor2 = await editor2.request(`${room}/locks`, { method: 'POST', body: { nodeId: one.id, clientId: 'tab-e2' } });
  assert.equal(lockByEditor2.lock.profileId, participant2.profile.id);
  await editor2.request(`${room}/locks/release`, { method: 'POST', body: { clientId: 'tab-e2' } });
  assert.equal((await owner.request(`${room}/locks`)).locks.length, 0);

  // ===== Test Roles, Publish, Backups, Drafts, Devices, Recovery & Trash =====
  await owner.request(`${room}/members/${participant2.profile.id}`, { method: 'PATCH', body: { role: 'viewer' } });
  await editor2.request(`${room}/locks`, { method: 'POST', status: 403, body: { nodeId: one.id, clientId: 'tab-e2' } });
  const pub = await owner.request(`${room}/publish`, { method: 'POST', status: 201 });
  assert.equal(pub.published, true);
  const pubData = await stranger.request(`published/${pub.token}`);
  assert.equal(pubData.title, created.title);
  await owner.request(`${room}/publish`, { method: 'DELETE' });
  await stranger.request(`published/${pub.token}`, { status: 404 });

  const backup = await owner.request(`${room}/backups`, { method: 'POST', status: 201 });
  assert.equal(backup.kind, 'manual');
  const backupList = await owner.request(`${room}/backups`);
  assert(backupList.backups.some((b) => b.id === backup.id));

  await owner.request(`${room}/draft`, { method: 'PUT', body: { baseRevision: latest.revision, document: latest.document } });
  assert((await owner.request(`${room}/draft`)).draft !== null);
  await owner.request(`${room}/draft`, { method: 'DELETE' });

  const pair = await owner.request('devices/pair', { method: 'POST', status: 201 });
  const phone = browser();
  const paired = await phone.request('devices/redeem', { method: 'POST', status: 201, body: { code: pair.code, deviceName: 'Тест телефон' } });
  assert.equal(paired.profile.id, main.profile.id);
  const devs = await owner.request('devices');
  assert(devs.devices.length >= 2);
  const phoneDev = devs.devices.find((d) => !d.current);
  await owner.request(`devices/${phoneDev.id}`, { method: 'DELETE' });
  await phone.request('devices', { status: 401 });

  const rec = await owner.request('recovery/create', { method: 'POST', status: 201 });
  const recovered = browser();
  await recovered.request('recovery/restore', { method: 'POST', body: { key: rec.key, deviceName: 'Восстановленное устройство' } });
  assert.equal((await recovered.request('directory')).profile.id, main.profile.id);
  await recovered.request('recovery/restore', { method: 'POST', status: 404, body: { key: rec.key } }); // rotated

  const restored = await owner.request(`${room}/restore`, { method: 'POST', body: { revision: 1, current: latest.revision } });
  assert.equal(restored.document.nodes[one.id].text, one.text);
  assert.equal(restored.revision, latest.revision + 1);

  await owner.request(room, { method: 'DELETE' });
  await owner.request(room, { status: 404 });
  const trashed = await owner.request('trash');
  assert(trashed.projects.some((p) => p.id === id));
  await owner.request(`${room}/recover`, { method: 'POST' });
  await owner.request(room);
  await owner.request(room, { method: 'DELETE' });
  await owner.request(`${room}?permanent=1`, { method: 'DELETE' });
  await owner.request(room, { status: 404 });

  console.log(`OK: start presets, chat+groups+files+reactions, invitations, roles, publish, node locks (423), simultaneous edits, conflict, file ACL, backups, drafts, devices+pair+recovery, trash+recover, restore${main.realtime ? ', live WebSocket' : ', HTTP fallback'}.`);
} finally { ws?.terminate(); }
