import { and, eq, gt, lte, sql } from 'drizzle-orm';
import { db } from '@/db';
import { nodeLocks, profiles } from '@/db/schema';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import type { Delta, NodeLock, Profile } from '../protocol';
import { ApiError } from './http';
import { lockProject } from './projects';
import { publish } from './realtime';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<typeof db, 'select' | 'delete'>;

export const LOCK_TTL_MS = 45_000;

async function fetchLocks(reader: Reader, projectId: string): Promise<NodeLock[]> {
  const now = new Date();
  await reader.delete(nodeLocks).where(and(eq(nodeLocks.projectId, projectId), lte(nodeLocks.expiresAt, now)));
  const rows = await reader
    .select({
      nodeId: nodeLocks.nodeId,
      profileId: nodeLocks.profileId,
      clientId: nodeLocks.clientId,
      name: profiles.name,
      color: profiles.color,
      acquiredAt: nodeLocks.acquiredAt,
      expiresAt: nodeLocks.expiresAt,
      device: nodeLocks.device,
      userAgent: nodeLocks.userAgent,
    })
    .from(nodeLocks)
    .innerJoin(profiles, eq(profiles.id, nodeLocks.profileId))
    .where(and(eq(nodeLocks.projectId, projectId), gt(nodeLocks.expiresAt, now)));
  return rows.map((row) => ({
    nodeId: row.nodeId,
    profileId: row.profileId,
    clientId: row.clientId,
    name: row.name,
    color: row.color,
    device: row.device,
    userAgent: row.userAgent,
    acquiredAt: row.acquiredAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  }));
}

function lockMessage(lock: NodeLock, actorId: string): string {
  if (lock.profileId === actorId) {
    return 'Эту ветку уже редактируют в другой вкладке или на другом вашем устройстве.';
  }
  return `Эту ветку сейчас редактирует ${lock.name}. Дождитесь, пока редактор отпустит её.`;
}

function isForeign(lock: { profileId: string; clientId: string }, actorId: string, clientId: string): boolean {
  if (lock.profileId !== actorId) return true;
  if (clientId && lock.clientId && lock.clientId !== clientId) return true;
  return false;
}

export async function listLocks(projectId: string): Promise<NodeLock[]> {
  return fetchLocks(db, projectId);
}

/**
 * Atomically acquires (or renews if already held by the same actor+client) a lock on one node/branch.
 * Concurrent calls serialize on the primary key (project_id, node_id): first writer wins, others get HTTP 423.
 */
export async function acquireLock(projectId: string, actor: Profile, nodeId: string, clientId: string, device: { device?: string; userAgent?: string } = {}) {
  const safeClient = clientId.slice(0, 64);
  const safeDevice = (device.device ?? '').slice(0, 120);
  const safeUserAgent = (device.userAgent ?? '').slice(0, 400);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LOCK_TTL_MS);

  const outcome = await db.transaction(async (tx) => {
    const { project } = await lockProject(tx, projectId, actor.id, 'edit');
    if (!project.document.nodes[nodeId]) {
      throw new ApiError(404, 'Ветка не найдена в карте.');
    }

    const updated = await tx.execute(sql`
      INSERT INTO board_node_locks (project_id, node_id, profile_id, client_id, device, user_agent, acquired_at, expires_at)
      VALUES (${projectId}, ${nodeId}, ${actor.id}, ${safeClient}, ${safeDevice}, ${safeUserAgent}, ${now.toISOString()}, ${expiresAt.toISOString()})
      ON CONFLICT (project_id, node_id) DO UPDATE
        SET profile_id = EXCLUDED.profile_id,
            client_id = EXCLUDED.client_id,
            device = EXCLUDED.device,
            user_agent = EXCLUDED.user_agent,
            acquired_at = CASE
              WHEN board_node_locks.expires_at <= ${now.toISOString()} THEN EXCLUDED.acquired_at
              ELSE board_node_locks.acquired_at
            END,
            expires_at = EXCLUDED.expires_at
      WHERE board_node_locks.expires_at <= ${now.toISOString()}
         OR (board_node_locks.profile_id = ${actor.id} AND board_node_locks.client_id = ${safeClient})
      RETURNING node_id
    `);

    const locks = await fetchLocks(tx, projectId);
    const current = locks.find((item) => item.nodeId === nodeId);

    if (updated.rows.length === 0) {
      if (current) {
        throw new ApiError(423, lockMessage(current, actor.id), { lock: current, locks });
      }
      throw new ApiError(423, 'Ветка временно занята другим участником. Попробуйте ещё раз.', { locks });
    }

    return { lock: current ?? null, locks };
  });

  await publish(projectId, { locks: true });
  return outcome;
}

