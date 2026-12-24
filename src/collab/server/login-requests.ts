import { and, count, eq, gt, lt } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { db } from '@/db';
import { devices, loginRequests, profiles } from '@/db/schema';
import { changeEmail, normalizeLogin, notifyNewDevice, resetPassword } from './accounts';
import { ApiError, createDevice, hash, publicProfile, token, tokenValid } from './http';
import type { Wrap } from './keys';
import { addNotice, issueAction, origin, takeAction } from './notices';
import { logSecurity, requestMeta } from './security';
import { publicUrl } from './system';

/**
 * Вход и сброс пароля с помощью устройства, где вы уже вошли.
 * Новое устройство показывает QR и код, устройство с активной сессией подтверждает.
 * Приватный ключ оно запечатывает на одноразовый публичный ключ нового устройства: сервер его не видит.
 */
const TTL_MS = 5 * 60_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const cleanCode = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

const asked = new Map<string, number[]>();
function limit(key: string, max: number, windowMs: number) {
  const now = Date.now(), list = (asked.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) return false;
  list.push(now); asked.set(key, list);
  if (asked.size > 5000) for (const [k, v] of asked) if (now - v[v.length - 1] > 3600_000) asked.delete(k);
  return true;
}

export async function createLoginRequest(req: Request, body: { publicKey: string; purpose: 'login' | 'reset'; login?: string; origin?: string }) {
  const from = origin(req);
  if (!limit(`ip:${from.ip}`, 30, 10 * 60_000)) throw new ApiError(429, 'Слишком много QR-кодов подряд. Подождите 10 минут.');
  await db.delete(loginRequests).where(lt(loginRequests.expiresAt, new Date()));
  const secret = token(), poll = token(), code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  const expiresAt = new Date(Date.now() + TTL_MS);
  const [row] = await db.insert(loginRequests).values({
    tokenHash: hash(secret), codeHash: hash(code), pollHash: hash(poll), purpose: body.purpose, publicKey: body.publicKey,
    device: from.device, ip: from.ip.slice(0, 64), region: from.region.slice(0, 120), expiresAt,
  }).returning({ id: loginRequests.id });
  // Указан логин — вопрос появится и в открытой программе. Ответ одинаков для любого логина.
  if (body.login) {
    const login = normalizeLogin(body.login);
    const [who] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.login, login));
    if (who && limit(`login:${login}`, 3, 3600_000)) await addNotice(who.id, body.purpose === 'reset' ? 'approve-reset' : 'approve-login', body.purpose === 'reset' ? 'Запрошен новый пароль' : 'Запрошен вход', `${from.device}, регион: ${from.region}. Если это вы, сверьте код ${code.slice(0, 4)}-${code.slice(4)} на новом устройстве и подтвердите. Если не вы — отклоните.`, row.id);
  }
  const site = (await publicUrl()) ?? (body.origin && /^https?:\/\/[^/\s]+$/.test(body.origin) ? body.origin : new URL(req.url).origin);
  return { url: `${site}/#approve=${secret}`, code: `${code.slice(0, 4)}-${code.slice(4)}`, poll, expiresAt: expiresAt.toISOString() };
}

type Lookup = { token?: string; code?: string; id?: string };
/** По ссылке или коду — любая активная сессия. По id (из уведомления) — только тот, кому пришло уведомление. */
async function findRequest(actorId: string, by: Lookup) {
  if (by.code && !limit(`code:${actorId}`, 20, 10 * 60_000)) throw new ApiError(429, 'Слишком много попыток. Подождите 10 минут.');
  const where = by.token && tokenValid(by.token) ? eq(loginRequests.tokenHash, hash(by.token)) : by.code ? eq(loginRequests.codeHash, hash(cleanCode(by.code))) : by.id ? eq(loginRequests.id, by.id) : null;
  const [row] = where ? await db.select().from(loginRequests).where(and(where, gt(loginRequests.expiresAt, new Date()))) : [];
  if (row && by.id) {
    const { notices } = await import('@/db/schema');
    const [mine] = await db.select({ id: notices.id }).from(notices).where(and(eq(notices.refId, row.id), eq(notices.profileId, actorId)));
    if (!mine) throw new ApiError(404, 'Запрос не найден.');
  }
  if (!row || row.status !== 'waiting') throw new ApiError(404, 'Код уже использован или истёк. Обновите QR на новом устройстве.');
  return row;
}
export async function viewLoginRequest(actorId: string, by: Lookup) {
  const row = await findRequest(actorId, by);
  return { id: row.id, purpose: row.purpose, device: row.device, region: row.region, ip: row.ip, publicKey: row.publicKey };
}
export async function decideLoginRequest(req: Request, actorId: string, body: Lookup & { accept: boolean; sealedKey?: string }) {
  const row = await findRequest(actorId, body);
  const done = await db.update(loginRequests).set(body.accept ? { status: 'approved', profileId: actorId, sealedKey: body.sealedKey ?? null, expiresAt: new Date(Date.now() + 2 * 60_000) } : { status: 'denied' })
    .where(and(eq(loginRequests.id, row.id), eq(loginRequests.status, 'waiting'))).returning({ id: loginRequests.id });
  if (!done.length) throw new ApiError(409, 'По этому запросу решение уже принято.');
  await logSecurity({ type: body.accept ? 'qr_approved' : 'qr_denied', profileId: actorId, ...requestMeta(req), detail: `${row.purpose === 'reset' ? 'сброс пароля' : 'вход'}: ${row.device}, регион: ${row.region}` });
  return { ok: true };
}

/** Новое устройство спрашивает, приняли ли его. После одобрения запрос срабатывает один раз. */
export async function pollLoginRequest(req: Request, poll: string, deviceName?: string) {
  const [row] = tokenValid(poll) ? await db.select().from(loginRequests).where(eq(loginRequests.pollHash, hash(poll))) : [];
  if (!row || row.expiresAt.getTime() < Date.now()) return { status: 'expired' as const };
  if (row.status !== 'approved') return { status: row.status };
  const [used] = await db.delete(loginRequests).where(and(eq(loginRequests.id, row.id), eq(loginRequests.status, 'approved'))).returning();
  if (!used?.profileId) return { status: 'expired' as const };
  if (used.purpose === 'reset') return { status: 'approved' as const, sealedKey: used.sealedKey, grant: await issueAction('session_reset', used.profileId, 10 * 60_000) };
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, used.profileId));
  // Подтвердившую сессию могли отозвать за эти секунды.
  const [alive] = await db.select({ n: count() }).from(devices).where(and(eq(devices.profileId, used.profileId), gt(devices.expiresAt, new Date())));
  if (!profile || !alive.n) return { status: 'expired' as const };
  await logSecurity({ type: 'login_ok', profileId: profile.id, login: profile.login, ...requestMeta(req), detail: 'вход по QR с подтверждением на другом устройстве' });
  await notifyNewDevice(profile, req, 'Выполнен вход по QR-коду с подтверждением', false);
  const made = await createDevice(profile.id, req, deviceName);
  return { status: 'approved' as const, sealedKey: used.sealedKey, actor: publicProfile(profile), credential: made.credential };
}
export async function finishSessionReset(req: Request, body: { grant: string; newPassword: string; wrap?: Wrap; email?: string; deviceName?: string }) {
  const action = await takeAction('session_reset', body.grant);
  const made = await resetPassword(req, action.profileId, body.newPassword, body.deviceName, body.wrap);
  // Новая почта начинает работать только после кода из письма.
  if (body.email) await changeEmail(action.profileId, { email: body.email });
  return made;
}
