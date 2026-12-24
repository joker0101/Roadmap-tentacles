'use client';

import type { NodeAttachment } from '@/legacy/types/mindmap';
import { fromB64, newContentKey, sealTo } from '../crypto/core';
import { cryptoReady, isSealed, openString, sealFile, sealString } from '../crypto/envelope';
import { groupContext, LOCKED_CHAT, messageContext, openMessage } from '../crypto/chat-seal';
import { mentionedIds } from '../mentions';
import { newId, type ChatBootstrap, type ChatGroup, type ChatMessage } from '../protocol';
import { keyStatus, loadKeys, openForMe, wrapForMe } from './keyring';
import { rawApi, rawFetch, RequestFailure, sendJson } from './raw-api';

/** Чаты с шифрованием: сервер получает только шифртекст, ключ диалога обёрнут каждому участнику. */
type Dialog = Map<number, Uint8Array>;
interface Missing { groupId: string; keyVersion: number; userId: string; publicKey: string }
const dialogs = new Map<string, Dialog>();
const versions = new Map<string, number>();
let readAt = 0;
let later: ReturnType<typeof setTimeout> | null = null;
const PAUSE = 8_000;

async function loadChatKeys(force = false) {
  if (keyStatus() === 'signed-out') await loadKeys().catch(() => {});
  if (keyStatus() !== 'unlocked') return;
  const rest = readAt + PAUSE - Date.now();
  if (!force && rest > 0) {
    // Проверка не пропадает, а откладывается: иначе новый участник ждал бы ключ до следующего опроса.
    later ??= setTimeout(() => { later = null; void loadChatKeys(true).catch(() => {}); }, rest);
    return;
  }
  readAt = Date.now();
  const { grants, missing } = await rawApi<{ grants: { groupId: string; keyVersion: number; wrapped: string }[]; missing: Missing[] }>('chat/keys');
  for (const g of grants) {
    if (dialogs.get(g.groupId)?.has(g.keyVersion)) continue;
    try { const key = await openForMe(g.wrapped); if (key) dialogs.set(g.groupId, (dialogs.get(g.groupId) ?? new Map()).set(g.keyVersion, key)); } catch { /* обёртка для прежней пары ключей */ }
  }
  // Новым участникам ключ выдаёт любой, у кого он есть.
  const byVersion = new Map<string, Missing[]>();
  for (const m of missing) byVersion.set(`${m.groupId}:${m.keyVersion}`, [...(byVersion.get(`${m.groupId}:${m.keyVersion}`) ?? []), m]);
  for (const list of byVersion.values()) {
    const key = dialogs.get(list[0].groupId)?.get(list[0].keyVersion);
    if (!key) continue;
    const out = []; for (const m of list) out.push({ userId: m.userId, wrapped: await sealTo(await fromB64(m.publicKey), key) });
    await rawApi(`chat/groups/${list[0].groupId}/keys`, sendJson('POST', { keyVersion: list[0].keyVersion, grants: out })).catch(() => {});
  }
}
if (typeof window !== 'undefined') window.addEventListener('tentacles:keys-changed', () => { if (keyStatus() === 'signed-out') { dialogs.clear(); versions.clear(); } readAt = 0; });

const keysOf = (id: string) => [...(dialogs.get(id) ?? [])].sort((a, b) => b[0] - a[0]).map(([, k]) => k);
function openGroup(g: ChatGroup): ChatGroup {
  versions.set(g.id, g.keyVersion);
  if (!isSealed(g.title)) return g;
  try { return { ...g, title: openString(keysOf(g.id), g.title, groupContext(g.id)) }; } catch { return { ...g, title: LOCKED_CHAT }; }
}
export async function chatBootstrap(): Promise<ChatBootstrap> {
  await cryptoReady();
  const data = await rawApi<ChatBootstrap>('chat/bootstrap');
  if (data.profile) await loadChatKeys(data.groups.some((g) => g.keyVersion && !dialogs.get(g.id)?.has(g.keyVersion))).catch(() => {});
  return { ...data, groups: data.groups.map(openGroup) };
}
async function openMessages(id: string, list: ChatMessage[]) {
  if (!versions.get(id)) return list;
  if (!keysOf(id).length) await loadChatKeys(Date.now() - readAt > 2_500).catch(() => {});
  return list.map((m) => openMessage(m, keysOf(id)));
}
export async function chatMessages(id: string) {
  await cryptoReady();
  return openMessages(id, (await rawApi<{ messages: ChatMessage[] }>(`chat/groups/${id}/messages`)).messages);
}
export const openOne = async (m: ChatMessage) => (await openMessages(m.groupId, [m]))[0];

