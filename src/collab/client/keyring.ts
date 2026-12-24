'use client';

import { CONSENT_TEXT_VERSION } from '../crypto/recovery';
import { cryptoReady } from '../crypto/envelope';
import { escrowPrivateKey, fromB64, generateKeyPair, newContentKey, openEscrow, phraseFromPrivateKey, privateKeyFromPhrase, recoverPrivateKeyFromPhrase, toB64, unwrapMapKey, unwrapPrivateKey, wrapMapKeyFor, wrapPrivateKey, type WrappedPrivateKey } from '../crypto/core';
import { rawApi, RequestFailure, sendJson } from './raw-api';
import { vaultDelete, vaultGet, vaultSet } from './vault';

/** signed-out — нет сессии; none — ключи ещё не созданы; locked — созданы, но на этом устройстве не открыты. */
export type KeyStatus = 'signed-out' | 'none' | 'locked' | 'unlocked';
interface ServerKeys {
  keys: { publicKey: string; wrap: WrappedPrivateKey; hasEscrow: boolean; escrowVersion: number; seedConfirmed: boolean } | null;
  grants: { projectId: string; keyVersion: number; wrapped: string }[];
  recovery: { publicKey: string; version: number } | null;
}
type MapKeys = Record<string, Record<string, string>>;

let profileId: string | null = null;
let server: ServerKeys | null = null;
let privateKey: Uint8Array | null = null;
let mapKeys = new Map<string, Map<number, Uint8Array>>();
let loading: Promise<void> | null = null;

export const keyStatus = (): KeyStatus => (!server ? 'signed-out' : !server.keys ? 'none' : privateKey ? 'unlocked' : 'locked');
export const keyInfo = () => ({ status: keyStatus(), seedConfirmed: server?.keys?.seedConfirmed ?? false, hasEscrow: server?.keys?.hasEscrow ?? false, recovery: server?.recovery ?? null });
const changed = () => window.dispatchEvent(new CustomEvent('tentacles:keys-changed'));
const vaultName = (id: string) => `profile:${id}`;

async function persist() {
  if (!profileId) return;
  const maps: MapKeys = {};
  for (const [id, versions] of mapKeys) { maps[id] = {}; for (const [v, key] of versions) maps[id][v] = await toB64(key); }
  await vaultSet(vaultName(profileId), { privateKey: privateKey ? await toB64(privateKey) : null, maps });
}
function remember(id: string, version: number, key: Uint8Array) {
  const versions = mapKeys.get(id) ?? new Map<number, Uint8Array>();
  versions.set(version, key); mapKeys.set(id, versions);
}
async function openGrants() {
  if (!server?.keys || !privateKey) return;
  const pub = await fromB64(server.keys.publicKey);
  for (const g of server.grants) {
    if (mapKeys.get(g.projectId)?.has(g.keyVersion)) continue;
    try { remember(g.projectId, g.keyVersion, await unwrapMapKey(pub, privateKey, g.wrapped)); } catch { /* обёртка для прежней пары ключей */ }
  }
}

/** Загружает ключи с сервера и из хранилища устройства. Вызывается при входе и по требованию. */
export function loadKeys(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    await cryptoReady();
    const me = (await rawApi<{ profile: { id: string } | null }>('directory')).profile;
    if (!me) { profileId = null; server = null; privateKey = null; mapKeys = new Map(); changed(); return; }
    if (me.id !== profileId) { privateKey = null; mapKeys = new Map(); profileId = me.id; }
    server = await rawApi<ServerKeys>('keys');
    const saved = await vaultGet<{ privateKey: string | null; maps: MapKeys }>(vaultName(me.id));
    for (const [id, versions] of Object.entries(saved?.maps ?? {})) for (const [v, key] of Object.entries(versions)) if (!mapKeys.get(id)?.has(Number(v))) remember(id, Number(v), await fromB64(key));
    if (!privateKey && saved?.privateKey && server.keys) {
      const candidate = await fromB64(saved.privateKey);
      // Ключ с устройства подходит, только если открывает текущую пару (аккаунт мог сбросить ключи).
      try { await recoverPrivateKeyFromPhrase(phraseFromPrivateKey(candidate), server.keys.publicKey); privateKey = candidate; } catch { /* пара сменилась */ }
    }
    await openGrants();
    if (privateKey) { await refreshEscrow(); await selfGrant(); }
    await persist();
    changed();
  })().catch((e) => { loading = null; throw e; });
  return loading;
}
const ensure = async () => { if (!server) await loadKeys(true); };

