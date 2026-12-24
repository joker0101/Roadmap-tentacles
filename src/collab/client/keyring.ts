'use client';

import { CONSENT_TEXT_VERSION } from '../crypto/recovery';
import { normalizeWord } from '../crypto/recovery-desk';
import { isSupportSealed, openSupport } from '../crypto/support-box';
import { storeOwner, unlockStore } from './store';
import { cryptoReady } from '../crypto/envelope';
import { escrowPrivateKey, fromB64, generateKeyPair, newContentKey, openEscrow, phraseFromPrivateKey, publicKeyFromPrivate, recoverPrivateKeyFromPhrase, sealTo, toB64, unwrapMapKey, unwrapPrivateKey, wrapMapKeyFor, wrapPrivateKey, type WrappedPrivateKey } from '../crypto/core';
import { rawApi, RequestFailure, sendJson } from './raw-api';
import { vaultClear, vaultGet, vaultSet } from './vault';

/** signed-out — нет сессии; none — ключи ещё не созданы; locked — созданы, но на этом устройстве не открыты. */
export type KeyStatus = 'signed-out' | 'none' | 'locked' | 'unlocked';
interface ServerKeys {
  keys: { publicKey: string; wrap: WrappedPrivateKey; hasEscrow: boolean; escrowVersion: number; hasWord: boolean; hasMailCopy: boolean } | null;
  grants: { projectId: string; keyVersion: number; wrapped: string }[];
  recovery: { publicKey: string; version: number } | null;
  mailRecovery: boolean;
  serverEncrypted: boolean;
}
type MapKeys = Record<string, Record<string, string>>;

let profileId: string | null = null;
let server: ServerKeys | null = null;
let privateKey: Uint8Array | null = null;
let mapKeys = new Map<string, Map<number, Uint8Array>>();
let loading: Promise<void> | null = null;

export const keyStatus = (): KeyStatus => (!server ? 'signed-out' : !server.keys ? 'none' : privateKey ? 'unlocked' : 'locked');
export const keyInfo = () => ({ status: keyStatus(), hasWord: server?.keys?.hasWord ?? false, serverEncrypted: server?.serverEncrypted ?? false, mailRecovery: server?.mailRecovery ?? false, hasEscrow: server?.keys?.hasEscrow ?? false, recovery: server?.recovery ?? null });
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
  // Ключей ещё нет: ключ своей карты сервер держит у себя и отдаёт только её участнику.
  for (const g of server?.grants ?? []) if (g.wrapped.startsWith('raw:') && !mapKeys.get(g.projectId)?.has(g.keyVersion)) remember(g.projectId, g.keyVersion, await fromB64(g.wrapped.slice(4)));
  if (!server?.keys || !privateKey) return;
  const pub = await fromB64(server.keys.publicKey);
  for (const g of server.grants) {
    if (g.wrapped.startsWith('raw:') || mapKeys.get(g.projectId)?.has(g.keyVersion)) continue;
    try { remember(g.projectId, g.keyVersion, await unwrapMapKey(pub, privateKey, g.wrapped)); } catch { /* обёртка для прежней пары ключей */ }
  }
}

