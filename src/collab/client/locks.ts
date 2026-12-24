'use client';

import type { MindMapDoc } from '@/legacy/types/mindmap';
import { newId, type NodeLock } from '../protocol';
import { deviceLabel } from '../device';
import { api, RequestFailure, sendJson } from './api';

const TAB_ID_KEY = 'tentacles_tab_id';

export interface LockSnapshot {
  projectId: string | null;
  profileId: string | null;
  clientId: string;
  locks: NodeLock[];
}

export interface LockResult {
  ok: boolean;
  lock?: NodeLock;
  message?: string;
}

let cachedTabId = '';
export function getTabClientId(): string {
  if (cachedTabId) return cachedTabId;
  if (typeof window === 'undefined') return '';
  try {
    const existing = sessionStorage.getItem(TAB_ID_KEY);
    if (existing) {
      cachedTabId = existing;
      return existing;
    }
    const created = newId();
    sessionStorage.setItem(TAB_ID_KEY, created);
    cachedTabId = created;
    return created;
  } catch {
    cachedTabId = newId();
    return cachedTabId;
  }
}

const state = {
  projectId: null as string | null,
  profileId: null as string | null,
  locks: [] as NodeLock[],
  held: new Set<string>(),
};

function emit() {
  if (typeof window === 'undefined') return;
  const detail: LockSnapshot = {
    projectId: state.projectId,
    profileId: state.profileId,
    clientId: getTabClientId(),
    locks: state.locks,
  };
  window.dispatchEvent(new CustomEvent('tentacles:locks', { detail }));
}

export function setActiveLockContext(projectId: string | null, profileId: string | null) {
  if (state.projectId !== projectId || state.profileId !== profileId) {
    state.held.clear();
    state.locks = [];
  }
  state.projectId = projectId;
  state.profileId = profileId;
  emit();
}

export function applyLockList(projectId: string, locks: NodeLock[]) {
  if (state.projectId !== projectId) return;
  const now = Date.now();
  state.locks = locks.filter((lock) => Date.parse(lock.expiresAt) > now);
  emit();
}

export function getActiveLockProject(): string | null {
  return state.projectId;
}

export function isForeignLock(lock: NodeLock, profileId: string | null, clientId: string): boolean {
  if (Date.parse(lock.expiresAt) <= Date.now()) return false;
  if (!profileId) return true;
  if (lock.profileId !== profileId) return true;
  if (clientId && lock.clientId && lock.clientId !== clientId) return true;
  return false;
}

export function getForeignLock(nodeId: string): NodeLock | null {
  if (!state.projectId) return null;
  const cid = getTabClientId();
  return state.locks.find((lock) => lock.nodeId === nodeId && isForeignLock(lock, state.profileId, cid)) ?? null;
}

export function getForeignLockInSubtree(map: MindMapDoc, rootNodeId: string): NodeLock | null {
  if (!state.projectId) return null;
  const visited = new Set<string>();
  const stack = [rootNodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const lock = getForeignLock(id);
    if (lock) return lock;
    const node = map.nodes[id];
    if (node?.children?.length) {
      for (const child of node.children) stack.push(child);
    }
  }
  return null;
}

export function formatLockOwner(lock: NodeLock, myProfileId?: string | null): string {
  if (myProfileId && lock.profileId === myProfileId) {
    return 'другой вашей вкладке или устройстве';
  }
  return lock.name;
}

export function lockBlockedMessage(lock: NodeLock, myProfileId?: string | null): string {
  if (myProfileId && lock.profileId === myProfileId) {
    return 'Эту ветку уже редактируют в другой вашей вкладке или на другом устройстве.';
  }
  return `Эту ветку сейчас редактирует ${lock.name}. Дождитесь освобождения.`;
}

