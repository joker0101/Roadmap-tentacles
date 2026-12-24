import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { and, asc, count, desc, eq, gt, inArray, max, or, sum } from 'drizzle-orm';
import { db } from '@/db';
import { chatFiles, chatGroupMembers, chatGroups, chatMessages, devices, dialogKeys, profiles, userKeys } from '@/db/schema';
import type { NodeAttachment } from '@/legacy/types/mindmap';
import { isSealed, isSealedFile, FILE_OVERHEAD } from '../crypto/envelope';
import { MAX_FILE_BYTES, type ChatBootstrap, type ChatGroup, type ChatMessage, type Profile } from '../protocol';
import { ApiError, publicProfile } from './http';
import { publishChat, realtimeEnabled } from './realtime';
import { decryptEmail } from './accounts';
import { enqueueMail } from './mail-queue';
import { chatMentionMail } from './mail-templates';
import { ENCRYPTED_MIME } from './files';
import { encryptedAt } from './settings';
import { pushMention } from './push';
import { publicUrl } from './system';

const GROUP_QUOTA = 250 * 1024 * 1024;
const uploadRoot = process.env.UPLOAD_DIR ? resolve(/* turbopackIgnore: true */ process.env.UPLOAD_DIR) : join(process.cwd(), 'data/attachments');
const chatFolder = (groupId: string) => join(/* turbopackIgnore: true */ uploadRoot, 'chat', groupId);
export const chatFilePath = (groupId: string, fileId: string) => join(/* turbopackIgnore: true */ chatFolder(groupId), fileId);

function detectMime(bytes: Buffer, fallbackName: string): string {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(bytes.toString('ascii', 8, 12))) return 'image/avif';
  if (/\.pdf$/i.test(fallbackName)) return 'application/pdf';
  if (/\.txt$|\.md$/i.test(fallbackName)) return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

const toAttachmentRef = (row: typeof chatFiles.$inferSelect): NodeAttachment => ({
  id: row.id,
  name: row.name,
  mime: row.mime,
  size: row.size,
  kind: row.mime.startsWith('image/') ? 'image' : 'file',
  dataUrl: `/api/board/chat/groups/${row.groupId}/files/${row.id}`,
  addedAt: row.createdAt.toISOString(),
});

const serializeMessage = (m: typeof chatMessages.$inferSelect): ChatMessage => ({
  id: m.id,
  groupId: m.groupId,
  authorId: m.authorId,
  authorName: m.authorName,
  authorColor: m.authorColor,
  text: m.text,
  attachments: m.attachments ?? [],
  reactions: m.reactions ?? {},
  createdAt: m.createdAt.toISOString(),
});

export async function ensureGeneralGroup() {
  const [existing] = await db.select().from(chatGroups).where(eq(chatGroups.isGeneral, true)).limit(1);
  if (existing) return existing;
  // Группа появляется при первом запросе. Шифрует её кнопка «Зашифровать сервер».
  const [created] = await db.insert(chatGroups).values({
    title: 'Общий чат',
    emoji: '🐙',
    isGeneral: true,
    isPublic: true,
  }).returning();
  return created;
}

export async function requireGroupAccess(groupId: string, actorId: string) {
  const [group] = await db.select().from(chatGroups).where(eq(chatGroups.id, groupId));
  if (!group) throw new ApiError(404, 'Группа чата не найдена.');
  if (group.isPublic || group.createdBy === actorId) return group;
  const [member] = await db.select().from(chatGroupMembers)
    .where(and(eq(chatGroupMembers.groupId, groupId), eq(chatGroupMembers.profileId, actorId)));
  if (!member) throw new ApiError(403, 'У вас нет доступа к этой группе.');
  return group;
}