/** Владелец создал (или сменил) ключ восстановления позже: обновляем escrow-копию. */
async function refreshEscrow() {
  if (!server?.keys || !server.recovery || !privateKey || (server.keys.hasEscrow && server.keys.escrowVersion === server.recovery.version)) return;
  const escrow = await escrowPrivateKey(await fromB64(server.recovery.publicKey), privateKey);
  await rawApi('keys', sendJson('PATCH', { publicKey: server.keys.publicKey, escrow, escrowVersion: server.recovery.version }));
  server.keys.hasEscrow = true; server.keys.escrowVersion = server.recovery.version;
}
/** Ключ пришёл по ссылке (#key=): сохраняем обёртку для себя, чтобы карта открывалась на других устройствах. */
async function selfGrant() {
  if (!server?.keys || !profileId) return;
  const have = new Set(server.grants.map((g) => `${g.projectId}:${g.keyVersion}`));
  const pub = await fromB64(server.keys.publicKey);
  for (const [id, versions] of mapKeys) for (const [version, key] of versions) {
    if (have.has(`${id}:${version}`)) continue;
    try { await rawApi(`projects/${id}/keys`, sendJson('POST', { keyVersion: version, grants: [{ userId: profileId, wrapped: await wrapMapKeyFor(pub, key) }] })); } catch { /* старая версия или нет доступа */ }
  }
}

export async function createUserKeys(password: string, replace = false) {
  await ensure();
  const pair = await generateKeyPair();
  const recovery = server?.recovery ?? null;
  const body = {
    publicKey: await toB64(pair.publicKey), wrap: await wrapPrivateKey(password, pair.privateKey),
    escrow: recovery ? await escrowPrivateKey(await fromB64(recovery.publicKey), pair.privateKey) : '', escrowVersion: recovery?.version ?? 0,
    consentTextVersion: CONSENT_TEXT_VERSION, replace,
  };
  server = await rawApi<ServerKeys>('keys', sendJson('POST', body));
  privateKey = pair.privateKey;
  await selfGrant(); await persist(); changed();
}
export async function unlockWithPassword(password: string) {
  await ensure();
  if (!server?.keys) throw new Error('Ключи ещё не созданы.');
  try { privateKey = await unwrapPrivateKey(password, server.keys.wrap); }
  catch { throw new Error('Пароль не открывает ключ. Если вы недавно сбросили пароль, введите прежний пароль или фразу из 24 слов.'); }
  await afterUnlock();
}
export async function unlockWithPhrase(phrase: string, currentPassword?: string) {
  await ensure();
  if (!server?.keys) throw new Error('Ключи ещё не созданы.');
  privateKey = await recoverPrivateKeyFromPhrase(phrase, server.keys.publicKey);
  if (currentPassword) await rewrapWith(currentPassword);
  await afterUnlock();
}
/** Пароль, с которым вошли, если он не открыл ключ: им обернём ключ, когда пользователь откроет его старым паролем или фразой. */
let newPassword: string | null = null;
async function afterUnlock() { if (newPassword) { await rewrapWith(newPassword); newPassword = null; } await openGrants(); await refreshEscrow(); await selfGrant(); await persist(); changed(); window.dispatchEvent(new CustomEvent('tentacles:keys-unlocked')); }
/** Обернуть ключ новым паролем (после разблокировки прежним паролем или фразой). */
export async function rewrapWith(password: string) {
  if (!server?.keys || !privateKey) return;
  const wrap = await wrapPrivateKey(password, privateKey);
  await rawApi('keys', sendJson('PATCH', { publicKey: server.keys.publicKey, wrap }));
  server.keys.wrap = wrap;
}
export async function wrapForNewPassword(password: string) { return privateKey ? wrapPrivateKey(password, privateKey) : undefined; }