/** Загружает ключи с сервера и из хранилища устройства. Вызывается при входе и по требованию. */
export function loadKeys(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    await cryptoReady();
    const me = (await rawApi<{ profile: { id: string } | null }>('directory')).profile;
    if (!me) {
      profileId = null; server = null; privateKey = null; mapKeys = new Map();
      await vaultClear();
      // Сессию отозвали («Это не я», смена пароля): открытых карт на экране остаться не должно.
      if (storeOwner()) { window.location.reload(); return; }
      changed(); return;
    }
    if (me.id !== profileId) { privateKey = null; mapKeys = new Map(); profileId = me.id; }
    server = await rawApi<ServerKeys>('keys');
    const saved = await vaultGet<{ privateKey: string | null; maps: MapKeys }>(vaultName(me.id));
    for (const [id, versions] of Object.entries(saved?.maps ?? {})) for (const [v, key] of Object.entries(versions)) if (!mapKeys.get(id)?.has(Number(v))) remember(id, Number(v), await fromB64(key));
    if (!privateKey && saved?.privateKey && server.keys) {
      const candidate = await fromB64(saved.privateKey);
      // Ключ с устройства подходит, только если открывает текущую пару (аккаунт мог сбросить ключи).
      if (await toB64(await publicKeyFromPrivate(candidate)) === server.keys.publicKey) privateKey = candidate;
    }
    await openGrants();
    if (privateKey) { unlockStore(me.id, privateKey); await refreshEscrow(); await refreshMailCopy(); await selfGrant(); }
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
/** «Восстановление одним письмом»: владелец включил копию ключа под секретом сервера. */
async function refreshMailCopy() {
  if (!server?.keys || !privateKey || !server.mailRecovery || server.keys.hasMailCopy) return;
  await rawApi('keys', sendJson('PATCH', { publicKey: server.keys.publicKey, mailCopy: await toB64(privateKey) }));
  server.keys.hasMailCopy = true;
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
  if (profileId) unlockStore(profileId, privateKey);
  // Карты, которые сервер зашифровал до первого входа: их ключи уже переложены на новую пару.
  await openGrants(); await refreshMailCopy(); await selfGrant(); await persist(); changed();
}
export async function unlockWithPassword(password: string) {
  await ensure();
  if (!server?.keys) throw new Error('Ключи ещё не созданы.');
  try { privateKey = await unwrapPrivateKey(password, server.keys.wrap); }
  catch { throw new Error('Пароль не открывает ключ. Если вы недавно сбросили пароль, откройте ключ секретным словом, другим устройством или прежним паролем.'); }
  await afterUnlock();
}
/** Секретное слово: сервер проверяет его по хэшу и отдаёт ключ, закрытый этим словом. */
export async function unlockWithWord(answer: string) {
  await ensure();
  const { wrap } = await rawApi<{ wrap: WrappedPrivateKey }>('keys/word', sendJson('POST', { answer }));
  privateKey = await unwrapPrivateKey(normalizeWord(answer), wrap);
  await afterUnlock();
}
/** Ключ передало другое устройство или копия под секретом сервера. */
export async function adoptPrivateKey(bytes: Uint8Array) {
  await loadKeys(true);
  if (!server?.keys || await toB64(await publicKeyFromPrivate(bytes)) !== server.keys.publicKey) throw new Error('Этот ключ от другого аккаунта.');
  privateKey = bytes;
  await afterUnlock();
}
export const wrapWithWord = async (answer: string) => (privateKey ? wrapPrivateKey(normalizeWord(answer), privateKey) : undefined);
/** Связать секретное слово с ключом: после этого слово вернёт данные без владельца сервера. */
export async function linkWord(answer: string) {
  const wrap = await wrapWithWord(answer);
  if (!wrap || !server?.keys) return;
  await rawApi('keys/word', sendJson('PUT', { answer, wrap }));
  server.keys.hasWord = true; changed();
}
/** Запечатать свой ключ на одноразовый ключ нового устройства. */
export async function sealMyKeyFor(publicKey: string) { return privateKey ? sealTo(await fromB64(publicKey), privateKey) : undefined; }
/** Открыть ключ, выданный мне: публичный ключ мой, приватный не покидает этот модуль. */
export async function openForMe(wrapped: string) { return server?.keys && privateKey ? openEscrow(await fromB64(server.keys.publicKey), privateKey, wrapped) : null; }
export const myKeyPair = async () => (server?.keys && privateKey ? { publicKey: await fromB64(server.keys.publicKey), privateKey } : null);
/** Пароль, с которым вошли, если он не открыл ключ: им обернём ключ, когда пользователь откроет его старым паролем или словом. */
let newPassword: string | null = null;
async function afterUnlock() { if (newPassword) { await rewrapWith(newPassword); newPassword = null; } if (privateKey && profileId) unlockStore(profileId, privateKey); await openGrants(); await refreshEscrow(); await refreshMailCopy(); await selfGrant(); await persist(); changed(); window.dispatchEvent(new CustomEvent('tentacles:keys-unlocked')); }
/** Обернуть ключ новым паролем (после разблокировки прежним паролем или словом). */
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
export async function forgetKeysOnDevice() { await vaultClear(); privateKey = null; mapKeys = new Map(); server = null; profileId = null; loading = null; changed(); }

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
    throw new RequestFailure(428, keyStatus() === 'unlocked' ? 'Нет ключа этой карты. Попросите владельца открыть карту или прислать ссылку с ключом.' : 'Карта зашифрована. Разблокируйте ключи: введите пароль или секретное слово.', { locked: true });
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

/** Ключ новой карты для её владельца. Личный ключ для этого открывать не нужно; если его ещё нет, ключ карты до первого входа с паролем хранит сервер. */
export async function wrapNewMap(key: Uint8Array) {
  await ensure();
  if (!server) throw new RequestFailure(401, 'Войдите в аккаунт.', {});
  return server.keys ? wrapMapKeyFor(await fromB64(server.keys.publicKey), key) : `raw:${await toB64(key)}`;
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
/** Владелец закрыл окно с ключом: слова сохранены. */
export const confirmRecoverySaved = () => rawApi('keys/recovery-saved', { method: 'POST' });
/** Слова ключа владельца → приватный ключ. Проверяем, что ключ действующий. */
export async function ownerKeyFromPhrase(phrase: string) {
  await ensure();
  const recovery = server?.recovery;
  if (!recovery) throw new Error('Ключ владельца не создан.');
  const bytes = await recoverPrivateKeyFromPhrase(phrase, recovery.publicKey).catch(() => { throw new Error('Это не действующий ключ владельца: проверьте слова и их порядок.'); });
  return { publicKey: await fromB64(recovery.publicKey), privateKey: bytes, version: recovery.version };
}
export function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => alphabet[n % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
}
/** Код из письма: ключ остаётся прежним, меняется только пароль. */
export async function finishDeskReset(login: string, code: string, newPassword: string) {
  const clean = code.trim().toUpperCase();
  const { wrap } = await rawApi<{ wrap: WrappedPrivateKey | null }>('auth/support/reset-view', sendJson('POST', { login, code: clean }));
  const key = wrap ? await unwrapPrivateKey(clean, wrap) : null;
  return rawApi('auth/support/reset', sendJson('POST', { login, code: clean, newPassword, wrap: key ? await wrapPrivateKey(newPassword, key) : undefined }));
}

/* ---------- ключ в адресе (#key=) ---------- */

export const keyToHash = async (key: Uint8Array) => (await toB64(key)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function keyFromHash(value: string | null): Promise<Uint8Array | null> {
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  await cryptoReady();
  return fromB64(`${value.replace(/-/g, '+').replace(/_/g, '/')}=`);
}

/* ---------- обращения в поддержку ---------- */

/** Обращение видят автор и владелец сервера. Без ключа показываем замок вместо шифртекста. */
export async function openTicketText(t: { subject: string; text: string; reply: string | null }, side: 'a' | 'o') {
  const pair = await myKeyPair();
  const open = async (value: string) => {
    if (!isSupportSealed(value)) return value;
    try { return await openSupport(value, side, pair?.publicKey ?? new Uint8Array(32), pair?.privateKey ?? new Uint8Array(32)); } catch { return '🔒 Откройте данные во вкладке «Шифрование».'; }
  };
  const reply = t.reply && await open(t.reply), text = await open(t.text);
  if (!isSupportSealed(t.text) || !text.startsWith('{')) return { reply, text };
  const box = JSON.parse(text) as { s: string; t: string };
  return { reply, subject: box.s, text: box.t };
}
