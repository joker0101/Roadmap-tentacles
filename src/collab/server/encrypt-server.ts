import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { db } from '@/db';
import { attachments, backups, chatFiles, chatGroupMembers, chatGroups, chatMessages, comments, dialogKeys, drafts, mapKeys, members, profiles, projects, supportTickets, userKeys, versions } from '@/db/schema';
import type { MindMapDoc, NodeAttachment } from '@/legacy/types/mindmap';
import { fromB64, newContentKey, sealTo, toB64 } from '../crypto/core';
import { commentContext, cryptoReady, isSealed, legacyFileKey, sealDoc, sealFile, sealString } from '../crypto/envelope';
import { groupContext, messageContext } from '../crypto/chat-seal';
import { isSupportSealed, sealSupport, wrapWith } from '../crypto/support-box';
import type { Profile } from '../protocol';
import { chatFilePath, ensureGeneralGroup } from './chat';
import { ENCRYPTED_MIME, storedPath } from './files';
import { ApiError } from './http';
import { runBackupJob } from './ops';
import { writeVersion } from './projects';
import { publish, publishChat } from './realtime';
import { serverSeal } from './secrets';
import { logSecurity } from './security';
import { encryptedAt, recoveryKey, requireAdmin, setSetting } from './settings';

/**
 * «Зашифровать сервер»: переводит в шифртекст всё, что лежит в базе открытым.
 * Ключи карт и чатов живут только в памяти этой функции. Участнику с парой ключей они уходят
 * на его публичный ключ; тому, кто ещё не входил, — под секретом сервера до первого входа.
 * Прерванную работу можно запустить снова: каждая карта и группа переводится целиком или никак.
 */

interface Progress { running: boolean; step: string; done: number; total: number; error: string | null; finishedAt: string | null; waitingOwners: number }
const store = globalThis as typeof globalThis & { __tentaclesEncrypt?: Progress };
const state = () => (store.__tentaclesEncrypt ??= { running: false, step: '', done: 0, total: 0, error: null, finishedAt: null, waitingOwners: 0 });
const SEALED = `{"v":1,"alg":%`;

async function counts() {
  const [row] = (await db.execute(sql`SELECT
    (SELECT count(*)::int FROM board_projects) AS maps, (SELECT count(*)::int FROM board_projects WHERE key_version > 0) AS "mapsSealed",
    (SELECT count(*)::int FROM board_chat_groups) AS chats, (SELECT count(*)::int FROM board_chat_groups WHERE key_version > 0) AS "chatsSealed",
    (SELECT count(*)::int FROM board_profiles WHERE password_hash IS NOT NULL) AS users,
    (SELECT count(*)::int FROM board_user_keys WHERE escrowed_private_key <> '') AS "usersRecoverable",
    (SELECT count(DISTINCT v.project_id)::int FROM board_versions v JOIN board_projects p ON p.id = v.project_id WHERE p.key_version > 0 AND v.document->>'title' NOT LIKE ${SEALED}) AS "openArchives",
    (SELECT count(*)::int FROM board_support_tickets WHERE text NOT LIKE 'sup1:%') AS support`)).rows as unknown as Record<string, number>[];
  return row;
}
export async function encryptionState(actorId: string) {
  await requireAdmin(actorId);
  const key = await recoveryKey();
  return { ...state(), counts: await counts(), encryptedAt: await encryptedAt(), key: key ? { version: key.version, saved: key.saved === true } : null };
}

export async function startEncryption(actor: Profile) {
  await requireAdmin(actor.id);
  const s = state();
  if (s.running) return encryptionState(actor.id);
  if (!(await recoveryKey())) throw new ApiError(409, 'Сначала создайте ключ владельца.');
  Object.assign(s, { running: true, step: 'Делаем копию базы', done: 0, total: 0, error: null, finishedAt: null });
  void run(actor, s).catch((e: unknown) => {
    console.error('Server encryption failed:', e);
    s.error = e instanceof ApiError ? e.message : 'Шифрование прервалось. Уже зашифрованное сохранено. Нажмите «Зашифровать» ещё раз.';
  }).finally(() => { s.running = false; });
  return encryptionState(actor.id);
}