async function accessibleGroups(actorId: string): Promise<ChatGroup[]> {
  await ensureGeneralGroup();
  const myMemberships = await db.select({ groupId: chatGroupMembers.groupId })
    .from(chatGroupMembers).where(eq(chatGroupMembers.profileId, actorId));
  const memberGroupIds = myMemberships.map((m) => m.groupId);

  const groups = await db.select().from(chatGroups).where(
    memberGroupIds.length > 0
      ? or(eq(chatGroups.isPublic, true), eq(chatGroups.createdBy, actorId), inArray(chatGroups.id, memberGroupIds))
      : or(eq(chatGroups.isPublic, true), eq(chatGroups.createdBy, actorId))
  ).orderBy(desc(chatGroups.isGeneral), asc(chatGroups.createdAt));

  if (!groups.length) return [];
  const ids = groups.map((g) => g.id);
  const [counts, latests, totalPeople] = await Promise.all([
    db.select({ groupId: chatGroupMembers.groupId, n: count() }).from(chatGroupMembers)
      .where(inArray(chatGroupMembers.groupId, ids)).groupBy(chatGroupMembers.groupId),
    db.select({ groupId: chatMessages.groupId, lastAt: max(chatMessages.createdAt) }).from(chatMessages)
      .where(inArray(chatMessages.groupId, ids)).groupBy(chatMessages.groupId),
    db.select({ n: count() }).from(profiles),
  ]);
  const countMap = new Map(counts.map((c) => [c.groupId, c.n]));
  const lastMap = new Map(latests.map((l) => [l.groupId, l.lastAt ? l.lastAt.toISOString() : null]));
  const allCount = totalPeople[0]?.n ?? 1;

  return groups.map((g) => ({
    id: g.id,
    title: g.title,
    emoji: g.emoji,
    isGeneral: g.isGeneral,
    isPublic: g.isPublic,
    createdBy: g.createdBy,
    memberCount: g.isPublic ? allCount : Math.max(1, countMap.get(g.id) ?? 1),
    lastMessageAt: lastMap.get(g.id) ?? null,
    keyVersion: g.keyVersion,
  }));
}

export async function getChatBootstrap(actor: Profile | null): Promise<ChatBootstrap> {
  if (!actor) {
    return {
      profile: null,
      emailNotify: false,
      setupRequired: Boolean(process.env.WORKSPACE_SETUP_CODE),
      realtime: realtimeEnabled(),
      groups: [],
      people: [],
    };
  }
  const [groups, allProfiles, prefs] = await Promise.all([
    accessibleGroups(actor.id),
    db.select({ id: profiles.id, name: profiles.name, color: profiles.color, avatar: profiles.avatar })
      .from(profiles).orderBy(desc(profiles.createdAt)).limit(80),
    db.select({ emailNotify: profiles.emailNotify }).from(profiles).where(eq(profiles.id, actor.id)).limit(1),
  ]);
  return {
    profile: publicProfile(actor),
    emailNotify: prefs[0]?.emailNotify ?? true,
    setupRequired: Boolean(process.env.WORKSPACE_SETUP_CODE),
    realtime: realtimeEnabled(),
    groups,
    people: allProfiles,
  };
}

export async function createChatGroup(
  actor: Profile,
  options: { id?: string; title: string; emoji: string; isPublic: boolean; memberIds: string[]; grants?: Grant[] }
): Promise<ChatGroup> {
  // Название шифруется вместе с id группы, поэтому id зашифрованной группы выбирает клиент.
  if (options.grants ? !options.id || !isSealed(options.title) || !options.grants.some((g) => g.userId === actor.id) : options.title.length > 80) throw new ApiError(400, 'Проверьте название группы.');
  if (!options.grants && await encryptedAt()) throw new ApiError(428, 'Сервер зашифрован: сначала откройте ключи шифрования в кабинете.', { locked: true });
  const existingCount = await db.select({ n: count() }).from(chatGroups);
  if ((existingCount[0]?.n ?? 0) >= 40) throw new ApiError(409, 'Достигнут лимит: 40 групп чата.');

  const group = await db.transaction(async (tx) => {
    const [created] = await tx.insert(chatGroups).values({
      ...(options.grants ? { id: options.id!, keyVersion: 1 } : {}),
      title: options.title.trim(),
      emoji: options.emoji.trim() || '💬',
      isGeneral: false,
      isPublic: options.isPublic,
      createdBy: actor.id,
    }).returning();

    const uniqueIds = [...new Set([actor.id, ...options.memberIds])];
    const validProfiles = await tx.select({ id: profiles.id }).from(profiles).where(inArray(profiles.id, uniqueIds));
    if (validProfiles.length) {
      await tx.insert(chatGroupMembers).values(validProfiles.map((p) => ({ groupId: created.id, profileId: p.id }))).onConflictDoNothing();
    }
    if (options.grants) await insertGrants(tx, created, 1, options.grants);
    return created;
  });

  await publishChat({ kind: 'groups', groupId: group.id });
  const list = await accessibleGroups(actor.id);
  return list.find((g) => g.id === group.id) ?? {
    id: group.id, title: group.title, emoji: group.emoji, isGeneral: false,
    isPublic: group.isPublic, createdBy: group.createdBy, memberCount: 1, lastMessageAt: null, keyVersion: group.keyVersion,
  };
}