/** Сразу после входа или регистрации, пока пароль известен: открыть ключи или создать их. */
export async function afterLogin(password: string): Promise<'created' | 'unlocked' | 'locked'> {
  await loadKeys(true);
  if (!server) return 'locked';
  if (!server.keys) { await createUserKeys(password); return 'created'; }
  if (privateKey) {
    // Ключ уже открыт на устройстве, но обёрнут прежним паролем (пароль сбросили): обновляем обёртку.
    try { await unwrapPrivateKey(password, server.keys.wrap); } catch { await rewrapWith(password); }
    return 'unlocked';
  }
  try { await unlockWithPassword(password); return 'unlocked'; } catch { newPassword = password; return 'locked'; }
}
export function seedPhrase() { return privateKey ? phraseFromPrivateKey(privateKey) : null; }
export async function confirmSeed() {
  if (!server?.keys) return;
  await rawApi('keys', sendJson('PATCH', { publicKey: server.keys.publicKey, seedConfirmed: true }));
  server.keys.seedConfirmed = true; changed();
}
export async function forgetKeysOnDevice() { if (profileId) await vaultDelete(vaultName(profileId)); privateKey = null; mapKeys = new Map(); server = null; profileId = null; loading = null; changed(); }

/* ---------- ключи карт ---------- */

/** Ключи карты от нового к старому. Если нужного нет — один раз перечитывает выданные ключи с сервера. */
export async function keysForMap(id: string, version: number): Promise<Uint8Array[]> {
  await cryptoReady();
  if (!mapKeys.get(id)?.has(version)) {
    if (!server) await loadKeys(true).catch(() => {});
    if (server && !mapKeys.get(id)?.has(version)) { server = await rawApi<ServerKeys>('keys'); await openGrants(); await persist(); }
  }
  const versions = mapKeys.get(id);
  if (!versions?.has(version)) {
    if (keyStatus() !== 'unlocked') window.dispatchEvent(new CustomEvent('tentacles:unlock-needed'));
    throw new RequestFailure(428, keyStatus() === 'unlocked' ? 'Нет ключа этой карты. Попросите владельца открыть карту или прислать ссылку с ключом.' : 'Карта зашифрована. Разблокируйте ключи: введите пароль или фразу из 24 слов.', { locked: true });
  }
  return [...versions].sort((a, b) => b[0] - a[0]).map(([, key]) => key);
}
export const knownKeys = (id: string) => [...(mapKeys.get(id) ?? [])].sort((a, b) => b[0] - a[0]).map(([, key]) => key);
export async function latestKey(id: string) { const v = [...(mapKeys.get(id) ?? [])].sort((a, b) => b[0] - a[0])[0]; return v ? { version: v[0], key: v[1] } : null; }
export async function addMapKey(id: string, version: number, key: Uint8Array) { remember(id, version, key); await persist(); if (privateKey) await selfGrant(); }
export async function newMapKey() { await cryptoReady(); return newContentKey(); }
let grantsAt = 0;
/** Владелец мог выдать ключ позже. Перечитываем выданные ключи не чаще раза в 20 секунд. */
export async function refreshGrants() {
  if (!server || Date.now() - grantsAt < 20_000) return;
  grantsAt = Date.now();
  server = await rawApi<ServerKeys>('keys');
  await openGrants(); await persist();
}
export async function wrapForMe(key: Uint8Array) {
  if (!server?.keys || !privateKey || !profileId) throw new RequestFailure(428, 'Сначала включите шифрование: кабинет → «Шифрование».', { locked: true });
  return { userId: profileId, wrapped: await wrapMapKeyFor(await fromB64(server.keys.publicKey), key) };
}

interface ProjectKeys { keyVersion: number; members: { userId: string; name: string; publicKey: string | null; granted: boolean }[] }
export const projectKeys = (id: string) => rawApi<ProjectKeys>(`projects/${id}/keys`);
/** Владелец открыл карту: выдаём ключ участникам, у которых есть пара ключей, но нет обёртки. */
export async function grantMissing(id: string) {
  const info = await projectKeys(id);
  const key = mapKeys.get(id)?.get(info.keyVersion);
  if (!info.keyVersion || !key) return;
  const grants = [];
  for (const m of info.members) if (!m.granted && m.publicKey) grants.push({ userId: m.userId, wrapped: await wrapMapKeyFor(await fromB64(m.publicKey), key) });
  if (grants.length) await rawApi(`projects/${id}/keys`, sendJson('POST', { keyVersion: info.keyVersion, grants }));
}
export async function wrapForMembers(id: string, key: Uint8Array) {
  const { members } = await projectKeys(id), me = await wrapForMe(key);
  const grants = [me];
  for (const m of members) if (m.userId !== me.userId && m.publicKey) grants.push({ userId: m.userId, wrapped: await wrapMapKeyFor(await fromB64(m.publicKey), key) });
  return grants;
}

