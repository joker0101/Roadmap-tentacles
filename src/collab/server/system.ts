import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { projects } from '@/db/schema';

type CpuSample = { idle: number; total: number; at: number };
type NetSample = { rx: number; tx: number; at: number };
interface State { cpu?: CpuSample; net?: NetSample; gpu?: { value: GpuInfo | null; at: number }; tunnel?: { value: string | null; at: number }; }
const state = globalThis as typeof globalThis & { __tentaclesSystem?: State };
const store: State = state.__tentaclesSystem ??= {};

export interface GpuInfo { name: string; utilization: number | null; memoryUsed: number; memoryTotal: number }

function cpuTotals() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

function cpuPercent(): number {
  const now = Date.now();
  const current = { ...cpuTotals(), at: now };
  const previous = store.cpu;
  store.cpu = current;
  if (!previous || current.total === previous.total) {
    // First call after start: fall back to the 1-minute load average.
    return Math.min(100, Math.round((os.loadavg()[0] / Math.max(1, os.cpus().length)) * 100));
  }
  const busy = (current.total - previous.total) - (current.idle - previous.idle);
  return Math.max(0, Math.min(100, Math.round((busy / (current.total - previous.total)) * 100)));
}

async function memory() {
  const total = os.totalmem();
  try {
    const text = await readFile('/proc/meminfo', 'utf8');
    const kb = (key: string) => Number(new RegExp(`${key}:\\s+(\\d+)`).exec(text)?.[1] ?? 0) * 1024;
    const available = kb('MemAvailable') || os.freemem();
    const totalKb = kb('MemTotal') || total;
    return { total: totalKb, used: Math.max(0, totalKb - available) };
  } catch {
    return { total, used: total - os.freemem() };
  }
}

async function network() {
  const now = Date.now();
  let rx = 0;
  let tx = 0;
  try {
    const lines = (await readFile('/proc/net/dev', 'utf8')).split('\n').slice(2);
    for (const line of lines) {
      const [name, data] = line.split(':');
      if (!data || name.trim() === 'lo') continue;
      const cols = data.trim().split(/\s+/).map(Number);
      rx += cols[0] || 0;
      tx += cols[8] || 0;
    }
  } catch {
    return { downloadBps: 0, uploadBps: 0, rxTotal: 0, txTotal: 0 };
  }
  const previous = store.net;
  store.net = { rx, tx, at: now };
  if (!previous || now - previous.at < 50) return { downloadBps: 0, uploadBps: 0, rxTotal: rx, txTotal: tx };
  const seconds = (now - previous.at) / 1000;
  return {
    downloadBps: Math.max(0, Math.round((rx - previous.rx) / seconds)),
    uploadBps: Math.max(0, Math.round((tx - previous.tx) / seconds)),
    rxTotal: rx,
    txTotal: tx,
  };
}

function execText(file: string, args: string[], timeout: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, maxBuffer: 64 * 1024 }, (error, stdout) => resolve(error ? null : String(stdout)));
  });
}

/** 8.2.0 этап 5: nvidia-smi на сервере. Нет программы, нет GPU или «[N/A]» в памяти — null (панель покажет честный фолбэк). */
async function gpu(): Promise<GpuInfo | null> {
  const cached = store.gpu;
  if (cached && Date.now() - cached.at < (cached.value ? 2000 : 60_000)) return cached.value;
  const out = await execText('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'], 1500);
  const line = out?.trim().split('\n')[0];
  let value: GpuInfo | null = null;
  if (line) {
    const [name, util, used, total] = line.split(',').map((s) => s.trim());
    const usedMiB = Number(used), totalMiB = Number(total), utilization = Number(util);
    // Память обязательна: без неё процент и объём не показываем. Загрузка может быть «[N/A]» — тогда null.
    if (name && Number.isFinite(usedMiB) && Number.isFinite(totalMiB) && totalMiB > 0) {
      value = { name, utilization: Number.isFinite(utilization) ? utilization : null, memoryUsed: usedMiB * 1024 * 1024, memoryTotal: totalMiB * 1024 * 1024 };
    }
  }
  store.gpu = { value, at: Date.now() };
  return value;
}

