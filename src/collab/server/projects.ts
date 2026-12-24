import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import { db } from '@/db';
import { attachments, devices, invites, mapKeys, members, presence, profiles, projects, userKeys, versions } from '@/db/schema';
import { logSecurity } from './security';
import { encryptedAt } from './settings';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import { findPlaintext } from '../crypto/envelope';
import { docSchema } from '../document';
import { applyChanges, equal, MergeConflict } from '../merge';
import type { InviteRole, Mutation, Profile, Project, ProjectSummary, Role } from '../protocol';
import { makeDocument, SAMPLE_DESCRIPTION, SAMPLE_TITLE, type TemplateId } from '../templates';
import { attachmentRef, canonicalAttachments, cleanupImport, stageImport } from './files';
import { ApiError, hash, identity, publicProfile, token, tokenValid } from './http';
import { publish, publishUsers, realtimeEnabled } from './realtime';
import { serverSeal } from './secrets';
import { fromB64, sealTo } from '../crypto/core';
import { assertNoForeignLocks, clearMemberLocks } from './locks';

type ProjectRow = typeof projects.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const HISTORY_LIMIT = 80;
// Каждая карта сразу получает приватную копию на сервере, поэтому лимит выше прежних 35.
export const OWNER_LIMIT = 200;
const documentLimit = (doc: MindMapDoc) => {
  if (Buffer.byteLength(JSON.stringify(doc)) > 5_000_000) throw new ApiError(413, 'Карта слишком большая. Разделите её на несколько проектов.');
};
export const attachmentDir = (projectId: string) => `${(process.env.UPLOAD_DIR || 'data/attachments').replace(/\\/g, '/')}/${projectId}`;

type SummaryInput = Pick<ProjectRow, 'id' | 'title' | 'description' | 'color' | 'revision' | 'updatedAt' | 'keyVersion'>;
export const summary = (p: SummaryInput, role: Role, memberCount?: number): ProjectSummary => ({
  id: p.id, title: p.title, description: p.description, role, color: p.color, revision: p.revision, updatedAt: p.updatedAt.toISOString(), keyVersion: p.keyVersion,
  ...(memberCount !== undefined ? { memberCount } : {}),
});
const view = (p: ProjectRow, role: Role): Project => ({ ...summary(p, role), document: p.document });

export async function directory(actor: Profile | null) {
  const rows = actor ? await db.select({ id: projects.id, title: projects.title, description: projects.description, color: projects.color, revision: projects.revision, updatedAt: projects.updatedAt, keyVersion: projects.keyVersion, role: members.role })
    .from(members).innerJoin(projects, eq(members.projectId, projects.id))
    .where(and(eq(members.profileId, actor.id), isNull(projects.deletedAt))).orderBy(desc(projects.updatedAt)) : [];
  // Явный список удалённых: только он даёт устройству право убрать свою копию карты.
  const trashed = actor ? await db.select({ id: projects.id }).from(members).innerJoin(projects, eq(members.projectId, projects.id))
    .where(and(eq(members.profileId, actor.id), isNotNull(projects.deletedAt))) : [];
  let counts = new Map<string, number>();
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const counted = await db.select({ projectId: members.projectId, n: count() })
      .from(members).where(inArray(members.projectId, ids)).groupBy(members.projectId);
    counts = new Map(counted.map((c) => [c.projectId, c.n]));
  }
  return {
    profile: actor ? publicProfile(actor) : null,
    projects: rows.map((p) => summary(p, p.role, counts.get(p.id) ?? 1)),
    setupRequired: Boolean(process.env.WORKSPACE_SETUP_CODE),
    realtime: realtimeEnabled(),
    trashedIds: trashed.map((r) => r.id),
  };
}

