import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

const port = Number(process.env.REALTIME_PORT || 3001);
const app = process.env.APP_INTERNAL_URL || 'http://app:3000';
const secret = process.env.REALTIME_SECRET;
if (!secret || secret.length < 24) throw new Error('REALTIME_SECRET must contain at least 24 characters');
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const nodeId = /^[a-zA-Z0-9_-]{1,100}$/;
const rooms = new Map();
const chatClients = new Set();
// Соединения, которые ждут события списка карт. Каждое получает только события своего профиля.
const userClients = new Set();

let tunnelCache = { value: '', at: 0 };
async function tunnelHost() {
  const fixed = process.env.BOARD_PUBLIC_URL;
  if (fixed) { try { return new URL(fixed).host; } catch { /* ignore */ } }
  const metrics = process.env.TUNNEL_METRICS_URL;
  if (!metrics) return '';
  if (Date.now() - tunnelCache.at < 15000) return tunnelCache.value;
  let value = '';
  try {
    const reply = await fetch(new URL('/quicktunnel', metrics), { signal: AbortSignal.timeout(1500) });
    if (reply.ok) value = String((await reply.json()).hostname || '');
  } catch { /* tunnel not ready */ }
  tunnelCache = { value, at: Date.now() };
  return value;
}
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });

function write(socket, value) {
  if (socket.readyState === WebSocket.OPEN) {
    if (socket.bufferedAmount > 256 * 1024) socket.terminate();
    else socket.send(value);
  }
}
function broadcast(projectId, data, skip) {
  const body = JSON.stringify(data);
  for (const socket of rooms.get(projectId) ?? []) if (socket !== skip) write(socket, body);
}
function broadcastChat(data) {
  const body = JSON.stringify(data);
  for (const socket of chatClients) write(socket, body);
}
function roster(projectId) {
  const views = [...(rooms.get(projectId) ?? [])].map((s) => s.peer);
  // Одна запись на соединение: у одного человека может быть открыто два устройства, у каждого свой курсор.
  return [...new Map(views.map((peer) => [peer.connection, peer])).values()];
}
function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req, maxBytes = 16384) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > maxBytes) { req.destroy(); throw new Error('Payload too large'); }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') return reply(res, 200, { ok: true, sockets: wss.clients.size, rooms: rooms.size, chat: chatClients.size, people: new Set([...wss.clients].map((s) => s.peer?.id ?? s.profileId).filter(Boolean)).size });
  if (req.method !== 'POST' || !['/internal/publish', '/internal/publish-chat', '/internal/publish-users'].includes(req.url)) {
    return reply(res, 404, { ok: false });
  }
  if (!same(req.headers.authorization || '', `Bearer ${secret}`)) return reply(res, 401, { ok: false });
  try {
    const data = await readJsonBody(req);
    if (req.url === '/internal/publish-chat') {
      broadcastChat({ type: 'chat', ...data });
      return reply(res, 200, { ok: true });
    }
    if (req.url === '/internal/publish-users') {
      const ids = new Set(Array.isArray(data.userIds) ? data.userIds : []);
      const body = JSON.stringify({ type: 'user', ...data.event });
      for (const socket of userClients) if (ids.has(socket.profileId)) write(socket, body);
      return reply(res, 200, { ok: true });
    }
    if (!uuid.test(data.projectId || '')) return reply(res, 400, { ok: false });
    if (data.deleted === true) {
      for (const socket of rooms.get(data.projectId) ?? []) socket.close(1008, 'Project deleted');
      return reply(res, 200, { ok: true });
    }
    if (uuid.test(data.removedId || '')) {
      for (const socket of rooms.get(data.projectId) ?? []) if (socket.peer.id === data.removedId) socket.close(1008, 'Access revoked');
    }
    if (Number.isSafeInteger(data.revision) && data.revision > 0) broadcast(data.projectId, { type: 'revision', revision: data.revision });
    if (data.members === true) broadcast(data.projectId, { type: 'members' });
    if (typeof data.comments === 'string' && nodeId.test(data.comments)) broadcast(data.projectId, { type: 'comments', nodeId: data.comments });
    if (data.locks === true) broadcast(data.projectId, { type: 'locks' });
    return reply(res, 200, { ok: true });
  } catch { if (!res.headersSent) reply(res, 400, { ok: false }); }
});
server.requestTimeout = 5000;

async function membership(projectId, cookie) {
  const response = await fetch(new URL(`/api/board/projects/${projectId}/socket`, app), { headers: { Cookie: cookie }, signal: AbortSignal.timeout(3500) });
  if (!response.ok) return null;
  return await response.json();
}
async function chatSession(cookie) {
  const response = await fetch(new URL('/api/board/chat/socket', app), { headers: { Cookie: cookie }, signal: AbortSignal.timeout(3500) });
  if (!response.ok) return null;
  return await response.json();
}

