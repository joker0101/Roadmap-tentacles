import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { rename, rm, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { db } from '@/db';
import { attachments, backups, dialogKeys, drafts, invites, mapKeys, members, profiles, projects, supportTickets, userKeys, versions } from '@/db/schema';
import type { PreviousKeys } from '@/db/schema';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import { findPlaintext, isSealedFile } from '../crypto/envelope';
import { docSchema } from '../document';
import type { Profile } from '../protocol';
import { ENCRYPTED_MIME, storedPath } from './files';
import { ApiError } from './http';
import { conflict, lockProject, summary, writeVersion } from './projects';
import { publish, publishChat } from './realtime';
import { fromB64, sealTo } from '../crypto/core';
import { isSupportSealed, readBox, writeBox } from '../crypto/support-box';
import { logSecurity } from './security';
import { isServerSealed, serverOpen, serverSeal } from './secrets';
import { encryptedAt, mailRecoveryOn, recoveryKey, requireAdmin, saveRecoveryKey } from './settings';

export { recoveryKey } from './settings';

/* ---------- ключи пользователя: сервер хранит только обёртки ---------- */

const b64 = (bytes: number) => z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).refine((v) => Buffer.from(v, 'base64').length === bytes, 'Некорректный ключ.');
export const wrappedMapKey = b64(32 + 48); // sealed box: +48 байт
/** Ключ новой карты: запечатан на ключ владельца карты или, пока ключей у него нет, открытый (его запечатает сервер). */
export const newMapGrant = wrappedMapKey.or(z.string().regex(/^raw:[A-Za-z0-9+/]{43}=$/));
export const wrapSchema = z.object({
  encryptedPrivateKey: z.object({ v: z.literal(1), alg: z.literal('XChaCha20-Poly1305'), nonce: b64(24), ciphertext: b64(48) }),
  salt: b64(16),
  kdfParams: z.object({ alg: z.literal('argon2id'), memoryKiB: z.number().int().min(65536).max(1048576), iterations: z.number().int().min(3).max(20), parallelism: z.number().int().min(1).max(4), hashLength: z.literal(32) }),
});
export type Wrap = z.infer<typeof wrapSchema>;
export const createKeysSchema = z.object({ publicKey: b64(32), wrap: wrapSchema, escrow: wrappedMapKey.or(z.literal('')), escrowVersion: z.number().int().min(0), consentTextVersion: z.number().int().optional(), replace: z.boolean().default(false) });
export const updateKeysSchema = z.object({ publicKey: b64(32), wrap: wrapSchema.optional(), escrow: wrappedMapKey.optional(), escrowVersion: z.number().int().min(1).optional(), mailCopy: b64(32).optional() });

export async function setRecoveryKey(actorId: string, publicKey: string) {
  await requireAdmin(actorId);
  const value = { publicKey, version: ((await recoveryKey())?.version ?? 0) + 1, saved: false };
  await saveRecoveryKey(value);
  await logSecurity({ type: 'recovery_key_created', profileId: actorId, actor: 'owner', detail: `ключ владельца, версия ${value.version}` });
  return { publicKey, version: value.version };
}
/** Владелец закрыл окно с ключом: слова скопированы, галочка стоит. Сами слова сюда не приходят. */
export async function confirmRecoverySaved(actorId: string) {
  await requireAdmin(actorId);
  const key = await recoveryKey();
  if (!key) throw new ApiError(409, 'Ключ владельца ещё не создан.');
  await saveRecoveryKey({ ...key, saved: true });
  await logSecurity({ type: 'recovery_key_saved', profileId: actorId, actor: 'owner', detail: 'владелец подтвердил, что сохранил ключ в двух экземплярах в разных местах' });
  return { ok: true };
}