/* ---------- ключи диалогов ---------- */

export interface Grant { userId: string; wrapped: string }
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type GroupRow = typeof chatGroups.$inferSelect;
/** Кому доступна группа: публичная — всем, закрытая — участникам и создателю. null — всем. */
async function audience(tx: Tx | typeof db, group: Pick<GroupRow, 'id' | 'isPublic' | 'createdBy'>): Promise<Set<string> | null> {
  if (group.isPublic) return null;
  const rows = await tx.select({ id: chatGroupMembers.profileId }).from(chatGroupMembers).where(eq(chatGroupMembers.groupId, group.id));
  return new Set([...rows.map((r) => r.id), ...(group.createdBy ? [group.createdBy] : [])]);
}
async function insertGrants(tx: Tx, group: GroupRow, version: number, grants: Grant[]) {
  const allowed = await audience(tx, group);
  if (allowed && grants.some((g) => !allowed.has(g.userId))) throw new ApiError(400, 'Ключ можно выдать только участнику группы.');
  const real = new Set((await tx.select({ id: profiles.id }).from(profiles).where(inArray(profiles.id, grants.map((g) => g.userId)))).map((r) => r.id));
  const rows = grants.filter((g) => real.has(g.userId)).map((g) => ({ groupId: group.id, userId: g.userId, keyVersion: version, wrappedKey: g.wrapped }));
  // Уже выданный ключ не перезаписывается: чужая испорченная обёртка его не заменит.
  if (rows.length) await tx.insert(dialogKeys).values(rows).onConflictDoNothing();
}
/** Мои ключи диалогов и те, кому ключ ещё не выдан (их допишет клиент любого участника с ключом). */
export async function chatKeys(actorId: string) {
  const mine = await db.select({ groupId: dialogKeys.groupId, keyVersion: dialogKeys.keyVersion, wrapped: dialogKeys.wrappedKey }).from(dialogKeys).where(eq(dialogKeys.userId, actorId));
  const ids = [...new Set(mine.map((m) => m.groupId))];
  if (!ids.length) return { grants: [], missing: [] };
  const [groups, everyone, given] = await Promise.all([
    db.select().from(chatGroups).where(inArray(chatGroups.id, ids)),
    db.select({ userId: userKeys.userId, publicKey: userKeys.publicKey }).from(userKeys),
    db.select({ groupId: dialogKeys.groupId, userId: dialogKeys.userId, keyVersion: dialogKeys.keyVersion }).from(dialogKeys).where(inArray(dialogKeys.groupId, ids)),
  ]);
  const have = new Set(given.map((g) => `${g.groupId}:${g.userId}:${g.keyVersion}`));
  const missing: { groupId: string; keyVersion: number; userId: string; publicKey: string }[] = [];
  const open = new Set<string>();
  for (const group of groups) {
    const allowed = await audience(db, group);
    if (allowed && !allowed.has(actorId)) continue;
    open.add(group.id);
    const versions = mine.filter((m) => m.groupId === group.id).map((m) => m.keyVersion);
    // Новому участнику выдаём и прежние ключи: он видит всю историю группы.
    for (const person of everyone) if (!allowed || allowed.has(person.userId)) for (const v of versions) if (!have.has(`${group.id}:${person.userId}:${v}`)) missing.push({ groupId: group.id, keyVersion: v, ...person });
  }
  return { grants: mine.filter((m) => open.has(m.groupId)), missing: missing.slice(0, 200) };
}
export async function addChatGrants(actor: Profile, groupId: string, keyVersion: number, grants: Grant[]) {
  await requireGroupAccess(groupId, actor.id);
  await db.transaction(async (tx) => {
    const [group] = await tx.select().from(chatGroups).where(eq(chatGroups.id, groupId)).for('update');
    const [own] = await tx.select({ v: dialogKeys.keyVersion }).from(dialogKeys).where(and(eq(dialogKeys.groupId, groupId), eq(dialogKeys.userId, actor.id), eq(dialogKeys.keyVersion, keyVersion)));
    if (!group || !own) throw new ApiError(403, 'Выдать ключ может только тот, у кого он есть.');
    await insertGrants(tx, group, keyVersion, grants);
  });
  await publishChat({ kind: 'groups', groupId });
  return { ok: true };
}
/** Новый ключ диалога, например после удаления участника. Прежние сообщения остаются под старым ключом. */
export async function rotateChatKey(actor: Profile, groupId: string, body: { keyVersion: number; title: string; grants: Grant[] }) {
  if (!isSealed(body.title)) throw new ApiError(400, 'Название группы должно быть зашифровано.');
  await db.transaction(async (tx) => {
    const [group] = await tx.select().from(chatGroups).where(eq(chatGroups.id, groupId)).for('update');
    if (!group) throw new ApiError(404, 'Группа чата не найдена.');
    if (group.createdBy !== actor.id) throw new ApiError(403, 'Ключ группы меняет только её создатель.');
    if (!group.keyVersion || body.keyVersion !== group.keyVersion + 1) throw new ApiError(409, 'Ключ чата уже сменился.', { code: 'key_rotated' });
    if (!body.grants.some((g) => g.userId === actor.id)) throw new ApiError(400, 'Неверный список получателей ключа.');
    await insertGrants(tx, group, body.keyVersion, body.grants);
    await tx.update(chatGroups).set({ keyVersion: body.keyVersion, title: body.title }).where(eq(chatGroups.id, groupId));
  });
  await publishChat({ kind: 'groups', groupId });
  return { ok: true };
}
export async function groupPeople(actor: Profile, groupId: string) {
  const group = await requireGroupAccess(groupId, actor.id);
  const allowed = await audience(db, group);
  const rows = await db.select({ id: profiles.id, name: profiles.name, color: profiles.color, avatar: profiles.avatar, publicKey: userKeys.publicKey }).from(profiles).leftJoin(userKeys, eq(userKeys.userId, profiles.id));
  return { people: rows.filter((r) => !allowed || allowed.has(r.id)), createdBy: group.createdBy, isPublic: group.isPublic };
}
export async function removeGroupMember(actor: Profile, groupId: string, profileId: string) {
  const [group] = await db.select().from(chatGroups).where(eq(chatGroups.id, groupId));
  if (!group || group.isPublic) throw new ApiError(400, 'Из общей группы нельзя убрать участника.');
  if (group.createdBy !== actor.id && profileId !== actor.id) throw new ApiError(403, 'Убрать участника может только создатель группы.');
  if (profileId === group.createdBy) throw new ApiError(400, 'Создателя группы убрать нельзя.');
  await db.transaction(async (tx) => {
    await tx.delete(chatGroupMembers).where(and(eq(chatGroupMembers.groupId, groupId), eq(chatGroupMembers.profileId, profileId)));
    await tx.delete(dialogKeys).where(and(eq(dialogKeys.groupId, groupId), eq(dialogKeys.userId, profileId)));
  });
  await publishChat({ kind: 'groups', groupId });
  return { ok: true, rotate: group.keyVersion > 0 };
}

