import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import { db } from '@/db';
import { backups, projects } from '@/db/schema';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import type { Profile } from '../protocol';
import { findPlaintext } from '../crypto/envelope';
import { ApiError } from './http';
import { attachmentDir, lockProject, writeVersion } from './projects';
import { publish } from './realtime';

// Automatic protection: a snapshot of every changed map at most every 6 hours, keep the last 20,
// and empty the trash after 30 days. Runs lazily from API traffic (at most once per 30 minutes per process).
const CHECK_EVERY_MS = 30 * 60 * 1000;
const SNAPSHOT_EVERY_MS = 6 * 60 * 60 * 1000;
const KEEP_PER_PROJECT = 20;
const TRASH_DAYS = 30;
const state = globalThis as typeof globalThis & { __tentaclesMaintenanceAt?: number; __tentaclesMaintenanceBusy?: boolean };

/** Fire-and-forget: never blocks or fails the request that triggered it. */
export function maintenance() {
  const now = Date.now();
  if (state.__tentaclesMaintenanceBusy || (state.__tentaclesMaintenanceAt && now - state.__tentaclesMaintenanceAt < CHECK_EVERY_MS)) return;
  state.__tentaclesMaintenanceAt = now;
  state.__tentaclesMaintenanceBusy = true;
  void runMaintenance()
    .catch((error: unknown) => console.warn('Backup maintenance failed:', error))
    .finally(() => { state.__tentaclesMaintenanceBusy = false; });
}

async function runMaintenance() {
  await purgeTrash();
  await autoSnapshots();
}

async function purgeTrash() {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86400_000);
  const expired = await db.select({ id: projects.id }).from(projects).where(and(isNotNull(projects.deletedAt), lt(projects.deletedAt, cutoff)));
  for (const row of expired) {
    await db.delete(projects).where(eq(projects.id, row.id));
    await rm(attachmentDir(row.id), { recursive: true, force: true }).catch(() => {});
  }
}

async function autoSnapshots() {
  const live = await db.select({ id: projects.id, revision: projects.revision, title: projects.title }).from(projects).where(isNull(projects.deletedAt));
  const latest = await db.selectDistinctOn([backups.projectId], { projectId: backups.projectId, revision: backups.revision, createdAt: backups.createdAt })
    .from(backups).orderBy(backups.projectId, desc(backups.createdAt));
  const last = new Map(latest.map((row) => [row.projectId, row]));
  const now = Date.now();
  for (const project of live) {
    const previous = last.get(project.id);
    if (previous && (previous.revision === project.revision || now - previous.createdAt.getTime() < SNAPSHOT_EVERY_MS)) continue;
    const [row] = await db.select({ document: projects.document, revision: projects.revision }).from(projects).where(eq(projects.id, project.id));
    if (!row) continue;
    await db.insert(backups).values({ projectId: project.id, revision: row.revision, kind: 'auto', title: project.title, document: row.document });
    await pruneBackups(project.id);
  }
}

async function pruneBackups(projectId: string) {
  await db.execute(sql`DELETE FROM board_backups WHERE project_id = ${projectId} AND id NOT IN (
    SELECT id FROM board_backups WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT ${KEEP_PER_PROJECT})`);
}

/** Manual backup button: snapshot the current state of the map. */
export async function snapshotProject(projectId: string, actorId: string) {
  const row = await db.transaction(async (tx) => {
    const { project } = await lockProject(tx, projectId, actorId, 'edit');
    const [created] = await tx.insert(backups).values({ projectId, revision: project.revision, kind: 'manual', title: project.title, document: project.document })
      .returning({ id: backups.id, revision: backups.revision, createdAt: backups.createdAt, kind: backups.kind, title: backups.title });
    return created;
  });
  await pruneBackups(projectId);
  return row;
}

export async function listBackups(projectId: string) {
  return db.select({ id: backups.id, revision: backups.revision, kind: backups.kind, title: backups.title, createdAt: backups.createdAt })
    .from(backups).where(eq(backups.projectId, projectId)).orderBy(desc(backups.createdAt)).limit(KEEP_PER_PROJECT);
}

/** Restores a backup as a NEW revision, so the current state stays in the history and can be undone. */
export async function restoreBackup(projectId: string, actor: Profile, backupId: string) {
  const result = await db.transaction(async (tx) => {
    const { project, role } = await lockProject(tx, projectId, actor.id, 'owner');
    const [target] = await tx.select({ document: backups.document, createdAt: backups.createdAt }).from(backups)
      .where(and(eq(backups.id, backupId), eq(backups.projectId, projectId)));
    if (!target) throw new ApiError(404, 'Резервная копия не найдена.');
    if (project.keyVersion > 0 && findPlaintext(target.document)) throw new ApiError(409, 'Эта запись архива ещё не зашифрована. Откройте кабинет → «Шифрование» и завершите шифрование карт.');
    const saved = await writeVersion(tx, project, { ...(target.document as MindMapDoc), id: projectId }, actor, `Восстановлено из резервной копии от ${target.createdAt.toLocaleString('ru-RU')}`, randomUUID());
    return { ...saved, role };
  });
  await publish(projectId, { revision: result.revision });
  return result;
}
