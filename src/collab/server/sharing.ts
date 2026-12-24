import { and, desc, eq, isNotNull, isNull, count } from 'drizzle-orm';
import { db } from '@/db';
import { devices, drafts, members, projects } from '@/db/schema';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import { findPlaintext, isSealed } from '../crypto/envelope';
import { docSchema } from '../document';
import { serveFile } from './files';
import type { Profile, Role } from '../protocol';
import { ApiError, token } from './http';
import { lockProject, ownerQuota } from './projects';
import { publish, publishUsers } from './realtime';

/* ---------- Publishing: a read-only snapshot reachable by a secret link ---------- */

export async function publication(projectId: string, actorId: string) {
  const [row] = await db.select({
    publishToken: projects.publishToken, publishedAt: projects.publishedAt, publishedRevision: projects.publishedRevision, revision: projects.revision, keyEnc: projects.publishKeyEnc, keyVersion: projects.keyVersion,
  }).from(projects).innerJoin(members, eq(members.projectId, projects.id))
    .where(and(eq(projects.id, projectId), eq(members.profileId, actorId), isNull(projects.deletedAt)));
  if (!row) throw new ApiError(404, 'Проект недоступен или доступ был отозван.');
  return {
    published: Boolean(row.publishToken),
    token: row.publishToken,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    publishedRevision: row.publishedRevision,
    revision: row.revision, keyEnc: row.keyEnc, id: projectId, keyVersion: row.keyVersion,
  };
}

/** Publish (or refresh the snapshot of) the map. The link stays the same while the map is published. */
export async function publishProject(projectId: string, actorId: string, sealedCopy?: { document: MindMapDoc; keyEnc: string }) {
  return db.transaction(async (tx) => {
    const { project } = await lockProject(tx, projectId, actorId, 'owner');
    // Снимок зашифрованной карты готовит клиент: отдельным ключом, который есть только в ссылке (#key=…).
    if (project.keyVersion > 0 && (!sealedCopy || findPlaintext(sealedCopy.document) || !isSealed(sealedCopy.keyEnc))) throw new ApiError(400, 'Снимок зашифрованной карты должен быть зашифрован.');
    const linkToken = project.publishToken ?? token();
    const now = new Date();
    await tx.update(projects).set({
      publishToken: linkToken, publishedAt: now, publishedRevision: project.revision, publishedDocument: project.keyVersion > 0 ? sealedCopy!.document : project.document, publishKeyEnc: project.keyVersion > 0 ? sealedCopy!.keyEnc : null,
    }).where(eq(projects.id, projectId));
    return { published: true, token: linkToken, publishedAt: now.toISOString(), publishedRevision: project.revision, revision: project.revision, keyEnc: project.keyVersion > 0 ? sealedCopy!.keyEnc : null, id: projectId, keyVersion: project.keyVersion };
  });
}

/** Unpublish: the old link stops working immediately. */
export async function unpublishProject(projectId: string, actorId: string) {
  await db.transaction(async (tx) => {
    await lockProject(tx, projectId, actorId, 'owner');
    await tx.update(projects).set({ publishToken: null, publishedAt: null, publishedRevision: null, publishedDocument: null }).where(eq(projects.id, projectId));
  });
  return { published: false, token: null, publishedAt: null, publishedRevision: null };
}

/** Public, unauthenticated read of a published snapshot. Returns null for unknown or unpublished links. */
export async function readPublished(linkToken: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(linkToken)) return null;
  const [row] = await db.select({ title: projects.title, description: projects.description, publishedAt: projects.publishedAt, publishedRevision: projects.publishedRevision, document: projects.publishedDocument })
    .from(projects).where(and(eq(projects.publishToken, linkToken), isNull(projects.deletedAt), isNotNull(projects.publishedDocument)));
  if (!row || !row.document || !row.publishedAt) return null;
  return { title: row.title, description: row.description, publishedAt: row.publishedAt.toISOString(), revision: row.publishedRevision ?? 0, document: row.document as MindMapDoc };
}

/** Файлы опубликованного снимка: только те, что в нём упомянуты. Зашифрованные отдаются шифртекстом. */
export async function servePublishedFile(linkToken: string, fileId: string) {
  const [row] = /^[A-Za-z0-9_-]{43}$/.test(linkToken) ? await db.select({ id: projects.id, document: projects.publishedDocument }).from(projects).where(and(eq(projects.publishToken, linkToken), isNull(projects.deletedAt))) : [];
  if (!row?.document || !Object.values(row.document.nodes).some((n) => n.attachments?.some((a) => a.id === fileId))) throw new ApiError(404, 'Файл не найден.');
  return serveFile(row.id, fileId, false);
}

