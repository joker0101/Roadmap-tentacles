import { generateKeyPair, openSealed, toB64, wrapPrivateKey } from '../crypto/core';
import { cryptoReady } from '../crypto/envelope';
import { rawApi, sendJson } from './raw-api';

/** Новое устройство: одноразовая пара ключей и запрос, который подтверждает устройство с активной сессией. */
export interface LoginRequest { url: string; code: string; poll: string; expiresAt: string; publicKey: Uint8Array; privateKey: Uint8Array }
export async function startLoginRequest(purpose: 'login' | 'reset', login?: string): Promise<LoginRequest> {
  await cryptoReady();
  const pair = await generateKeyPair();
  const made = await rawApi<{ url: string; code: string; poll: string; expiresAt: string }>('auth/request', sendJson('POST', { publicKey: await toB64(pair.publicKey), purpose, login: login?.trim() || undefined, origin: window.location.origin }));
  return { ...made, ...pair };
}
export interface PollResult { status: 'waiting' | 'approved' | 'denied' | 'expired'; sealedKey?: string | null; grant?: string }
export const pollLoginRequest = <T extends PollResult>(r: LoginRequest) => rawApi<T>('auth/request/poll', sendJson('POST', { poll: r.poll }));
export const openHandedKey = (r: LoginRequest, sealed: string | null | undefined) => (sealed ? openSealed(r.publicKey, r.privateKey, sealed) : Promise.resolve(null));
export async function finishSessionReset(grant: string, newPassword: string, key: Uint8Array | null, email?: string) {
  return rawApi('auth/recover/session-finish', sendJson('POST', { grant, newPassword, wrap: key ? await wrapPrivateKey(newPassword, key) : undefined, email: email?.trim() || undefined }));
}