export async function deleteChatGroup(actor: Profile, groupId: string) {
  const [group] = await db.select().from(chatGroups).where(eq(chatGroups.id, groupId));
  if (!group) throw new ApiError(404, 'Группа не найдена.');
  if (group.isGeneral) throw new ApiError(400, 'Общий чат удалить нельзя.');
  if (group.createdBy && group.createdBy !== actor.id) throw new ApiError(403, 'Удалить группу может только её создатель.');
  await db.delete(chatGroups).where(eq(chatGroups.id, groupId));
  await rm(/* turbopackIgnore: true */ chatFolder(groupId), { recursive: true, force: true }).catch(() => {});
  await publishChat({ kind: 'groups', groupId });
}

export async function addMembersToGroup(actor: Profile, groupId: string, memberIds: string[]) {
  const group = await requireGroupAccess(groupId, actor.id);
  if (!memberIds.length) return;
  const valid = await db.select({ id: profiles.id }).from(profiles).where(inArray(profiles.id, [...new Set(memberIds)]));
  if (valid.length) {
    await db.insert(chatGroupMembers).values(valid.map((p) => ({ groupId: group.id, profileId: p.id }))).onConflictDoNothing();
    await publishChat({ kind: 'groups', groupId: group.id });
  }
}

export async function listChatMessages(actor: Profile, groupId: string, afterIso?: string | null): Promise<ChatMessage[]> {
  await requireGroupAccess(groupId, actor.id);
  if (afterIso) {
    const afterDate = new Date(afterIso);
    if (!Number.isNaN(afterDate.getTime())) {
      const fresh = await db.select().from(chatMessages)
        .where(and(eq(chatMessages.groupId, groupId), gt(chatMessages.createdAt, afterDate)))
        .orderBy(asc(chatMessages.createdAt)).limit(120);
      return fresh.map(serializeMessage);
    }
  }
  const latest = await db.select().from(chatMessages)
    .where(eq(chatMessages.groupId, groupId))
    .orderBy(desc(chatMessages.createdAt)).limit(100);
  return latest.reverse().map(serializeMessage);
}