export async function myKeys(actorId: string): Promise<Awaited<ReturnType<typeof readMyKeys>>> {
  const mine = await readMyKeys(actorId);
  // Ключи создали в ту минуту, когда шло шифрование сервера: забираем обёртки, оставшиеся у сервера.
  if (!mine.keys || !mine.grants.some((g) => isServerSealed(g.wrapped))) return mine;
  await db.transaction((tx) => adoptServerGrants(tx, actorId, mine.keys!.publicKey));
  return readMyKeys(actorId);
}
async function readMyKeys(actorId: string) {
  const [[row], grants, recovery, mailRecovery, sealedAt] = await Promise.all([
    db.select().from(userKeys).where(eq(userKeys.userId, actorId)),
    db.select({ projectId: mapKeys.projectId, keyVersion: mapKeys.keyVersion, wrapped: mapKeys.wrappedKey }).from(mapKeys).where(eq(mapKeys.userId, actorId)),
    recoveryKey(), mailRecoveryOn(), encryptedAt(),
  ]);
  return {
    keys: row ? {
      publicKey: row.publicKey, wrap: { encryptedPrivateKey: row.encryptedPrivateKey, salt: row.salt, kdfParams: row.kdfParams },
      hasEscrow: Boolean(row.escrowedPrivateKey), escrowVersion: row.escrowVersion, hasWord: Boolean(row.wordWrap), hasMailCopy: Boolean(row.mailCopy),
    } : null,
    // Ключей ещё нет: свои карты человек должен видеть на всех устройствах, поэтому отдаём ему то, что держит сервер.
    grants: row ? grants : grants.map((g) => (isServerSealed(g.wrapped) ? { ...g, wrapped: `raw:${serverOpen('grant', g.wrapped)}` } : g)),
    recovery: recovery && { publicKey: recovery.publicKey, version: recovery.version }, mailRecovery, serverEncrypted: Boolean(sealedAt),
  };
}

