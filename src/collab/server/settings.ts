import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { profiles, serverSettings } from '@/db/schema';
import { DEFAULT_POLICY, type DeskPolicy } from '../crypto/recovery-desk';
import { ApiError } from './http';

export async function requireAdmin(id: string) {
  const [me] = await db.select({ isAdmin: profiles.isAdmin, name: profiles.name }).from(profiles).where(eq(profiles.id, id));
  if (!me?.isAdmin) throw new ApiError(403, 'Доступно только владельцу сервера.');
  return me;
}
export async function getSetting(key: string) {
  const [row] = await db.select({ value: serverSettings.value }).from(serverSettings).where(eq(serverSettings.key, key));
  return row?.value ?? null;
}
export async function setSetting(key: string, value: string | null) {
  if (value === null) { await db.delete(serverSettings).where(eq(serverSettings.key, key)); return; }
  await db.insert(serverSettings).values({ key, value, updatedAt: new Date() }).onConflictDoUpdate({ target: serverSettings.key, set: { value, updatedAt: new Date() } });
}

const RECOVERY_KEY = 'recovery_public_key';
export interface RecoveryKey { publicKey: string; version: number; saved?: boolean }
export async function recoveryKey(): Promise<RecoveryKey | null> {
  try { return JSON.parse((await getSetting(RECOVERY_KEY)) ?? 'null') as RecoveryKey | null; } catch { return null; }
}
export const saveRecoveryKey = (value: RecoveryKey) => setSetting(RECOVERY_KEY, JSON.stringify(value));

/** Дата, когда владелец зашифровал сервер. После неё открытые карты и чаты создать нельзя. */
export const encryptedAt = () => getSetting('server_encrypted_at');
export const mailRecoveryOn = async () => (await getSetting('mail_recovery')) === '1';
export async function deskPolicy(): Promise<DeskPolicy> {
  try { return { ...DEFAULT_POLICY, ...JSON.parse((await getSetting('desk_policy')) ?? '{}') as Partial<DeskPolicy> }; } catch { return DEFAULT_POLICY; }
}