/** Сроки всех карт участника: только даты и статусы, они и так открыты. Текст зашифрован и не отдаётся. */
export async function calendar(actorId: string) {
  const found = await db.execute<{ id: string; node: string; status: string; due: string | null; tasks: { id: string; done: boolean; dueAt?: string }[] | null }>(sql`
    select p.id, n.key as node, n.value->>'status' as status, n.value->>'dueAt' as due,
      (select jsonb_agg(jsonb_build_object('id', t->>'id', 'done', t->'done', 'dueAt', t->>'dueAt')) from jsonb_array_elements(case when jsonb_typeof(n.value->'tasks') = 'array' then n.value->'tasks' else '[]'::jsonb end) t) as tasks
    from board_projects p join board_members m on m.project_id = p.id and m.profile_id = ${actorId}, jsonb_each(p.document->'nodes') n
    where p.deleted_at is null and (n.value ? 'dueAt' or jsonb_path_exists(n.value, '$.tasks[*].dueAt'))`);
  const maps = new Map<string, Record<string, object>>();
  for (const r of found.rows) maps.set(r.id, { ...maps.get(r.id), [r.node]: { status: r.status, dueAt: r.due ?? undefined, tasks: r.tasks?.map((t) => ({ ...t, dueAt: t.dueAt ?? undefined })) } });
  return { maps: [...maps].map(([id, nodes]) => ({ id, nodes })) };
}

export async function roleFor(projectId: string, actorId: string) {
  const [row] = await db.select({ role: members.role }).from(members).innerJoin(projects, eq(projects.id, members.projectId))
    .where(and(eq(members.projectId, projectId), eq(members.profileId, actorId), isNull(projects.deletedAt)));
  if (!row) {
    void logSecurity({ type: 'access_denied', profileId: actorId, detail: `попытка доступа к чужой карте ${projectId}` });
    throw new ApiError(404, 'Проект недоступен или доступ был отозван.');
  }
  return row.role;
}
export async function getProject(projectId: string, actorId: string) {
  const [row] = await db.select({ project: projects, role: members.role }).from(projects).innerJoin(members, eq(members.projectId, projects.id))
    .where(and(eq(projects.id, projectId), eq(members.profileId, actorId), isNull(projects.deletedAt)));
  if (!row) {
    void logSecurity({ type: 'access_denied', profileId: actorId, detail: `попытка открыть чужую карту ${projectId}` });
    throw new ApiError(404, 'Проект недоступен или доступ был отозван.');
  }
  return view(row.project, row.role);
}

/** Locks the project row and checks the actor's role. Trashed projects are reachable only with includeDeleted (restore/purge). */
export async function lockProject(tx: Tx, projectId: string, actorId: string, permission: 'edit' | 'owner', includeDeleted = false) {
  const [project] = await tx.select().from(projects).where(eq(projects.id, projectId)).for('update');
  const [access] = await tx.select({ role: members.role }).from(members).where(and(eq(members.projectId, projectId), eq(members.profileId, actorId)));
  if (!access && project) void logSecurity({ type: 'access_denied', profileId: actorId, detail: `попытка изменить чужую карту ${projectId}` });
  if (!project || !access || (!includeDeleted && project.deletedAt)) throw new ApiError(404, 'Проект недоступен или доступ был отозван.');
  if (permission === 'owner' ? access.role !== 'owner' : access.role === 'viewer') throw new ApiError(403, 'У вас нет прав на это действие.');
  return { project, role: access.role };
}

async function insertProject(tx: Tx, actor: Profile, doc: MindMapDoc, description: string, color: string, label: string, grant?: string) {
  documentLimit(doc);
  // Время в документе и в списке карт совпадает: синхронизация не скачивает карту повторно.
  const updatedAt = new Date();
  doc = { ...doc, updatedAt: updatedAt.toISOString() };
  const [project] = await tx.insert(projects).values({ updatedAt, id: doc.id, title: doc.title, description, color, document: doc, keyVersion: grant ? 1 : 0 }).returning();
  await tx.insert(members).values({ projectId: project.id, profileId: actor.id, role: 'owner' });
  if (grant) await tx.insert(mapKeys).values({ projectId: project.id, userId: actor.id, keyVersion: 1, wrappedKey: grant });
  await tx.insert(versions).values({ projectId: project.id, revision: 1, operationId: randomUUID(), authorName: actor.name, label, document: doc });
  return view(project, 'owner');
}