export async function createKeys(actor: Profile, body: z.infer<typeof createKeysSchema>) {
  const values = {
    userId: actor.id, publicKey: body.publicKey, encryptedPrivateKey: body.wrap.encryptedPrivateKey, salt: body.wrap.salt, kdfParams: body.wrap.kdfParams,
    escrowedPrivateKey: body.escrow, escrowVersion: body.escrowVersion, consentTextVersion: body.consentTextVersion ?? null, seedConfirmed: false,
  };
  await db.transaction(async (tx) => {
    let previous: PreviousKeys[] | null = null;
    if (body.replace) {
      // Осознанный сброс: старые обёртки ключей карт новым ключом не открыть.
      // Прежняя копия ключа вместе с обёртками остаётся для просмотра владельцем: иначе он увидел бы только общие карты.
      const [old] = await tx.select().from(userKeys).where(eq(userKeys.userId, actor.id));
      if (old?.escrowedPrivateKey) {
        const maps = await tx.select({ projectId: mapKeys.projectId, keyVersion: mapKeys.keyVersion, wrapped: mapKeys.wrappedKey }).from(mapKeys).where(eq(mapKeys.userId, actor.id));
        const dialogs = await tx.select({ groupId: dialogKeys.groupId, keyVersion: dialogKeys.keyVersion, wrapped: dialogKeys.wrappedKey }).from(dialogKeys).where(eq(dialogKeys.userId, actor.id));
        previous = [...(old.previousKeys ?? []), { publicKey: old.publicKey, escrow: old.escrowedPrivateKey, escrowVersion: old.escrowVersion, maps, dialogs }].slice(-5);
      }
      await tx.delete(mapKeys).where(eq(mapKeys.userId, actor.id));
      await tx.delete(dialogKeys).where(eq(dialogKeys.userId, actor.id));
      await tx.delete(userKeys).where(eq(userKeys.userId, actor.id));
    }
    const made = await tx.insert(userKeys).values({ ...values, previousKeys: previous }).onConflictDoNothing().returning({ userId: userKeys.userId });
    if (!made.length) throw new ApiError(409, 'Ключи этого аккаунта уже созданы на другом устройстве.', { code: 'keys_exist' });
    await adoptServerGrants(tx, actor.id, body.publicKey);
  });
  // Участники в сети сразу выдадут новичку ключи общих чатов.
  await publishChat({ kind: 'groups' });
  await logSecurity({ type: 'encryption_keys', profileId: actor.id, detail: body.replace ? 'ключи шифрования созданы заново' : 'созданы ключи шифрования' });
  return myKeys(actor.id);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Первый вход после шифрования сервера: ключи, которые держал сервер, переходят на публичный ключ пользователя. */
async function adoptServerGrants(tx: Tx, userId: string, publicKey: string) {
  const pub = await fromB64(publicKey);
  const move = async (stored: string) => { const raw = serverOpen('grant', stored); return raw ? sealTo(pub, await fromB64(raw)) : null; };
  for (const g of await tx.select().from(mapKeys).where(eq(mapKeys.userId, userId))) {
    const next = isServerSealed(g.wrappedKey) && await move(g.wrappedKey);
    if (next) await tx.update(mapKeys).set({ wrappedKey: next }).where(and(eq(mapKeys.projectId, g.projectId), eq(mapKeys.userId, userId), eq(mapKeys.keyVersion, g.keyVersion)));
  }
  for (const g of await tx.select().from(dialogKeys).where(eq(dialogKeys.userId, userId))) {
    const next = isServerSealed(g.wrappedKey) && await move(g.wrappedKey);
    if (next) await tx.update(dialogKeys).set({ wrappedKey: next }).where(and(eq(dialogKeys.groupId, g.groupId), eq(dialogKeys.userId, userId), eq(dialogKeys.keyVersion, g.keyVersion)));
  }
  const [me] = await tx.select({ isAdmin: profiles.isAdmin }).from(profiles).where(eq(profiles.id, userId));
  for (const t of await tx.select().from(supportTickets).where(me?.isAdmin ? undefined : eq(supportTickets.profileId, userId))) {
    const fix = async (text: string | null) => {
      if (!text || !isSupportSealed(text)) return text;
      const box = readBox(text);
      if (t.profileId === userId && isServerSealed(box.a)) box.a = (await move(box.a)) ?? box.a;
      if (me?.isAdmin && isServerSealed(box.o)) box.o = (await move(box.o)) ?? box.o;
      return writeBox(box);
    };
    const text = await fix(t.text), reply = await fix(t.reply);
    if (text !== t.text || reply !== t.reply) await tx.update(supportTickets).set({ text: text!, reply }).where(eq(supportTickets.id, t.id));
  }
}

export async function updateKeys(actorId: string, body: z.infer<typeof updateKeysSchema>) {
  const patch: Partial<typeof userKeys.$inferInsert> = {};
  if (body.wrap) Object.assign(patch, { encryptedPrivateKey: body.wrap.encryptedPrivateKey, salt: body.wrap.salt, kdfParams: body.wrap.kdfParams });
  if (body.escrow && body.escrowVersion) Object.assign(patch, { escrowedPrivateKey: body.escrow, escrowVersion: body.escrowVersion });
  // Копия для «Восстановления одним письмом»: принимаем, только пока владелец держит эту настройку включённой.
  if (body.mailCopy && await mailRecoveryOn()) patch.mailCopy = serverSeal('mail-copy', body.mailCopy);
  if (!Object.keys(patch).length) throw new ApiError(400, 'Нечего сохранять.');
  const saved = await db.update(userKeys).set(patch).where(and(eq(userKeys.userId, actorId), eq(userKeys.publicKey, body.publicKey))).returning({ id: userKeys.userId });
  if (!saved.length) throw new ApiError(409, 'Ключи аккаунта изменились. Обновите страницу.');
  return { ok: true };
}

/* ---------- ключи карт ---------- */

export async function projectKeys(projectId: string, actorId: string) {
  const [project] = await db.select({ keyVersion: projects.keyVersion }).from(projects).where(eq(projects.id, projectId));
  const [mine, people] = await Promise.all([
    db.select({ keyVersion: mapKeys.keyVersion, wrapped: mapKeys.wrappedKey }).from(mapKeys).where(and(eq(mapKeys.projectId, projectId), eq(mapKeys.userId, actorId))),
    db.select({ userId: members.profileId, name: profiles.name, publicKey: userKeys.publicKey, granted: mapKeys.keyVersion }).from(members)
      .innerJoin(profiles, eq(profiles.id, members.profileId)).leftJoin(userKeys, eq(userKeys.userId, members.profileId))
      .leftJoin(mapKeys, and(eq(mapKeys.userId, members.profileId), eq(mapKeys.projectId, projectId), eq(mapKeys.keyVersion, project?.keyVersion ?? 0)))
      .where(eq(members.projectId, projectId)),
  ]);
  return { keyVersion: project?.keyVersion ?? 0, grants: mine, members: people.map((p) => ({ ...p, granted: p.granted !== null })) };
}

export const grantSchema = z.object({ userId: z.uuid(), wrapped: wrappedMapKey });
export async function addGrants(projectId: string, actorId: string, keyVersion: number, grants: z.infer<typeof grantSchema>[]) {
  await db.transaction(async (tx) => {
    const [project] = await tx.select({ keyVersion: projects.keyVersion }).from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))).for('update');
    const list = await tx.select({ id: members.profileId, role: members.role }).from(members).where(eq(members.projectId, projectId));
    const me = list.find((m) => m.id === actorId);
    if (!project || !me) throw new ApiError(404, 'Проект недоступен.');
    if (keyVersion !== project.keyVersion) throw new ApiError(409, 'Ключ карты уже сменился. Обновите карту.', { code: 'key_rotated' });
    for (const g of grants) {
      if (g.userId !== actorId && me.role !== 'owner') throw new ApiError(403, 'Выдавать ключ другим может только владелец карты.');
      if (!list.some((m) => m.id === g.userId)) throw new ApiError(404, 'Участник не найден.');
      await tx.insert(mapKeys).values({ projectId, userId: g.userId, keyVersion, wrappedKey: g.wrapped })
        .onConflictDoUpdate({ target: [mapKeys.projectId, mapKeys.userId, mapKeys.keyVersion], set: { wrappedKey: g.wrapped } });
    }
  });
  return { ok: true };
}