export async function refreshProjectLocks(projectId?: string | null): Promise<NodeLock[]> {
  const pid = projectId ?? state.projectId;
  if (!pid || !state.profileId) return [];
  try {
    const res = await api<{ locks: NodeLock[] }>(`projects/${pid}/locks`);
    applyLockList(pid, res.locks ?? []);
    return res.locks ?? [];
  } catch {
    return state.locks;
  }
}

export async function acquireNodeLock(nodeId: string): Promise<LockResult> {
  const pid = state.projectId;
  const profileId = state.profileId;
  if (!pid || !profileId) return { ok: true };

  const localForeign = getForeignLock(nodeId);
  if (localForeign) {
    return { ok: false, lock: localForeign, message: lockBlockedMessage(localForeign, profileId) };
  }

  const clientId = getTabClientId();
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  try {
    const res = await api<{ lock: NodeLock | null; locks: NodeLock[] }>(
      `projects/${pid}/locks`,
      sendJson('POST', { nodeId, clientId, device: deviceLabel(ua), userAgent: ua.slice(0, 400) })
    );
    state.held.add(nodeId);
    applyLockList(pid, res.locks ?? []);
    return { ok: true, lock: res.lock ?? undefined };
  } catch (error) {
    if (error instanceof RequestFailure && error.status === 423) {
      const locks = Array.isArray(error.details.locks) ? (error.details.locks as NodeLock[]) : null;
      if (locks) applyLockList(pid, locks);
      const lock = (error.details.lock as NodeLock | undefined) ?? getForeignLock(nodeId) ?? undefined;
      return { ok: false, lock, message: lock ? lockBlockedMessage(lock, profileId) : error.message };
    }
    if (error instanceof RequestFailure && error.status === 403) {
      return { ok: false, message: error.message };
    }
    // Offline fallback: let the user continue drafting locally without blocking the editor.
    return { ok: true };
  }
}

export function releaseNodeLock(nodeId: string) {
  const pid = state.projectId;
  state.held.delete(nodeId);
  if (!pid || !state.profileId) return;
  const clientId = getTabClientId();
  // Optimistically remove our own lock locally for snappy UI.
  state.locks = state.locks.filter((lock) => !(lock.nodeId === nodeId && lock.profileId === state.profileId && lock.clientId === clientId));
  emit();
  void api<{ locks: NodeLock[] }>(`projects/${pid}/locks/${encodeURIComponent(nodeId)}?clientId=${encodeURIComponent(clientId)}`, {
    method: 'DELETE',
  })
    .then((res) => applyLockList(pid, res.locks ?? []))
    .catch(() => {});
}

export function releaseAllHeldLocks(beacon = false) {
  const pid = state.projectId;
  const profileId = state.profileId;
  const hadHeld = state.held.size > 0;
  state.held.clear();
  if (!pid || !profileId || !hadHeld) return;
  const clientId = getTabClientId();
  const url = `/api/board/projects/${pid}/locks/release`;
  const payload = JSON.stringify({ clientId });
  if (beacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const blob = new Blob([payload], { type: 'application/json' });
    navigator.sendBeacon(url, blob);
    return;
  }
  void fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-client-id': clientId },
    body: payload,
    keepalive: true,
    cache: 'no-store',
  }).catch(() => {});
}

export async function renewHeldLocks() {
  const pid = state.projectId;
  if (!pid || !state.profileId || state.held.size === 0) return;
  const clientId = getTabClientId();
  for (const nodeId of [...state.held]) {
    try {
      const res = await api<{ locks: NodeLock[] }>(
        `projects/${pid}/locks`,
        sendJson('POST', { nodeId, clientId })
      );
      applyLockList(pid, res.locks ?? []);
    } catch (error) {
      if (error instanceof RequestFailure && (error.status === 423 || error.status === 404 || error.status === 403)) {
        state.held.delete(nodeId);
        const locks = Array.isArray(error.details.locks) ? (error.details.locks as NodeLock[]) : null;
        if (locks) applyLockList(pid, locks);
      }
    }
  }
}