async function run(actor: Profile, s: Progress) {
  await cryptoReady();
  const dump = await runBackupJob(actor.id, 'backup', undefined, 30 * 60_000);
  if (!dump.ok || 'pending' in dump) throw new ApiError(503, `Копия базы не создана, шифрование не начато. ${dump.message}`);
  await logSecurity({ type: 'server_encrypt_start', profileId: actor.id, actor: 'owner', detail: `шифрование сервера начато. ${dump.message}` });
  // Открытые карты и чаты с этой минуты создать нельзя: иначе новые появлялись бы во время работы.
  await setSetting('server_encrypted_at', new Date().toISOString());

  await ensureGeneralGroup();
  const maps = await db.select({ id: projects.id }).from(projects).where(eq(projects.keyVersion, 0));
  const groups = await db.select({ id: chatGroups.id }).from(chatGroups).where(eq(chatGroups.keyVersion, 0));
  s.total = maps.length + groups.length + 1;
  for (const { id } of maps) { s.step = `Карты: ${s.done + 1} из ${maps.length}`; await sealMap(id, actor); s.done++; }
  for (const [i, { id }] of groups.entries()) { s.step = `Чаты: ${i + 1} из ${groups.length}`; await sealGroup(id); s.done++; }
  s.step = 'Обращения в поддержку';
  await sealSupportTickets();
  await finishRenames();
  s.done++;
  s.waitingOwners = (await counts()).openArchives;
  s.step = 'Готово'; s.finishedAt = new Date().toISOString();
  await logSecurity({ type: 'server_encrypt_done', profileId: actor.id, actor: 'owner', detail: `зашифровано карт: ${maps.length}, чатов: ${groups.length}` });
  await publishChat({ kind: 'groups' });
}

async function wrapsFor(ids: string[], key: Uint8Array) {
  const keys = new Map((ids.length ? await db.select({ id: userKeys.userId, pub: userKeys.publicKey }).from(userKeys).where(inArray(userKeys.userId, ids)) : []).map((r) => [r.id, r.pub]));
  const raw = await toB64(key), out: { userId: string; wrappedKey: string }[] = [];
  for (const id of ids) { const pub = keys.get(id); out.push({ userId: id, wrappedKey: pub ? await sealTo(await fromB64(pub), key) : serverSeal('grant', raw) }); }
  return out;
}

/* Файл сначала пишется рядом как «<id>.tfe», после записи в базу занимает место открытого. */
const TEMP = '.tfe';
async function sealFileAside(path: string, key: string) {
  const plain = await readFile(path).catch(() => null);
  if (!plain) return null;
  const { bytes } = sealFile(new Uint8Array(plain), key);
  await writeFile(path + TEMP, bytes, { mode: 0o600 });
  return bytes.length;
}
/** После сбоя между записью в базу и переименованием: доводит начатое до конца. */
async function finishRenames() {
  const rows = [
    ...(await db.select({ id: attachments.id, owner: attachments.projectId }).from(attachments).where(eq(attachments.mime, ENCRYPTED_MIME))).map((r) => storedPath(r.owner, r.id)),
    ...(await db.select({ id: chatFiles.id, owner: chatFiles.groupId }).from(chatFiles).where(eq(chatFiles.mime, ENCRYPTED_MIME))).map((r) => chatFilePath(r.owner, r.id)),
  ];
  for (const dir of new Set(rows.map((p) => dirname(p)))) {
    const names = new Set(await readdir(dir).catch(() => []));
    for (const path of rows) if (dirname(path) === dir && names.has(`${path.slice(dir.length + 1)}${TEMP}`)) await rename(path + TEMP, path);
  }
}