/** Первое шифрование (0 → 1) и ротация (n → n+1): новый документ и новые обёртки сохраняются одной транзакцией. */
export async function rekeyProject(projectId: string, actor: Profile, body: { current: number; keyVersion: number; document: unknown; grants: z.infer<typeof grantSchema>[]; operationId: string }) {
  const checked = docSchema.safeParse(body.document);
  if (!checked.success || checked.data.id !== projectId) throw new ApiError(400, 'Структура карты повреждена.');
  const plain = findPlaintext(checked.data);
  if (plain) throw new ApiError(400, `В зашифрованной карте остался открытый текст (${plain}).`);
  const result = await db.transaction(async (tx) => {
    const { project, role } = await lockProject(tx, projectId, actor.id, 'owner');
    if (project.revision !== body.current || body.keyVersion !== project.keyVersion + 1) throw conflict(project, role, 'Карта изменилась во время шифрования. Повторите.');
    const list = new Set((await tx.select({ id: members.profileId }).from(members).where(eq(members.projectId, projectId))).map((m) => m.id));
    if (!body.grants.some((g) => g.userId === actor.id) || body.grants.some((g) => !list.has(g.userId))) throw new ApiError(400, 'Неверный список получателей ключа.');
    const first = project.keyVersion === 0;
    const saved = await writeVersion(tx, project, checked.data as MindMapDoc, actor, first ? 'Карта зашифрована' : 'Ключ карты сменён', body.operationId);
    await tx.update(projects).set({ keyVersion: body.keyVersion, ...(first ? { publishToken: null, publishedAt: null, publishedRevision: null, publishedDocument: null, description: '' } : {}) }).where(eq(projects.id, projectId));
    // Старые ссылки-приглашения несут старый ключ: после смены ключа они бесполезны.
    await tx.update(invites).set({ revoked: true }).where(eq(invites.projectId, projectId));
    await tx.insert(mapKeys).values(body.grants.map((g) => ({ projectId, userId: g.userId, keyVersion: body.keyVersion, wrappedKey: g.wrapped })));
    if (first) await tx.delete(drafts).where(eq(drafts.projectId, projectId));
    return { ...summary({ ...saved, keyVersion: body.keyVersion }, role), document: saved.document };
  });
  await publish(projectId, { revision: result.revision, members: true });
  return result;
}