// E-mail a mentioned person when they are not online. Rate-limited per profile so a
// busy group cannot flood anybody's inbox.
const mentionCooldown = new Map<string, number>();
const MENTION_COOLDOWN_MS = 10 * 60 * 1000;
const MENTION_ONLINE_MS = 5 * 60 * 1000;
const MENTION_MAX = 12;
const MENTION_RE = /@([\p{L}\p{N}_.-]{2,40})/gu;

async function notifyMentions(
  group: { id: string; title: string; isPublic: boolean; keyVersion: number },
  text: string,
  actor: Profile,
  mentions: string[]
) {
  // Текст зашифрованного чата сервер не видит: кого упомянули, сообщает клиент.
  const sealed = group.keyVersion > 0;
  if (sealed ? !mentions.length : !text.includes('@')) return;
  const tokens = [...new Set(Array.from(text.matchAll(MENTION_RE), (m) => m[1].toLocaleLowerCase('ru')))];
  if (!sealed && !tokens.length) return;

  const select = { id: profiles.id, name: profiles.name, login: profiles.login, emailEnc: profiles.emailEnc, emailNotify: profiles.emailNotify };
  const people = group.isPublic
    ? await db.select(select).from(profiles).limit(500)
    : await db.select(select).from(chatGroupMembers).innerJoin(profiles, eq(chatGroupMembers.profileId, profiles.id))
        .where(eq(chatGroupMembers.groupId, group.id)).limit(500);
  if (!people.length) return;

  const named = (person: { id: string; name: string; login: string | null }) => {
    const name = (person.name || '').toLocaleLowerCase('ru'), login = (person.login || '').toLocaleLowerCase('ru');
    return sealed ? mentions.includes(person.id) : tokens.some((t) =>
      login === t || name.startsWith(t) || name.split(/\s+/).some((part) => t.length >= 3 && part.startsWith(t))
    );
  };
  void pushMention(people.filter((p) => p.id !== actor.id && named(p)).map((p) => p.id)).catch((e: unknown) => console.error('Push failed:', e instanceof Error ? e.message : e));

  const onlineCutoff = new Date(Date.now() - MENTION_ONLINE_MS);
  const online = new Set(
    (await db.select({ id: devices.profileId }).from(devices).where(gt(devices.lastSeenAt, onlineCutoff))).map((r) => r.id)
  );

  const base = await publicUrl().catch(() => null);
  const preview = text.replace(/\s+/g, ' ').trim().slice(0, 300);
  let sent = 0;
  for (const person of people) {
    if (sent >= MENTION_MAX) break;
    if (person.id === actor.id || !person.emailNotify || online.has(person.id)) continue;
    const last = mentionCooldown.get(person.id) ?? 0;
    if (Date.now() - last < MENTION_COOLDOWN_MS) continue;
    if (!named(person)) continue;
    const email = decryptEmail(person.emailEnc);
    if (!email) continue;
    mentionCooldown.set(person.id, Date.now());
    sent += 1;
    // Письмо уходит через очередь: сломанный SMTP не влияет на чат.
    void chatMentionMail({
      name: person.name, author: actor.name, groupTitle: sealed ? null : group.title, preview: sealed ? 'Текст зашифрован, поэтому в письме его нет. Откройте чат, чтобы прочитать.' : preview, url: base,
    }).then((mail) => enqueueMail('chatMention', email, mail.subject, mail.html, mail.text, { profileId: person.id }))
      .catch((error: unknown) => console.error('Chat mention enqueue failed:', error));
  }
}