const withFileKeys = (doc: MindMapDoc, key: Uint8Array): MindMapDoc => ({ ...doc, nodes: Object.fromEntries(Object.entries(doc.nodes).map(([id, n]) => [id, n.attachments ? { ...n, attachments: n.attachments.map((a) => (a.fk ? a : { ...a, fk: legacyFileKey(key, a.id) })) } : n])) });

async function sealMap(id: string, actor: Profile) {
  const key = await newContentKey();
  const seal = (doc: MindMapDoc) => sealDoc(withFileKeys({ ...doc, id }, key), key);
  const moved: string[] = [];
  const revision = await db.transaction(async (tx) => {
    const [project] = await tx.select().from(projects).where(eq(projects.id, id)).for('update');
    if (!project || project.keyVersion > 0) return 0;
    const people = (await tx.select({ id: members.profileId }).from(members).where(eq(members.projectId, id))).map((m) => m.id);
    const files = await tx.select().from(attachments).where(and(eq(attachments.projectId, id), ne(attachments.mime, ENCRYPTED_MIME)));
    for (const f of files) {
      const size = await sealFileAside(storedPath(id, f.id), legacyFileKey(key, f.id));
      if (size !== null) moved.push(storedPath(id, f.id));
      await tx.update(attachments).set({ mime: ENCRYPTED_MIME, name: 'encrypted', ...(size === null ? {} : { size }) }).where(eq(attachments.id, f.id));
    }
    for (const v of await tx.select({ revision: versions.revision, document: versions.document }).from(versions).where(eq(versions.projectId, id)))
      await tx.update(versions).set({ document: seal(v.document) }).where(and(eq(versions.projectId, id), eq(versions.revision, v.revision)));
    for (const b of await tx.select({ id: backups.id, document: backups.document }).from(backups).where(eq(backups.projectId, id))) {
      const document = seal(b.document);
      await tx.update(backups).set({ document, title: document.title }).where(eq(backups.id, b.id));
    }
    for (const d of await tx.select().from(drafts).where(eq(drafts.projectId, id)))
      await tx.update(drafts).set({ document: seal(d.document) }).where(and(eq(drafts.projectId, id), eq(drafts.profileId, d.profileId)));
    for (const c of await tx.select({ id: comments.id, nodeId: comments.nodeId, text: comments.text }).from(comments).where(eq(comments.projectId, id)))
      if (!isSealed(c.text)) await tx.update(comments).set({ text: sealString(key, c.text, commentContext(id, c.nodeId)) }).where(eq(comments.id, c.id));
    await tx.insert(mapKeys).values((await wrapsFor(people, key)).map((w) => ({ ...w, projectId: id, keyVersion: 1 })));
    const saved = await writeVersion(tx, project, seal(project.document), actor, 'Карта зашифрована', randomUUID());
    // Гостевая ссылка вела на открытый снимок: её нужно опубликовать заново, уже с ключом в адресе.
    await tx.update(projects).set({ keyVersion: 1, description: '', publishToken: null, publishedAt: null, publishedRevision: null, publishedDocument: null, publishKeyEnc: null }).where(eq(projects.id, id));
    return saved.revision;
  });
  for (const path of moved) await rename(path + TEMP, path);
  key.fill(0);
  if (revision) await publish(id, { revision, members: true });
}