type DeviceInfo = { name: string; userAgent: string; clientId?: string | null };
/** Create a new owner profile without an unrelated demo project. */
export async function bootstrap(name: string, seed: boolean, device: DeviceInfo) {
  const { data, credential } = identity(name);
  const actor = await db.transaction(async (tx) => {
    const [actor] = await tx.insert(profiles).values(data).returning();
    await tx.insert(devices).values({ profileId: actor.id, sessionHash: data.sessionHash, name: device.name, userAgent: device.userAgent, clientId: device.clientId ?? null, expiresAt: data.expiresAt });
    if (seed) await insertProject(tx, actor, makeDocument(randomUUID(), SAMPLE_TITLE, 'sample'), SAMPLE_DESCRIPTION, '#a78bfa', 'Создана дорожная карта');
    return actor;
  });
  return { actor, credential };
}

/** Remove only our untouched starter demo. Never delete a project with edits or collaborators. */
const peopleOf = async (projectId: string) => (await db.select({ id: members.profileId }).from(members).where(eq(members.projectId, projectId))).map((m) => m.id);
const created = async <T extends { id: string }>(actor: Profile, made: T[]) => { for (const p of made) await publishUsers([actor.id], { kind: 'map_created', projectId: p.id }); return made; };

export async function removeUntouchedDemo(actorId: string) {
  const [row] = await db.select({ project: projects, role: members.role }).from(projects).innerJoin(members, eq(members.projectId, projects.id))
    .where(and(eq(members.profileId, actorId), eq(projects.title, SAMPLE_TITLE), eq(projects.description, SAMPLE_DESCRIPTION), eq(members.role, 'owner')));
  if (!row || row.project.revision !== 1) return false;
  const [countRow] = await db.select({ n: count() }).from(members).where(eq(members.projectId, row.project.id));
  if (countRow.n !== 1) return false;
  await db.delete(projects).where(eq(projects.id, row.project.id));
  await rm(attachmentDir(row.project.id), { recursive: true, force: true }).catch(() => {});
  await publish(row.project.id, { deleted: true });
  return true;
}

/**
 * Default delete moves the map to the trash (restorable for 30 days).
 * permanent=true removes it for good, but only from the trash.
 */
export async function deleteProject(projectId: string, actorId: string, permanent = false) {
  if (!permanent) {
    await db.transaction(async (tx) => {
      await lockProject(tx, projectId, actorId, 'owner');
      await tx.update(projects).set({ deletedAt: new Date(), publishToken: null, publishedAt: null, publishedRevision: null, publishedDocument: null }).where(eq(projects.id, projectId));
    });
    await publish(projectId, { deleted: true });
    await publishUsers(await peopleOf(projectId), { kind: 'map_deleted', projectId });
    return;
  }
  await db.transaction(async (tx) => {
    const { project } = await lockProject(tx, projectId, actorId, 'owner', true);
    if (!project.deletedAt) throw new ApiError(409, 'Сначала переместите карту в корзину.');
    await tx.delete(projects).where(eq(projects.id, projectId));
  });
  await rm(attachmentDir(projectId), { recursive: true, force: true }).catch(() => {});
  await publish(projectId, { deleted: true });
}

async function assertPlainAllowed() {
  if (await encryptedAt()) throw new ApiError(428, 'Сервер зашифрован: открытую карту создать нельзя. Откройте ключи шифрования в кабинете.', { locked: true });
}
export async function createProject(actor: Profile, options: { title: string; description: string; color: string; template: TemplateId }) {
  await assertPlainAllowed();
  const made = await db.transaction(async (tx) => {
    await ownerQuota(tx, actor.id, 1);
    return insertProject(tx, actor, makeDocument(randomUUID(), options.title, options.template), options.description, options.color, 'Создана дорожная карта');
  });
  return (await created(actor, [made]))[0];
}