export async function sendChatMessage(
  actor: Profile,
  groupId: string,
  payload: { text: string; attachmentIds: string[]; names?: Record<string, string>; mentions?: string[]; keyVersion?: number }
): Promise<ChatMessage> {
  const group = await requireGroupAccess(groupId, actor.id);
  const sealed = group.keyVersion > 0;
  if (sealed && payload.keyVersion !== group.keyVersion) throw new ApiError(409, 'Ключ чата сменился. Получаем новый.', { code: 'key_rotated', keyVersion: group.keyVersion });
  if (sealed ? payload.text !== '' && !isSealed(payload.text) : payload.text.length > 8000) throw new ApiError(400, 'Сообщение должно быть зашифровано и не длиннее 8000 символов.');
  const text = payload.text.trim();
  const ids = [...new Set(payload.attachmentIds)];
  if (!text && !ids.length) throw new ApiError(400, 'Введите сообщение или прикрепите файл.');

  let attachments: NodeAttachment[] = [];
  if (ids.length) {
    const rows = await db.select().from(chatFiles).where(and(eq(chatFiles.groupId, groupId), inArray(chatFiles.id, ids)));
    if (rows.length !== ids.length) throw new ApiError(400, 'Некоторые вложения не найдены.');
    const byId = new Map(rows.map((r) => [r.id, toAttachmentRef(r)]));
    attachments = ids.map((id) => {
      const ref = byId.get(id)!, name = payload.names?.[id];
      if (!sealed) return ref;
      if (!isSealed(name) || ref.mime !== ENCRYPTED_MIME) throw new ApiError(400, 'Вложение должно быть зашифровано.');
      return { ...ref, name };
    });
  }

  const inserted = await db.transaction(async (tx) => {
    // Шифрование сервера и смена ключа держат эту строку: открытое сообщение не проскочит следом.
    const [now] = await tx.select({ v: chatGroups.keyVersion }).from(chatGroups).where(eq(chatGroups.id, groupId)).for('share');
    if (now?.v !== group.keyVersion) throw new ApiError(409, 'Ключ чата сменился. Получаем новый.', { code: 'key_rotated', keyVersion: now?.v ?? 0 });
    return (await tx.insert(chatMessages).values({
    groupId,
    authorId: actor.id,
    authorName: actor.name,
    authorColor: actor.color,
    text,
    attachments,
    reactions: {},
  }).returning())[0];
  });

  const message = serializeMessage(inserted);
  const preview = (text || (attachments[0] ? `📎 ${attachments[0].name}` : '')).slice(0, 120);
  await publishChat({
    kind: 'message',
    groupId,
    messageId: message.id,
    authorId: actor.id,
    authorName: actor.name,
    // Зашифрованный текст клиент получает отдельным запросом и расшифровывает сам.
    ...(sealed ? { sealed: true } : { groupTitle: group.title, preview }),
  });
  void notifyMentions(group, text, actor, payload.mentions ?? []).catch((error: unknown) => console.error('Chat mention notify failed:', error));
  return message;
}