export async function releaseLock(projectId: string, actorId: string, nodeId: string, clientId: string) {
  const safeClient = clientId.slice(0, 64);
  const removed = await db
    .delete(nodeLocks)
    .where(
      safeClient
        ? and(eq(nodeLocks.projectId, projectId), eq(nodeLocks.nodeId, nodeId), eq(nodeLocks.profileId, actorId), eq(nodeLocks.clientId, safeClient))
        : and(eq(nodeLocks.projectId, projectId), eq(nodeLocks.nodeId, nodeId), eq(nodeLocks.profileId, actorId))
    )
    .returning({ nodeId: nodeLocks.nodeId });
  if (removed.length > 0) await publish(projectId, { locks: true });
  return { released: removed.length, locks: await fetchLocks(db, projectId) };
}

export async function releaseClientLocks(projectId: string, actorId: string, clientId: string, nodeId?: string) {
  const safeClient = clientId.slice(0, 64);
  if (nodeId) {
    return releaseLock(projectId, actorId, nodeId, safeClient);
  }
  if (!safeClient) return { released: 0, locks: await fetchLocks(db, projectId) };
  const removed = await db
    .delete(nodeLocks)
    .where(and(eq(nodeLocks.projectId, projectId), eq(nodeLocks.profileId, actorId), eq(nodeLocks.clientId, safeClient)))
    .returning({ nodeId: nodeLocks.nodeId });
  if (removed.length > 0) await publish(projectId, { locks: true });
  return { released: removed.length, locks: await fetchLocks(db, projectId) };
}

/**
 * Enforces locks on the server during PATCH so even direct API calls or stale tabs
 * cannot overwrite or delete a branch currently locked by another editor.
 */
export async function assertNoForeignLocks(
  tx: Tx,
  projectId: string,
  actorId: string,
  clientId: string,
  changes: Delta[],
  currentDoc: MindMapDoc
) {
  const touched = new Set<string>();
  const collectSubtree = (rootId: string) => {
    const stack = [rootId];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (touched.has(id)) continue;
      touched.add(id);
      const node = currentDoc.nodes[id];
      if (node?.children?.length) {
        for (const child of node.children) stack.push(child);
      }
    }
  };

  for (const change of changes) {
    if (change.scope !== 'node') continue;
    if (change.after === null) {
      collectSubtree(change.key);
    } else {
      touched.add(change.key);
    }
  }
  if (touched.size === 0) return;

  const locks = await fetchLocks(tx, projectId);
  const safeClient = clientId.slice(0, 64);
  const blocking = locks.find((lock) => touched.has(lock.nodeId) && isForeign(lock, actorId, safeClient));
  if (blocking) {
    throw new ApiError(423, lockMessage(blocking, actorId), {
      lock: blocking,
      locks,
      projectDocument: currentDoc,
    });
  }
}

export async function clearMemberLocks(tx: Tx, projectId: string, profileId: string) {
  await tx.delete(nodeLocks).where(and(eq(nodeLocks.projectId, projectId), eq(nodeLocks.profileId, profileId)));
}