export async function ownerQuota(tx: Tx, actorId: string, addition: number) {
  await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, actorId)).for('update');
  const [owned] = await tx.select({ n: count() }).from(members).innerJoin(projects, eq(projects.id, members.projectId))
    .where(and(eq(members.profileId, actorId), eq(members.role, 'owner'), isNull(projects.deletedAt)));
  if (owned.n + addition > OWNER_LIMIT) throw new ApiError(409, `Достигнут лимит: ${OWNER_LIMIT} собственных проектов.`);
}

/** Карта создаётся уже зашифрованной: id обязан совпасть с клиентским (он входит в контекст шифрования). */
export async function importSealed(actor: Profile, docs: MindMapDoc[], grants: Record<string, string>) {
  for (const doc of docs) {
    if (!grants[doc.id]) throw new ApiError(400, 'Нет ключа для карты.');
    const plain = findPlaintext(doc);
    if (plain) throw new ApiError(400, `Карта не зашифрована (${plain}).`);
    if (Object.values(doc.nodes).some((n) => n.attachments?.length)) throw new ApiError(400, 'Вложения загружаются после создания карты.');
  }
  // Человек ещё не открыл своё шифрование и прислал ключ карты открытым: до первого входа его держит сервер, как и для карт, зашифрованных сервером.
  const [mine] = await db.select({ publicKey: userKeys.publicKey }).from(userKeys).where(eq(userKeys.userId, actor.id));
  const wraps: Record<string, string> = {};
  for (const { id } of docs) {
    const raw = /^raw:(.+)$/.exec(grants[id])?.[1];
    wraps[id] = !raw ? grants[id] : mine ? await sealTo(await fromB64(mine.publicKey), await fromB64(raw)) : serverSeal('grant', raw);
  }
  return created(actor, await db.transaction(async (tx) => {
    await ownerQuota(tx, actor.id, docs.length);
    const busy = await tx.select({ id: projects.id }).from(projects).where(inArray(projects.id, docs.map((d) => d.id)));
    if (busy.length) throw new ApiError(409, 'Карта с таким номером уже есть.', { code: 'id_taken', ids: busy.map((b) => b.id) });
    const made: Project[] = [];
    for (const doc of docs) made.push(await insertProject(tx, actor, { ...doc, updatedAt: new Date().toISOString() }, '', '#54c6dd', 'Создана карта', wraps[doc.id]));
    return made;
  }));
}

export async function importProjects(actor: Profile, original: MindMapDoc[]) {
  await assertPlainAllowed();
  const staged: { id: string; doc: MindMapDoc; rows: Awaited<ReturnType<typeof stageImport>>['rows'] }[] = [];
  try {
    // Keep the client's map id when it is a free UUID: the local map and the server
    // project then share one id, which is what makes cross-device sync line up.
    const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const wanted = original.map((map) => ({ map, id: uuidLike.test(map.id) ? map.id : randomUUID() }));
    // Never reuse an id — neither against rows that already exist nor inside this batch.
    const candidates = [...new Set(wanted.map((w) => w.id))];
    const existing = candidates.length
      ? await db.select({ id: projects.id }).from(projects).where(inArray(projects.id, candidates))
      : [];
    const busy = new Set(existing.map((row) => row.id));
    const claimed = new Set<string>();
    for (const w of wanted) {
      while (busy.has(w.id) || claimed.has(w.id)) w.id = randomUUID();
      claimed.add(w.id);
      const { rows, nodes } = await stageImport(w.id, w.map);
      staged.push({ id: w.id, rows, doc: { ...w.map, id: w.id, nodes, updatedAt: new Date().toISOString() } });
    }
    return await created(actor, await db.transaction(async (tx) => {
      await ownerQuota(tx, actor.id, staged.length);
      const made: Project[] = [];
      for (const entry of staged) {
        made.push(await insertProject(tx, actor, entry.doc, 'Импортировано из автономной карты.', '#54c6dd', 'Импортирована карта из JSON'));
        if (entry.rows.length) await tx.insert(attachments).values(entry.rows);
      }
      return made;
    }));
  } catch (error) {
    await Promise.all(staged.map((entry) => cleanupImport(entry.id, entry.rows)));
    throw error;
  }
}

