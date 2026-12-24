import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type { z } from 'zod';
import { db } from '@/db';
import { devices, knownDevices, profiles } from '@/db/schema';
import { PROJECT_COLORS, type Profile } from '../protocol';

const SESSION = 'tentacles_session';
const SESSION_SECONDS = 365 * 86400;
export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: Record<string, unknown>) { super(message); }
}
export const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
export const tokenValid = (value: string | null | undefined): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export function sameSecret(a: string, b: string) { return timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b))); }

export function input<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, parsed.error.issues.find((v) => v.code === 'custom')?.message ?? 'Проверьте поля запроса или формат файла.');
  return parsed.data;
}

export async function readBytes(request: Request, max: number) {
  if (Number(request.headers.get('content-length')) > max) throw new ApiError(413, 'Размер данных превышает допустимый лимит.');
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { void reader.cancel().catch(() => {}); throw new ApiError(413, 'Размер данных превышает допустимый лимит.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

export async function readJson(request: Request, max = 32 * 1024): Promise<unknown> {
  const bytes = await readBytes(request, max);
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { throw new ApiError(400, 'Не удалось прочитать JSON.'); }
}

export function enforceOrigin(request: Request, extraHosts: string[] = []) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new ApiError(403, 'Источник запроса не разрешён.');
  const origin = request.headers.get('origin');
  if (!origin) return;
  try {
    const host = new URL(origin).host;
    const allowed = [request.headers.get('host'), request.headers.get('x-forwarded-host')?.split(',')[0]?.trim(), new URL(request.url).host, ...extraHosts];
    if (allowed.includes(host)) return;
  } catch { /* deny */ }
  throw new ApiError(403, 'Источник запроса не разрешён.');
}

export function readSession(request: Request): string | undefined {
  const value = request.headers.get('cookie')?.split(';').find((c) => c.trimStart().startsWith(`${SESSION}=`))?.trim().slice(SESSION.length + 1);
  return tokenValid(value) ? value : undefined;
}
/** Resolves the signed-in profile AND the device that holds this cookie (for device management). */
export async function getSession(request: Request) {
  const credential = readSession(request);
  if (!credential) return null;
  const [row] = await db.select({ device: devices, profile: profiles }).from(devices)
    .innerJoin(profiles, eq(profiles.id, devices.profileId))
    .where(and(eq(devices.sessionHash, hash(credential)), gt(devices.expiresAt, new Date())));
  // Keep "last seen" fresh (throttled to once a minute) so the server can count active connections.
  if (row && Date.now() - row.device.lastSeenAt.getTime() > 60_000) {
    void db.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, row.device.id)).catch(() => {});
  }
  return row ?? null;
}
export async function getProfile(request: Request) {
  return (await getSession(request))?.profile ?? null;
}
/** Постоянный id браузера из localStorage (заголовок X-Device-Id). */
export function clientDeviceId(request: Request) {
  const value = request.headers.get('x-device-id')?.trim() ?? '';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : null;
}
/** Human-friendly default name for a device, derived from the browser user agent. */
export function deviceLabel(request: Request, wanted?: string) {
  const agent = request.headers.get('user-agent') ?? '';
  const name = (wanted ?? '').trim().slice(0, 120);
  const kind = /iPad|Tablet/i.test(agent) ? 'Планшет' : /iPhone|Android|Mobile/i.test(agent) ? 'Телефон' : 'Компьютер';
  return { name: name || kind, userAgent: agent.slice(0, 240), clientId: clientDeviceId(request) };
}
/** Creates a new device session for a profile and returns the cookie value to send to the browser. */
export async function createDevice(profileId: string, request: Request, wanted?: string) {
  const clientId = clientDeviceId(request);
  const count = await db.select({ id: devices.id, clientId: devices.clientId }).from(devices).where(and(eq(devices.profileId, profileId), gt(devices.expiresAt, new Date())));
  const known = Boolean(clientId && count.some((d) => d.clientId === clientId));
  if (!known && count.length >= 25) throw new ApiError(409, 'Достигнут лимит: 25 активных устройств. Отключите ненужные в списке устройств.');
  const credential = token();
  const info = deviceLabel(request, wanted);
  const fresh = { sessionHash: hash(credential), name: info.name, userAgent: info.userAgent, lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_SECONDS * 1000) };
  // Тот же браузер = та же строка: старая сессия заменяется новой, дубль не появляется.
  const [device] = await db.insert(devices).values({ profileId, clientId, ...fresh })
    .onConflictDoUpdate({ target: [devices.profileId, devices.clientId], set: fresh }).returning();
  if (clientId) await db.insert(knownDevices).values({ profileId, clientId }).onConflictDoNothing();
  return { device, credential };
}
export function clearSessionCookie(response: Response, request: Request) {
  const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const secure = forwarded === 'https' || new URL(request.url).protocol === 'https:';
  response.headers.append('Set-Cookie', `${SESSION}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
  return response;
}
export async function requireProfile(request: Request) {
  const profile = await getProfile(request);
  if (!profile) throw new ApiError(401, 'Сессия не найдена. Откройте рабочее пространство заново.');
  return profile;
}
export function identity(name: string) {
  const credential = token();
  const data = { name, color: PROJECT_COLORS[randomBytes(1)[0] % PROJECT_COLORS.length], sessionHash: hash(credential), expiresAt: new Date(Date.now() + SESSION_SECONDS * 1000) };
  return { data, credential };
}
export const publicProfile = ({ id, name, color, avatar }: Profile): Profile => ({ id, name, color, avatar: avatar ?? null });
export function checkSetup(value?: string) {
  const code = process.env.WORKSPACE_SETUP_CODE;
  if (code && (!value || !sameSecret(code, value))) throw new ApiError(403, 'Неверный код доступа к серверу.');
}
export async function renewDevice(device: typeof devices.$inferSelect, request?: Request) {
  const now = Date.now();
  const clientId = request ? clientDeviceId(request) : null;
  if (clientId && !device.clientId) {
    // Сессия из старой версии: привязываем её к постоянному id браузера.
    await db.delete(devices).where(and(eq(devices.profileId, device.profileId), eq(devices.clientId, clientId)));
    await db.update(devices).set({ clientId }).where(eq(devices.id, device.id));
  }
  if (device.expiresAt.getTime() - now < 120 * 86400 * 1000 || now - device.lastSeenAt.getTime() > 3600_000) {
    await db.update(devices).set({
      lastSeenAt: new Date(now),
      expiresAt: device.expiresAt.getTime() - now < 120 * 86400 * 1000 ? new Date(now + SESSION_SECONDS * 1000) : device.expiresAt,
    }).where(eq(devices.id, device.id));
  }
}
export function json(request: Request, body: unknown, status = 200, credential?: string) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  if (credential) {
    const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const secure = forwarded === 'https' || new URL(request.url).protocol === 'https:';
    headers.set('Set-Cookie', `${SESSION}=${credential}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure ? '; Secure' : ''}`);
  }
  return Response.json(body, { status, headers });
}
