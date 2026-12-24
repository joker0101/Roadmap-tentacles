// Проверка живой синхронизации: правка на одном клиенте приходит по WebSocket второму.
// Нужны запущенные приложение (порт из аргумента) и realtime-сервис на 3001 с тем же REALTIME_SECRET.
// Usage: WORKSPACE_SETUP_CODE=<code> node tests/realtime-sync.mjs http://127.0.0.1:3100 ws://127.0.0.1:3001
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import WebSocket from 'ws';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const wsBase = (process.argv[3] || 'ws://127.0.0.1:3001').replace(/\/$/, '');
const code = process.env.WORKSPACE_SETUP_CODE;

function browser(agent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130') {
  let cookie = '';
  const request = async (path, { method = 'GET', body, status = 200 } = {}) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const res = await fetch(`${base}/api/board/${path}`, {
      method, body: payload,
      headers: { Cookie: cookie, 'User-Agent': agent, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null;
    assert.equal(res.status, status, `${method} ${path}: ${JSON.stringify(data).slice(0, 300)}`);
    return data;
  };
  return { request, cookie: () => cookie, agent };
}

function socket(projectId, client) {
  const ws = new WebSocket(`${wsBase}/realtime/${projectId}`, {
    headers: { Cookie: client.cookie(), Origin: 'http://127.0.0.1:3001', 'User-Agent': client.agent },
  });
  const messages = [];
  ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
  return { ws, messages };
}

const uniq = Date.now().toString(36);
const owner = browser();
const phone = browser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile');

const boot = await owner.request('bootstrap', { method: 'POST', status: 201, body: { name: `Синхро ${uniq}`, code } });
assert(boot.profile, 'владелец не создан');
const project = await owner.request('projects', { method: 'POST', status: 201, body: { title: `Синхро ${uniq}`, template: 'game' } });
const invite = await owner.request(`projects/${project.id}/invites`, { method: 'POST', status: 201, body: { role: 'editor', hours: 24 } });
await phone.request('join', { method: 'POST', status: 200, body: { token: invite.token, name: 'Телефон' } });

// Два клиента открывают одну карту: ПК и телефон.
const pc = socket(project.id, owner);
const mobile = socket(project.id, phone);
await Promise.all([once(pc.ws, 'open'), once(mobile.ws, 'open')]);
await new Promise((r) => setTimeout(r, 400));

// Правка на ПК должна прийти на телефон без перезагрузки.
const current = await owner.request(`projects/${project.id}`);
const task = Object.values(current.document.nodes).find((n) => n.parentId && n.parentId !== current.document.rootId);
const after = { ...task, text: `Синхро ${uniq}` };
await owner.request(`projects/${project.id}`, { method: 'PATCH', body: {
  operationId: randomUUID(), label: 'Проверка синхронизации',
  changes: [{ scope: 'node', key: task.id, before: task, after }],
} });

const seen = await waitFor(() => mobile.messages.find((m) => m.type === 'revision' && m.revision === current.revision + 1));
assert(seen, `телефон не получил событие о новой ревизии: ${JSON.stringify(mobile.messages)}`);
const fromServer = await phone.request(`projects/${project.id}`);
assert.equal(fromServer.document.nodes[task.id].text, after.text, 'телефон видит старый текст');

// Правка с телефона приходит обратно на ПК.
const latest = await phone.request(`projects/${project.id}`);
const back = { ...after, text: `С телефона ${uniq}` };
await phone.request(`projects/${project.id}`, { method: 'PATCH', body: {
  operationId: randomUUID(), label: 'С телефона',
  changes: [{ scope: 'node', key: task.id, before: after, after: back }],
} });
const pcSeen = await waitFor(() => pc.messages.find((m) => m.type === 'revision' && m.revision === latest.revision + 1));
assert(pcSeen, 'ПК не получил событие о правке с телефона');

pc.ws.close(); mobile.ws.close();
await owner.request(`projects/${project.id}`, { method: 'DELETE' });
await owner.request(`projects/${project.id}?permanent=1`, { method: 'DELETE' });
console.log('OK: правка ПК ↔ телефон доходит по WebSocket в обе стороны без перезагрузки.');

async function waitFor(fn, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}