async function activeKey(id: string) {
  const v = versions.get(id) ?? 0;
  if (!v) return null;
  // Ключ выдаёт участник, который сейчас в сети: обычно это занимает несколько секунд.
  for (let i = 0; i < 6 && !dialogs.get(id)?.has(v); i++) {
    if (i) await new Promise((r) => setTimeout(r, 2_000));
    await loadChatKeys(true);
    if (keyStatus() !== 'unlocked') break;
  }
  const key = dialogs.get(id)?.get(v);
  if (!key) throw new RequestFailure(428, keyStatus() === 'unlocked' ? 'Ключ чата ещё не выдан. Он придёт сам, когда в сети будет кто-то из участников.' : 'Чат зашифрован. Откройте ключи: кабинет → «Шифрование».', { locked: true });
  return { v, key };
}
export async function uploadChatFile(id: string, file: File): Promise<NodeAttachment> {
  const active = await activeKey(id), bytes = active ? sealFile(new Uint8Array(await file.arrayBuffer())) : null;
  const reply = await rawFetch(`chat/groups/${id}/files`, { method: 'POST', body: bytes ? bytes.bytes : file, headers: { 'X-File-Name': encodeURIComponent(bytes ? 'encrypted' : file.name) } });
  const body = await reply.json().catch(() => null) as (NodeAttachment & { error?: string }) | null;
  if (!reply.ok || !body) throw new RequestFailure(reply.status, body?.error ?? 'Не удалось загрузить файл.');
  return bytes ? { ...body, name: file.name, mime: file.type || 'application/octet-stream', kind: /^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(file.type) ? 'image' : 'file', size: file.size, fk: bytes.key } : body;
}
export async function sendChat(id: string, text: string, files: NodeAttachment[], people: { id: string; name: string }[], retried = false): Promise<ChatMessage> {
  const active = await activeKey(id), attachmentIds = files.map((f) => f.id);
  if (!active) return rawApi(`chat/groups/${id}/messages`, sendJson('POST', { text, attachmentIds }));
  const ctx = messageContext(id), first = people.map((p) => ({ id: p.id, name: p.name.split(/\s+/u)[0] }));
  const names = Object.fromEntries(files.map((f) => [f.id, sealString(active.key, JSON.stringify({ n: f.name, m: f.mime, d: f.kind, k: f.fk }), ctx)]));
  const body = { text: text ? sealString(active.key, text, ctx) : '', attachmentIds, names, mentions: [...new Set([...mentionedIds(text, people), ...mentionedIds(text, first)])].slice(0, 20), keyVersion: active.v };
  try { return await openOne(await rawApi<ChatMessage>(`chat/groups/${id}/messages`, sendJson('POST', body))); }
  catch (e) {
    if (!(e instanceof RequestFailure && e.details.code === 'key_rotated') || retried) throw e;
    await chatBootstrap();
    return sendChat(id, text, files, people, true);
  }
}
export interface Person { id: string; name: string; color: string; avatar: string | null; publicKey: string | null }
export const chatPeople = (id: string) => rawApi<{ people: Person[]; createdBy: string | null; isPublic: boolean }>(`chat/groups/${id}/members`);

export async function createGroup(body: { title: string; emoji: string; isPublic: boolean; memberIds: string[] }): Promise<ChatGroup> {
  await cryptoReady();
  if (keyStatus() !== 'unlocked') return rawApi('chat/groups', sendJson('POST', body));
  const id = newId(), key = await newContentKey();
  const made = await rawApi<ChatGroup>('chat/groups', sendJson('POST', { ...body, id, title: sealString(key, body.title, groupContext(id)), grants: [await wrapForMe(key)] }));
  dialogs.set(id, new Map([[1, key]]));
  // Остальные участники получают ключ сразу следом.
  await loadChatKeys(true).catch(() => {});
  return openGroup(made);
}
export async function addChatMember(id: string, memberIds: string[]) {
  await rawApi(`chat/groups/${id}/members`, sendJson('POST', { memberIds }));
  await loadChatKeys(true).catch(() => {});
}
/** Участника убрали: дальше переписка идёт под новым ключом, которого у него нет. */
export async function removeChatMember(id: string, title: string, userId: string) {
  const { rotate } = await rawApi<{ rotate: boolean }>(`chat/groups/${id}/members/${userId}`, { method: 'DELETE' });
  if (!rotate) return;
  const key = await newContentKey(), v = (versions.get(id) ?? 0) + 1, me = await wrapForMe(key), grants = [me];
  for (const p of (await chatPeople(id)).people) if (p.publicKey && p.id !== me.userId) grants.push({ userId: p.id, wrapped: await sealTo(await fromB64(p.publicKey), key) });
  await rawApi(`chat/groups/${id}/rekey`, sendJson('POST', { keyVersion: v, title: sealString(key, title, groupContext(id)), grants }));
  dialogs.get(id)?.set(v, key); versions.set(id, v);
}