async function sealGroup(id: string) {
  const key = await newContentKey(), moved: string[] = [];
  await db.transaction(async (tx) => {
    const [group] = await tx.select().from(chatGroups).where(eq(chatGroups.id, id)).for('update');
    if (!group || group.keyVersion > 0) return;
    const people = group.isPublic ? (await tx.select({ id: profiles.id }).from(profiles)).map((p) => p.id)
      : [...new Set([...(await tx.select({ id: chatGroupMembers.profileId }).from(chatGroupMembers).where(eq(chatGroupMembers.groupId, id))).map((m) => m.id), ...(group.createdBy ? [group.createdBy] : [])])];
    for (const f of await tx.select().from(chatFiles).where(and(eq(chatFiles.groupId, id), ne(chatFiles.mime, ENCRYPTED_MIME)))) {
      const size = await sealFileAside(chatFilePath(id, f.id), legacyFileKey(key, f.id));
      if (size !== null) moved.push(chatFilePath(id, f.id));
      await tx.update(chatFiles).set({ mime: ENCRYPTED_MIME, name: 'encrypted' }).where(eq(chatFiles.id, f.id));
    }
    const ctx = messageContext(id);
    for (const m of await tx.select({ id: chatMessages.id, text: chatMessages.text, files: chatMessages.attachments }).from(chatMessages).where(eq(chatMessages.groupId, id))) {
      const files = (m.files ?? []).map((a: NodeAttachment): NodeAttachment => ({ ...a, name: sealString(key, JSON.stringify({ n: a.name, m: a.mime, d: a.kind, k: legacyFileKey(key, a.id) }), ctx), mime: ENCRYPTED_MIME, kind: 'file' }));
      await tx.update(chatMessages).set({ text: m.text ? sealString(key, m.text, ctx) : '', attachments: files }).where(eq(chatMessages.id, m.id));
    }
    const wraps = await wrapsFor(people, key);
    if (wraps.length) await tx.insert(dialogKeys).values(wraps.map((w) => ({ ...w, groupId: id, keyVersion: 1 })));
    await tx.update(chatGroups).set({ keyVersion: 1, title: sealString(key, group.title, groupContext(id)) }).where(eq(chatGroups.id, id));
  });
  for (const path of moved) await rename(path + TEMP, path);
  key.fill(0);
}

async function sealSupportTickets() {
  const [admin] = await db.select({ id: profiles.id, pub: userKeys.publicKey }).from(profiles).leftJoin(userKeys, eq(userKeys.userId, profiles.id)).where(eq(profiles.isAdmin, true)).limit(1);
  const wrap = (pub: string | null | undefined) => (pub ? wrapWith(pub) : async (key: Uint8Array) => serverSeal('grant', await toB64(key)));
  const rows = await db.select({ t: supportTickets, pub: userKeys.publicKey }).from(supportTickets).leftJoin(userKeys, eq(userKeys.userId, supportTickets.profileId));
  for (const { t, pub } of rows) {
    if (isSupportSealed(t.text) && (!t.reply || isSupportSealed(t.reply))) continue;
    await db.update(supportTickets).set({
      subject: 'Зашифровано',
      text: isSupportSealed(t.text) ? t.text : await sealSupport(JSON.stringify({ s: t.subject, t: t.text }), wrap(pub), wrap(admin?.pub)),
      reply: t.reply && !isSupportSealed(t.reply) ? await sealSupport(t.reply, wrap(pub), wrap(admin?.pub)) : t.reply,
    }).where(eq(supportTickets.id, t.id));
  }
}
/** Обращение пришло открытым (у автора ещё нет ключей): закрываем его сразу, до записи. */
export async function sealSupportNow(authorId: string | null, text: string) {
  if (!(await encryptedAt()) || isSupportSealed(text)) return text;
  await cryptoReady();
  const [admin] = await db.select({ pub: userKeys.publicKey }).from(profiles).leftJoin(userKeys, eq(userKeys.userId, profiles.id)).where(eq(profiles.isAdmin, true)).limit(1);
  const [me] = authorId ? await db.select({ pub: userKeys.publicKey }).from(userKeys).where(eq(userKeys.userId, authorId)) : [];
  const wrap = (pub: string | null | undefined) => (pub ? wrapWith(pub) : async (key: Uint8Array) => serverSeal('grant', await toB64(key)));
  return sealSupport(text, wrap(me?.pub), wrap(admin?.pub));
}