/* ---------- Roles: owner can change editor / viewer for each participant ---------- */

export const ROLE_HELP: Record<Role, string> = {
  owner: 'Владелец: полный доступ, приглашения, публикация, удаление и восстановление.',
  editor: 'Редактор: правит карту, добавляет вложения и комментарии.',
  viewer: 'Просмотр: только читает карту, без отправки правок.',
};

export async function changeRole(projectId: string, actorId: string, targetId: string, role: 'editor' | 'viewer') {
  await db.transaction(async (tx) => {
    await lockProject(tx, projectId, actorId, 'owner');
    if (actorId === targetId) throw new ApiError(400, 'Роль владельца нельзя изменить.');
    const [target] = await tx.select({ role: members.role }).from(members).where(and(eq(members.projectId, projectId), eq(members.profileId, targetId)));
    if (!target) throw new ApiError(404, 'Участник не найден.');
    if (target.role === 'owner') throw new ApiError(400, 'Роль владельца нельзя изменить.');
    await tx.update(members).set({ role }).where(and(eq(members.projectId, projectId), eq(members.profileId, targetId)));
  });
  await publish(projectId, { members: true });
  return { ok: true };
}

/* ---------- Trash: restore deleted maps (owner only) ---------- */

export async function trashList(actorId: string) {
  const rows = await db.select({ id: projects.id, title: projects.title, keyVersion: projects.keyVersion, description: projects.description, revision: projects.revision, deletedAt: projects.deletedAt })
    .from(projects).innerJoin(members, eq(members.projectId, projects.id))
    .where(and(eq(members.profileId, actorId), eq(members.role, 'owner'), isNotNull(projects.deletedAt)))
    .orderBy(desc(projects.deletedAt));
  return rows.map((row) => ({ ...row, deletedAt: row.deletedAt!.toISOString() }));
}

export async function restoreProject(projectId: string, actor: Profile) {
  await db.transaction(async (tx) => {
    await ownerQuota(tx, actor.id, 1);
    const [project] = await tx.select({ id: projects.id, deletedAt: projects.deletedAt }).from(projects).where(eq(projects.id, projectId)).for('update');
    const [access] = await tx.select({ role: members.role }).from(members).where(and(eq(members.projectId, projectId), eq(members.profileId, actor.id)));
    if (!project || !access || access.role !== 'owner') throw new ApiError(404, 'Проект в корзине не найден.');
    if (!project.deletedAt) throw new ApiError(409, 'Карта уже не в корзине.');
    await tx.update(projects).set({ deletedAt: null }).where(eq(projects.id, projectId));
  });
  const people = await db.select({ id: members.profileId }).from(members).where(eq(members.projectId, projectId));
  await publishUsers(people.map((m) => m.id), { kind: 'map_created', projectId });
  return { ok: true };
}

/* ---------- Drafts: unsent edits kept on the server, so another device can continue ---------- */

export async function saveDraft(projectId: string, actorId: string, baseRevision: number, document: MindMapDoc) {
  const checked = docSchema.safeParse(document);
  if (!checked.success) throw new ApiError(400, 'Черновик имеет неверную структуру карты.');
  if (Buffer.byteLength(JSON.stringify(checked.data)) > 5_000_000) throw new ApiError(413, 'Черновик слишком большой.');
  await db.transaction(async (tx) => {
    const { project } = await lockProject(tx, projectId, actorId, 'edit');
    if (project.keyVersion > 0 && findPlaintext(checked.data)) throw new ApiError(400, 'Черновик зашифрованной карты должен быть зашифрован.');
    await tx.insert(drafts).values({ projectId, profileId: actorId, baseRevision, document: checked.data })
      .onConflictDoUpdate({ target: [drafts.projectId, drafts.profileId], set: { baseRevision, document: checked.data, updatedAt: new Date() } });
  });
  return { ok: true, updatedAt: new Date().toISOString() };
}

export async function readDraft(projectId: string, actorId: string) {
  const [row] = await db.select().from(drafts).where(and(eq(drafts.projectId, projectId), eq(drafts.profileId, actorId)));
  if (!row) return { draft: null };
  return { draft: { baseRevision: row.baseRevision, document: row.document, updatedAt: row.updatedAt.toISOString() } };
}

export async function dropDraft(projectId: string, actorId: string) {
  await db.delete(drafts).where(and(eq(drafts.projectId, projectId), eq(drafts.profileId, actorId)));
  return { ok: true };
}

/* ---------- Devices count helper (for the account panel) ---------- */

export async function activeDeviceCount(profileId: string) {
  const [row] = await db.select({ n: count() }).from(devices).where(eq(devices.profileId, profileId));
  return row?.n ?? 0;
}