export async function toggleChatReaction(
  actor: Profile,
  groupId: string,
  messageId: string,
  emoji: string
): Promise<ChatMessage> {
  await requireGroupAccess(groupId, actor.id);
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(chatMessages)
      .where(and(eq(chatMessages.id, messageId), eq(chatMessages.groupId, groupId))).for('update');
    if (!row) throw new ApiError(404, 'Сообщение не найдено.');
    const reactions: Record<string, string[]> = { ...(row.reactions ?? {}) };
    const current = new Set(reactions[emoji] ?? []);
    if (current.has(actor.id)) {
      current.delete(actor.id);
    } else {
      if (!reactions[emoji] && Object.keys(reactions).length >= 12) {
        throw new ApiError(400, 'Слишком много разных реакций на одном сообщении.');
      }
      current.add(actor.id);
    }
    if (current.size === 0) delete reactions[emoji];
    else reactions[emoji] = [...current];
    const [saved] = await tx.update(chatMessages).set({ reactions }).where(eq(chatMessages.id, messageId)).returning();
    return saved;
  });
  await publishChat({ kind: 'reaction', groupId, messageId });
  return serializeMessage(updated);
}

export async function uploadChatFile(actor: Profile, groupId: string, name: string, bytes: Buffer): Promise<NodeAttachment> {
  const group = await requireGroupAccess(groupId, actor.id);
  const sealed = group.keyVersion > 0;
  if (sealed && !isSealedFile(bytes)) throw new ApiError(400, 'Чат зашифрован: файл должен быть зашифрован на устройстве.');
  if (!bytes.length || bytes.length > MAX_FILE_BYTES + (sealed ? FILE_OVERHEAD : 0)) {
    throw new ApiError(413, 'Допустимый размер файла — до 10 МБ.');
  }
  const safeName = Array.from(name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim()).slice(0, 120).join('') || 'Вложение';
  const row: typeof chatFiles.$inferSelect = {
    id: randomUUID(),
    groupId,
    name: sealed ? 'encrypted' : safeName,
    mime: sealed ? ENCRYPTED_MIME : detectMime(bytes, safeName),
    size: bytes.length,
    createdAt: new Date(),
  };

  let wrote = false;
  try {
    await db.transaction(async (tx) => {
      const [usage] = await tx.select({ bytes: sum(chatFiles.size) }).from(chatFiles).where(eq(chatFiles.groupId, groupId));
      if (Number(usage.bytes ?? 0) + row.size > GROUP_QUOTA) {
        throw new ApiError(413, 'Достигнут лимит файлов в группе (250 МБ).');
      }
      await mkdir(/* turbopackIgnore: true */ chatFolder(groupId), { recursive: true, mode: 0o700 });
      await writeFile(/* turbopackIgnore: true */ chatFilePath(groupId, row.id), bytes, { flag: 'wx', mode: 0o600 });
      wrote = true;
      await tx.insert(chatFiles).values(row);
    });
  } catch (error) {
    if (wrote) await rm(/* turbopackIgnore: true */ chatFilePath(groupId, row.id), { force: true }).catch(() => {});
    throw error;
  }
  return toAttachmentRef(row);
}

export async function serveChatFile(actor: Profile, groupId: string, fileId: string, download: boolean) {
  await requireGroupAccess(groupId, actor.id);
  const [row] = await db.select().from(chatFiles).where(and(eq(chatFiles.id, fileId), eq(chatFiles.groupId, groupId)));
  if (!row) throw new ApiError(404, 'Файл не найден.');
  const bytes = await readFile(/* turbopackIgnore: true */ chatFilePath(groupId, fileId)).catch(() => null);
  if (!bytes) throw new ApiError(404, 'Файл отсутствует на диске сервера.');
  const encoded = encodeURIComponent(row.name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': row.mime,
      'Content-Length': String(bytes.length),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `${download || !row.mime.startsWith('image/') ? 'attachment' : 'inline'}; filename*=UTF-8''${encoded}`,
    },
  });
}