/* ---------- архив карты: версии, копии и файлы тоже перешифровываются при миграции ---------- */

export async function archiveList(projectId: string, actorId: string) {
  await assertOwner(projectId, actorId);
  const [v, b, f] = await Promise.all([
    db.select({ revision: versions.revision, title: sql<string>`${versions.document}->>'title'` }).from(versions).where(eq(versions.projectId, projectId)),
    db.select({ id: backups.id, title: sql<string>`${backups.document}->>'title'` }).from(backups).where(eq(backups.projectId, projectId)),
    db.select({ id: attachments.id, mime: attachments.mime, name: attachments.name }).from(attachments).where(eq(attachments.projectId, projectId)),
  ]);
  const open = (title: string | null) => !title?.startsWith('{"v":1,"alg":');
  return {
    versions: v.filter((r) => open(r.title)).map((r) => String(r.revision)), backups: b.filter((r) => open(r.title)).map((r) => r.id),
    files: f.filter((r) => r.mime !== ENCRYPTED_MIME).map(({ id, mime, name }) => ({ id, mime, name })),
  };
}
async function assertOwner(projectId: string, actorId: string) {
  const [row] = await db.select({ role: members.role }).from(members).where(and(eq(members.projectId, projectId), eq(members.profileId, actorId)));
  if (row?.role !== 'owner') throw new ApiError(403, 'Доступно только владельцу карты.');
}
export async function archiveRead(projectId: string, actorId: string, kind: 'versions' | 'backups', key: string) {
  await assertOwner(projectId, actorId);
  const [row] = kind === 'versions'
    ? await db.select({ document: versions.document }).from(versions).where(and(eq(versions.projectId, projectId), eq(versions.revision, Number(key) || 0)))
    : await db.select({ document: backups.document }).from(backups).where(and(eq(backups.projectId, projectId), eq(backups.id, z.uuid().parse(key))));
  if (!row) throw new ApiError(404, 'Запись архива не найдена.');
  return { archived: row.document };
}
export async function archiveWrite(projectId: string, actorId: string, kind: 'versions' | 'backups', key: string, document: MindMapDoc) {
  await assertOwner(projectId, actorId);
  const plain = findPlaintext(document);
  if (plain) throw new ApiError(400, 'Архив должен быть зашифрован.');
  if (kind === 'versions') await db.update(versions).set({ document }).where(and(eq(versions.projectId, projectId), eq(versions.revision, Number(key) || 0)));
  else await db.update(backups).set({ document, title: document.title }).where(and(eq(backups.projectId, projectId), eq(backups.id, z.uuid().parse(key))));
  return { ok: true };
}
/** Заменяет открытый файл шифртекстом под тем же id (атомарно через временный файл). */
export async function archiveFile(projectId: string, actorId: string, fileId: string, bytes: Buffer) {
  await assertOwner(projectId, actorId);
  if (!isSealedFile(bytes)) throw new ApiError(400, 'Файл должен быть зашифрован.');
  const [row] = await db.select().from(attachments).where(and(eq(attachments.projectId, projectId), eq(attachments.id, fileId)));
  if (!row) throw new ApiError(404, 'Вложение не найдено.');
  if (row.mime === ENCRYPTED_MIME) throw new ApiError(409, 'Файл уже зашифрован.');
  const target = storedPath(projectId, fileId), temp = `${target}.new`;
  await writeFile(/* turbopackIgnore: true */ temp, bytes, { mode: 0o600 });
  try {
    await db.update(attachments).set({ mime: ENCRYPTED_MIME, name: 'encrypted', size: bytes.length }).where(eq(attachments.id, fileId));
    await rename(temp, target);
  } catch (error) { await rm(temp, { force: true }); throw error; }
  return { ok: true };
}

export async function publicKeysOf(ids: string[]) {
  return ids.length ? db.select({ userId: userKeys.userId, publicKey: userKeys.publicKey }).from(userKeys).where(inArray(userKeys.userId, ids)) : [];
}