export const conflict = (project: ProjectRow, role: Role, message = 'Та же часть карты уже изменена. Ваш черновик не потерян.') => new ApiError(409, message, { project: view(project, role) });
export async function writeVersion(tx: Tx, project: ProjectRow, doc: MindMapDoc, actor: Profile, label: string, operationId: string) {
  const updatedAt = new Date();
  const revision = project.revision + 1;
  doc = { ...doc, updatedAt: updatedAt.toISOString() };
  documentLimit(doc);
  const [saved] = await tx.update(projects).set({ title: doc.title, document: doc, updatedAt, revision }).where(eq(projects.id, project.id)).returning();
  await tx.insert(versions).values({ projectId: project.id, revision, operationId, authorName: actor.name, label, document: doc });
  if (revision > HISTORY_LIMIT) await tx.delete(versions).where(and(eq(versions.projectId, project.id), lt(versions.revision, revision - HISTORY_LIMIT + 1)));
  return saved;
}

export async function editProject(projectId: string, actor: Profile, mutation: Mutation, clientId = '', keyVersion?: number) {
  const result = await db.transaction(async (tx) => {
    const { project, role } = await lockProject(tx, projectId, actor.id, 'edit');
    if (project.keyVersion > 0 && keyVersion !== project.keyVersion) throw new ApiError(409, 'Ключ карты сменился. Получаем новый.', { code: 'key_rotated' });
    const [replay] = await tx.select({ revision: versions.revision }).from(versions).where(and(eq(versions.projectId, projectId), eq(versions.operationId, mutation.operationId))).limit(1);
    if (replay) return { project: view(project, role), changed: false, renamed: false };
    await assertNoForeignLocks(tx, projectId, actor.id, clientId, mutation.changes, project.document);
    let doc: MindMapDoc;
    try { doc = applyChanges(project.document, mutation.changes); }
    catch (error) { if (error instanceof MergeConflict) throw conflict(project, role); throw error; }
    const checked = docSchema.safeParse(doc);
    if (!checked.success) throw conflict(project, role, 'Правки нельзя объединить без нарушения структуры карты.');
    doc = await canonicalAttachments(tx, projectId, checked.data);
    if (project.keyVersion > 0 && findPlaintext(doc)) throw new ApiError(400, 'Карта зашифрована: открытый текст не принимается.');
    if (equal(doc, project.document)) return { project: view(project, role), changed: false, renamed: false };
    return { project: view(await writeVersion(tx, project, doc, actor, mutation.label, mutation.operationId), role), changed: true, renamed: doc.title !== project.document.title };
  });
  if (result.changed) await publish(projectId, { revision: result.project.revision });
  if (result.renamed) await publishUsers(await peopleOf(projectId), { kind: 'map_renamed', projectId });
  return result.project;
}

export async function listVersions(projectId: string) {
  return db.select({ revision: versions.revision, authorName: versions.authorName, label: versions.label, createdAt: versions.createdAt })
    .from(versions).where(eq(versions.projectId, projectId)).orderBy(desc(versions.revision)).limit(HISTORY_LIMIT);
}
export async function restoreVersion(projectId: string, actor: Profile, revision: number, current: number) {
  const result = await db.transaction(async (tx) => {
    const { project, role } = await lockProject(tx, projectId, actor.id, 'owner');
    if (project.revision !== current) throw conflict(project, role, 'Карта уже обновилась. Проверьте последнюю версию перед восстановлением.');
    const [target] = await tx.select({ document: versions.document }).from(versions).where(and(eq(versions.projectId, projectId), eq(versions.revision, revision)));
    if (!target) throw new ApiError(404, 'Версия больше не доступна.');
    if (project.keyVersion > 0 && findPlaintext(target.document)) throw new ApiError(409, 'Эта запись архива ещё не зашифрована. Откройте кабинет → «Шифрование» и завершите шифрование карт.');
    return view(await writeVersion(tx, project, target.document, actor, `Восстановлена версия №${revision}`, randomUUID()), role);
  });
  await publish(projectId, { revision: result.revision });
  return result;
}