/* ---------- владелец сервера: ключ восстановления ---------- */

/** Создаёт ключ восстановления. Фразу видит только владелец, на сервер уходит публичная часть. */
export async function createRecoveryKey(): Promise<string> {
  const pair = await generateKeyPair();
  const recovery = await rawApi<{ publicKey: string; version: number }>('keys/recovery', sendJson('POST', { publicKey: await toB64(pair.publicKey) }));
  if (server) server.recovery = recovery;
  await refreshEscrow();
  changed();
  const phrase = phraseFromPrivateKey(pair.privateKey);
  pair.privateKey.fill(0);
  return phrase;
}
/** Открывает escrow-копию фразой владельца и оборачивает ключ пользователя одноразовым кодом. */
export async function restoreFromEscrow(phrase: string, ticketId: string, reason: string) {
  const recoveryPrivate = privateKeyFromPhrase(phrase);
  try {
    const recovery = server?.recovery;
    if (!recovery) throw new Error('Ключ восстановления не настроен.');
    await recoverPrivateKeyFromPhrase(phrase, recovery.publicKey).catch(() => { throw new Error('Это не действующий ключ восстановления сервера.'); });
    const box = await rawApi<{ escrow: string; escrowVersion: number }>(`keys/tickets/${ticketId}`, { method: 'POST' });
    if (box.escrowVersion !== recovery.version) throw new Error(`Копия сделана ключом восстановления версии ${box.escrowVersion}. Нужна фраза той версии.`);
    const userPrivate = await openEscrow(await fromB64(recovery.publicKey), recoveryPrivate, box.escrow);
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => alphabet[n % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
    const wrap = await wrapPrivateKey(code, userPrivate);
    userPrivate.fill(0);
    return { code, ...await rawApi<{ url: string; emailed: boolean }>(`keys/tickets/${ticketId}/complete`, sendJson('POST', { wrap, reason })) };
  } finally { recoveryPrivate.fill(0); }
}
/** Ссылка #recover= и код от владельца: ключ остаётся прежним, меняется только пароль. */
export async function finishSupportReset(token: string, code: string, newPassword: string) {
  const { wrap } = await rawApi<{ wrap: WrappedPrivateKey }>('auth/support/reset-view', sendJson('POST', { token }));
  let key: Uint8Array;
  try { key = await unwrapPrivateKey(code.trim().toUpperCase(), wrap); } catch { throw new Error('Код не подходит. Проверьте его у владельца сервера.'); }
  return rawApi('auth/support/reset', sendJson('POST', { token, newPassword, wrap: await wrapPrivateKey(newPassword, key) }));
}
/** «У меня есть секретная фраза»: доказываем владение ключом и задаём новый пароль. */
export async function resetByPhrase(login: string, phrase: string, newPassword: string) {
  const c = await rawApi<{ id: string; publicKey: string; challenge: string }>('auth/phrase/start', sendJson('POST', { login }));
  const key = await recoverPrivateKeyFromPhrase(phrase, c.publicKey);
  const answer = await toB64(await openEscrow(await fromB64(c.publicKey), key, c.challenge));
  return rawApi('auth/phrase/finish', sendJson('POST', { id: c.id, answer, newPassword, wrap: await wrapPrivateKey(newPassword, key) }));
}

/* ---------- ключ в адресе (#key=) ---------- */

export const keyToHash = async (key: Uint8Array) => (await toB64(key)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function keyFromHash(value: string | null): Promise<Uint8Array | null> {
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  await cryptoReady();
  return fromB64(`${value.replace(/-/g, '+').replace(/_/g, '/')}=`);
}
