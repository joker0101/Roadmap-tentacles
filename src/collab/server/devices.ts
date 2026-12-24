import { randomBytes, randomInt } from 'node:crypto';
import { and, desc, eq, gt, lt, ne } from 'drizzle-orm';
import { db } from '@/db';
import { pairCodes, profiles, devices } from '@/db/schema';
import { ApiError, clearSessionCookie, createDevice, hash, publicProfile } from './http';
import { notifyNewDevice } from './accounts';
import { logSecurity, requestMeta } from './security';
import type { Profile } from '../protocol';
import type { NextRequest } from 'next/server';

type Req = Request | NextRequest;

// Pairing / recovery codes: no look-alike characters (0/O, 1/I) so they are easy to read aloud.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_TTL_MS = 10 * 60 * 1000;
const MAX_PAIR_CODES = 5;

const normalize = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
const randomCode = (length: number) => Array.from({ length }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
const grouped = (code: string) => code.match(/.{1,4}/g)!.join('-');

/** Active devices of the profile, newest activity first. */
export async function listDevices(profileId: string, currentDeviceId: string | undefined) {
  const rows = await db.select({ id: devices.id, name: devices.name, userAgent: devices.userAgent, createdAt: devices.createdAt, lastSeenAt: devices.lastSeenAt })
    .from(devices).where(and(eq(devices.profileId, profileId), gt(devices.expiresAt, new Date())))
    .orderBy(desc(devices.lastSeenAt));
  return rows.map((row) => ({
    id: row.id, name: row.name, createdAt: row.createdAt.toISOString(), lastSeenAt: row.lastSeenAt.toISOString(),
    current: row.id === currentDeviceId,
  }));
}

/** Disconnects one device. The profile and its other devices stay signed in. */
export async function revokeDevice(profileId: string, deviceId: string) {
  const [row] = await db.delete(devices).where(and(eq(devices.id, deviceId), eq(devices.profileId, profileId))).returning({ id: devices.id });
  if (!row) throw new ApiError(404, 'Устройство не найдено.');
  await logSecurity({ type: 'sessions_revoked', profileId, detail: 'отключено одно устройство' });
}

/** Отключает все устройства, кроме текущего (в том числе дубли из старых версий). */
export async function revokeOtherDevices(profileId: string, currentId: string) {
  const rows = await db.delete(devices).where(and(eq(devices.profileId, profileId), ne(devices.id, currentId))).returning({ id: devices.id });
  await logSecurity({ type: 'sessions_revoked', profileId, detail: `отключены другие устройства: ${rows.length}` });
  return { removed: rows.length };
}

/** Creates a short single-use code. Enter it on the phone to sign in to the same profile. */
export async function createPairCode(profileId: string) {
  const code = randomCode(8);
  const expiresAt = new Date(Date.now() + PAIR_TTL_MS);
  await db.transaction(async (tx) => {
    await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, profileId)).for('update');
    await tx.delete(pairCodes).where(lt(pairCodes.expiresAt, new Date()));
    const active = await tx.select({ codeHash: pairCodes.codeHash }).from(pairCodes).where(eq(pairCodes.profileId, profileId));
    if (active.length >= MAX_PAIR_CODES) throw new ApiError(409, 'Слишком много активных кодов. Подождите 10 минут или дождитесь входа с телефона.');
    await tx.insert(pairCodes).values({ codeHash: hash(normalize(code)), profileId, expiresAt });
  });
  return { code: grouped(code), expiresAt: expiresAt.toISOString() };
}

const failDelay = () => new Promise((resolve) => setTimeout(resolve, 400));

/** Phone side: exchange the code for a device session of the same profile. Code is consumed atomically. */
export async function redeemPairCode(request: Req, code: string, deviceName?: string) {
  const [row] = await db.delete(pairCodes)
    .where(and(eq(pairCodes.codeHash, hash(normalize(code))), gt(pairCodes.expiresAt, new Date())))
    .returning({ profileId: pairCodes.profileId });
  if (!row) { await failDelay(); throw new ApiError(404, 'Код не найден или истёк. Создайте новый код на основном устройстве.'); }
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, row.profileId));
  if (!profile) throw new ApiError(404, 'Профиль не найден.');
  await logSecurity({ type: 'login_ok', profileId: profile.id, login: profile.login, ...requestMeta(request as Request), detail: 'вход по одноразовому коду' });
  await notifyNewDevice(profile, request as Request, 'Выполнен вход по одноразовому коду', false);
  const made = await createDevice(profile.id, request as Request, deviceName);
  return { profile: publicProfile(profile) as Profile, credential: made.credential };
}

/** Creates (or rotates) the recovery key. It is shown once; only its hash is stored. */
export async function createRecoveryKey(profileId: string) {
  const key = randomCode(20);
  await db.update(profiles).set({ recoveryHash: hash(normalize(key)) }).where(eq(profiles.id, profileId));
  return { key: grouped(key) };
}

/** Recovery on a new device: the key restores access to the profile, the old key is then rotated. */
export async function recoverWithKey(request: Req, key: string, deviceName?: string) {
  const [profile] = await db.select().from(profiles).where(eq(profiles.recoveryHash, hash(normalize(key))));
  if (!profile) { await failDelay(); throw new ApiError(404, 'Ключ восстановления не найден. Проверьте написание.'); }
  const made = await createDevice(profile.id, request as Request, deviceName);
  // Rotate the key so a leaked copy cannot be reused after a successful recovery.
  await db.update(profiles).set({ recoveryHash: hash(randomBytes(32).toString('hex')) }).where(eq(profiles.id, profile.id));
  return { profile: publicProfile(profile) as Profile, credential: made.credential, key: null as string | null };
}

export { clearSessionCookie };