interface RealtimeHealth { latencyMs: number; sockets: number | null; rooms: number | null; chat: number | null; people: number | null }
async function probe(url: string | undefined): Promise<RealtimeHealth | null> {
  if (!url) return null;
  const started = performance.now();
  try {
    const reply = await fetch(new URL('/health', url), { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    if (!reply.ok) return null;
    const body = await reply.json().catch(() => ({})) as Partial<RealtimeHealth>;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    return { latencyMs: Math.round(performance.now() - started), sockets: num(body.sockets), rooms: num(body.rooms), chat: num(body.chat), people: num(body.people) };
  } catch {
    return null;
  }
}

async function databaseMs() {
  const started = performance.now();
  try {
    await db.execute(sql`select 1`);
    return Math.round(performance.now() - started);
  } catch {
    return null;
  }
}

/** Address friends can open: BOARD_PUBLIC_URL, or the free Cloudflare quick tunnel started by Docker Compose. */
export async function publicUrl(): Promise<string | null> {
  const fixed = process.env.BOARD_PUBLIC_URL?.trim();
  if (fixed) {
    try { return new URL(fixed).origin; } catch { /* ignore an invalid override */ }
  }
  const metrics = process.env.TUNNEL_METRICS_URL;
  if (!metrics) return null;
  const cached = store.tunnel;
  if (cached && Date.now() - cached.at < (cached.value ? 30_000 : 4_000)) return cached.value;
  let value: string | null = null;
  try {
    const reply = await fetch(new URL('/quicktunnel', metrics), { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    if (reply.ok) {
      const hostname = String(((await reply.json()) as { hostname?: string }).hostname ?? '').trim();
      if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(hostname)) value = `https://${hostname}`;
    }
  } catch { /* tunnel still starting or disabled */ }
  store.tunnel = { value, at: Date.now() };
  return value;
}

export async function publicHosts(): Promise<string[]> {
  const url = await publicUrl();
  try { return url ? [new URL(url).host] : []; } catch { return []; }
}

export async function systemSnapshot() {
  const [mem, net, gpuInfo, dbLatency, realtimeLatency, projectCount] = await Promise.all([
    memory(),
    network(),
    gpu(),
    databaseMs(),
    probe(process.env.REALTIME_INTERNAL_URL),
    db.select({ count: sql<number>`count(*)::int` }).from(projects).then((rows) => rows[0]?.count ?? 0).catch(() => null),
  ]);
  const cpu = cpuPercent();
  const friendsUrl = await publicUrl();
  return {
    publicUrl: friendsUrl,
    tunnelEnabled: Boolean(process.env.TUNNEL_METRICS_URL),
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    cpu: { percent: cpu, cores: os.cpus().length, model: os.cpus()[0]?.model ?? 'CPU' },
    memory: { total: mem.total, used: mem.used, percent: mem.total ? Math.round((mem.used / mem.total) * 100) : 0 },
    network: net,
    gpu: gpuInfo,
    services: {
      app: { ok: true, latencyMs: 0 },
      database: { ok: dbLatency !== null, latencyMs: dbLatency },
      realtime: { ok: realtimeLatency !== null, latencyMs: realtimeLatency?.latencyMs ?? null },
    },
    projects: projectCount,
    connections: {
      ...(await import('./accounts').then((m) => m.connectionStats()).catch(() => null)),
      websockets: realtimeLatency?.sockets ?? null,
      websocketPeople: realtimeLatency?.people ?? null,
      openRooms: realtimeLatency?.rooms ?? null,
    },
    platform: `${os.type()} ${os.release()} · Node ${process.version}`,
  };
}