let handshakes = 0;
server.on('upgrade', async (request, socket, head) => {
  socket.on('error', () => socket.destroy());
  let reserved = false;
  try {
    const url = new URL(request.url, 'http://localhost');
    const origin = new URL(request.headers.origin || 'invalid');
    const forwardedHost = String(request.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const allowedHosts = [request.headers.host, forwardedHost, await tunnelHost()];
    if (!allowedHosts.includes(origin.host) || !['http:', 'https:'].includes(origin.protocol)) throw new Error('Invalid origin');
    const cookie = request.headers.cookie;
    if (!cookie || handshakes >= 40 || wss.clients.size >= 700) throw new Error('No session or over capacity');
    handshakes++;
    reserved = true;

    if (url.pathname === '/realtime/chat' || url.pathname === '/realtime/user') {
      const clients = url.pathname === '/realtime/user' ? userClients : chatClients;
      const profile = await chatSession(cookie);
      if (!profile || clients.size >= 200 || socket.destroyed) throw new Error('No chat access');
      wss.handleUpgrade(request, socket, head, (ws) => {
        ws.isChat = true;
        ws.cookie = cookie;
        ws.profileId = profile.id;
        ws.alive = true;
        clients.add(ws);
        ws.on('error', () => ws.terminate());
        ws.on('pong', () => { ws.alive = true; });
        ws.on('close', () => { clients.delete(ws); });
      });
      return;
    }

    const pathId = /^\/realtime\/([a-f0-9-]{36})$/i.exec(url.pathname)?.[1];
    const projectId = pathId ?? url.searchParams.get('project');
    if ((url.pathname !== '/realtime' && !pathId) || !uuid.test(projectId || '')) throw new Error('Invalid room');
    const profile = await membership(projectId, cookie);
    if (!profile || (rooms.get(projectId)?.size ?? 0) >= 120 || socket.destroyed) throw new Error('No access or room full');
    wss.handleUpgrade(request, socket, head, (ws) => {
      ws.peer = { connection: randomUUID(), device: '', id: profile.id, name: profile.name, color: profile.color, nodeId: null };
      ws.role = profile.role;
      ws.cookie = cookie;
      ws.projectId = projectId;
      ws.alive = true;
      let last = 0;
      const room = rooms.get(projectId) ?? new Set();
      rooms.set(projectId, room);
      room.add(ws);
      ws.on('error', () => ws.terminate());
      ws.on('pong', () => { ws.alive = true; });
      ws.on('close', () => {
        room.delete(ws);
        if (room.size === 0) rooms.delete(projectId);
        else broadcast(projectId, { type: 'peers', peers: roster(projectId) });
      });
      ws.on('message', (buffer, binary) => {
        if (binary || Date.now() - last < 30) return;
        last = Date.now();
        try {
          const p = JSON.parse(buffer.toString());
          if (p.type !== 'presence') return;
          const next = { connection: ws.peer.connection, device: typeof p.device === 'string' ? p.device.replace(/[\u0000-\u001f]/g, '').slice(0, 40) : ws.peer.device, id: ws.peer.id, name: ws.peer.name, color: ws.peer.color, nodeId: typeof p.nodeId === 'string' && nodeId.test(p.nodeId) ? p.nodeId : null };
          if (Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= 150000 && Math.abs(p.y) <= 150000) { next.x = p.x; next.y = p.y; }
          // Живое перетаскивание: только сдвиг узла и только у тех, кто может править карту.
          const g = p.drag;
          if (g && ws.role !== 'viewer' && typeof g.id === 'string' && nodeId.test(g.id) && Number.isFinite(g.dx) && Number.isFinite(g.dy) && Math.abs(g.dx) <= 150000 && Math.abs(g.dy) <= 150000) next.drag = { id: g.id, dx: g.dx, dy: g.dy, to: typeof g.to === 'string' && nodeId.test(g.to) ? g.to : null, end: g.end === true };
          ws.peer = next;
          broadcast(projectId, { type: 'peer', peer: next }, ws);
        } catch { /* ignore malformed presence packets */ }
      });
      broadcast(projectId, { type: 'peers', peers: roster(projectId) });
      write(ws, JSON.stringify({ type: 'hello', connection: ws.peer.connection }));
    });
  } catch {
    if (!socket.destroyed) socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  } finally { if (reserved) handshakes--; }
});

const keepalive = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 25000);
const recheck = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isChat) {
      void chatSession(ws.cookie).then((profile) => { if (!profile) ws.close(1008, 'Access revoked'); }).catch(() => {});
      continue;
    }
    void membership(ws.projectId, ws.cookie).then((profile) => {
      if (!profile) ws.close(1008, 'Access revoked');
      else { ws.role = profile.role; ws.peer.name = profile.name; ws.peer.color = profile.color; broadcast(ws.projectId, { type: 'peers', peers: roster(ws.projectId) }); }
    }).catch(() => ws.close(1013, 'Retry later'));
  }
}, 60000);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => {
  clearInterval(keepalive); clearInterval(recheck);
  for (const ws of wss.clients) ws.terminate();
  server.close(() => process.exit(0));
});
server.listen(port, '0.0.0.0', () => console.log(`Tentacles WebSocket listening on ${port}`));