export async function listMembers(projectId: string, role: Role) {
  const stale = new Date(Date.now() - 18000);
  const rows = await db.select({ id: profiles.id, name: profiles.name, color: profiles.color, avatar: profiles.avatar, role: members.role, joinedAt: members.joinedAt, nodeId: presence.nodeId, seenAt: presence.seenAt })
    .from(members).innerJoin(profiles, eq(members.profileId, profiles.id))
    .leftJoin(presence, and(eq(presence.projectId, members.projectId), eq(presence.profileId, members.profileId)))
    .where(eq(members.projectId, projectId)).orderBy(members.joinedAt);
  const links = role === 'owner' ? await db.select({ id: invites.id, role: invites.role, createdAt: invites.createdAt, expiresAt: invites.expiresAt, revoked: invites.revoked })
    .from(invites).where(eq(invites.projectId, projectId)).orderBy(desc(invites.createdAt)).limit(30) : [];
  return { members: rows.map(({ seenAt, ...member }) => ({ ...member, online: Boolean(seenAt && seenAt > stale), seenAt: seenAt?.toISOString() ?? null })), invites: links };
}

export async function createInvite(projectId: string, actorId: string, role: InviteRole, hours: number) {
  const credential = token();
  const invite = await db.transaction(async (tx) => {
    await lockProject(tx, projectId, actorId, 'owner');
    const [active] = await tx.select({ n: count() }).from(invites).where(and(eq(invites.projectId, projectId), eq(invites.revoked, false), gt(invites.expiresAt, new Date())));
    if (active.n >= 20) throw new ApiError(409, 'Можно создать до 20 активных ссылок. Отзовите ненужную.');
    const [invite] = await tx.insert(invites).values({ projectId, role, tokenHash: hash(credential), expiresAt: new Date(Date.now() + hours * 3600_000) })
      .returning({ id: invites.id, role: invites.role, expiresAt: invites.expiresAt, createdAt: invites.createdAt, revoked: invites.revoked });
    return invite;
  });
  return { invite, token: credential };
}
export async function revokeInvite(projectId: string, actorId: string, inviteId: string) {
  await db.transaction(async (tx) => {
    await lockProject(tx, projectId, actorId, 'owner');
    const [row] = await tx.update(invites).set({ revoked: true }).where(and(eq(invites.projectId, projectId), eq(invites.id, inviteId))).returning({ id: invites.id });
    if (!row) throw new ApiError(404, 'Приглашение не найдено.');
  });
}
const badInvite = () => new ApiError(404, 'Приглашение недействительно или его срок истёк.');
export async function previewInvite(credential: string) {
  if (!tokenValid(credential)) throw badInvite();
  const [row] = await db.select({ projectId: projects.id, title: projects.title, keyVersion: projects.keyVersion, description: projects.description, role: invites.role, expiresAt: invites.expiresAt })
    .from(invites).innerJoin(projects, eq(invites.projectId, projects.id))
    .where(and(eq(invites.tokenHash, hash(credential)), eq(invites.revoked, false), gt(invites.expiresAt, new Date()), isNull(projects.deletedAt)));
  if (!row) throw badInvite();
  return row;
}
export async function acceptInvite(credential: string, name: string, existing: Profile | null, device: DeviceInfo) {
  const preview = await previewInvite(credential);
  // Повторный переход гостя по ссылке с того же браузера: прежний профиль, а не новый участник.
  const [returning] = !existing && device.clientId ? await db.select({ profile: profiles, deviceId: devices.id }).from(devices)
    .innerJoin(profiles, eq(profiles.id, devices.profileId)).innerJoin(members, and(eq(members.profileId, profiles.id), eq(members.projectId, preview.projectId)))
    .where(and(eq(devices.clientId, device.clientId), isNull(profiles.passwordHash), eq(profiles.isAdmin, false), gt(devices.expiresAt, new Date()))).limit(1) : [];
  const renewed = returning ? identity(returning.profile.name) : null;
  if (returning && renewed) await db.update(devices).set({ sessionHash: renewed.data.sessionHash, lastSeenAt: new Date(), expiresAt: renewed.data.expiresAt }).where(eq(devices.id, returning.deviceId));
  existing ??= returning?.profile ?? null;
  const fresh = existing ? null : identity(name);
  const result = await db.transaction(async (tx) => {
    await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, preview.projectId)).for('update');
    const [invite] = await tx.select().from(invites).where(and(eq(invites.tokenHash, hash(credential)), eq(invites.revoked, false), gt(invites.expiresAt, new Date())));
    if (!invite) throw badInvite();
    const actor = existing ?? (await tx.insert(profiles).values(fresh!.data).returning())[0];
    if (fresh) await tx.insert(devices).values({ profileId: actor.id, sessionHash: fresh.data.sessionHash, name: device.name, userAgent: device.userAgent, clientId: device.clientId ?? null, expiresAt: fresh.data.expiresAt });
    const where = and(eq(members.projectId, invite.projectId), eq(members.profileId, actor.id));
    const [already] = await tx.select({ role: members.role }).from(members).where(where);
    if (!already) {
      const [active] = await tx.select({ n: count() }).from(members).where(eq(members.projectId, invite.projectId));
      if (active.n >= 80) throw new ApiError(409, 'В проекте уже 80 участников.');
      await tx.insert(members).values({ projectId: invite.projectId, profileId: actor.id, role: invite.role });
    } else if (already.role === 'viewer' && invite.role === 'editor') {
      await tx.update(members).set({ role: 'editor' }).where(where);
    }
    return { projectId: invite.projectId, actor: publicProfile(actor), credential: fresh?.credential ?? renewed?.credential };
  });
  await publish(result.projectId, { members: true });
  await publishUsers(await peopleOf(result.projectId), { kind: 'map_created', projectId: result.projectId });
  return result;
}
export async function removeMember(projectId: string, actorId: string, removeId: string) {
  await db.transaction(async (tx) => {
    await lockProject(tx, projectId, actorId, 'owner');
    if (actorId === removeId) throw new ApiError(400, 'Нельзя удалить владельца проекта.');
    await tx.delete(members).where(and(eq(members.projectId, projectId), eq(members.profileId, removeId)));
    await tx.delete(presence).where(and(eq(presence.projectId, projectId), eq(presence.profileId, removeId)));
    await tx.delete(mapKeys).where(and(eq(mapKeys.projectId, projectId), eq(mapKeys.userId, removeId)));
    await clearMemberLocks(tx, projectId, removeId);
  });
  await publish(projectId, { members: true, locks: true, removedId: removeId });
  await publishUsers([removeId, actorId], { kind: 'map_deleted', projectId });
}

export async function heartbeat(projectId: string, actorId: string, nodeId: string | null) {
  const data = { projectId, profileId: actorId, nodeId, seenAt: new Date() };
  await db.insert(presence).values(data).onConflictDoUpdate({ target: [presence.projectId, presence.profileId], set: { nodeId, seenAt: data.seenAt } });
  return db.select({ id: profiles.id, name: profiles.name, color: profiles.color, nodeId: presence.nodeId }).from(presence)
    .innerJoin(members, and(eq(members.projectId, presence.projectId), eq(members.profileId, presence.profileId)))
    .innerJoin(profiles, eq(profiles.id, presence.profileId))
    .where(and(eq(presence.projectId, projectId), gt(presence.seenAt, new Date(Date.now() - 18000)))).limit(80);
}
