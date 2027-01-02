'use client';

import { diffDocuments, equal } from '@/collab/merge';
import { guardChanges, notifyGuard, quarantineMessage } from '@/collab/send-guard';
import type { MindMapDoc, MindWorkspace } from '@/legacy/types/mindmap';
import type { Directory, Project } from '../protocol';
import { newId } from '../protocol';
import { renameMap } from '../rename';
import { planUnion, type SyncResult } from '../sync-merge';
import { api, createServerMap, RequestFailure, sendJson } from './api';
import { store } from './store';
import { grantMissing, keyStatus, loadKeys } from './keyring';

/**
 * Синхронизация карт аккаунта между устройствами: объединение по id (см. sync-merge.ts).
 *   1. сервер → устройство: карты, которых здесь нет или которые новее;
 *   2. устройство → сервер: карта, которой на сервере не было, сразу получает приватную зашифрованную копию;
 *   3. удаляется только то, что удалено явно: здесь или на сервере (корзина).
 */

const KNOWN_KEY = 'tentacles-known-server-ids';
const DELETED_KEY = 'tentacles-deleted-ids';
/** Метка нужна на время, пока другие вкладки и начатая синхронизация не узнают об удалении. */
const TOMBSTONE_MS = 10 * 60_000;

function readJson<T>(name: string, fallback: T): T {
  try { return (JSON.parse(store.getItem(name) || 'null') ?? fallback) as T; } catch { return fallback; }
}
function writeJson(name: string, value: unknown) {
  try { store.setItem(name, JSON.stringify(value)); } catch { /* места нет: повторим при следующем проходе */ }
}
const knownIds = () => new Set(readJson<string[]>(KNOWN_KEY, []));

/** Карта есть на сервере (открыта, загружена или скачана). Возвращённая из корзины снова разрешена. */
export function markSynced(ids: string[]) {
  const set = knownIds();
  for (const id of ids) set.add(id);
  writeJson(KNOWN_KEY, [...set].slice(-2000));
}
/** Карту удалили сознательно: синхронизация не должна её вернуть. */
export function markDeletedForSync(id: string) {
  const now = Date.now(), map = readJson<Record<string, number>>(DELETED_KEY, {});
  for (const [k, t] of Object.entries(map)) if (now - t > TOMBSTONE_MS) delete map[k];
  map[id] = now;
  writeJson(DELETED_KEY, map);
}
/** Карту вернули из корзины. */
export function unmarkDeleted(id: string) {
  const map = readJson<Record<string, number>>(DELETED_KEY, {});
  delete map[id];
  writeJson(DELETED_KEY, map);
}
/** Выход из аккаунта: убираем с устройства копии, которые есть на сервере. Остальные карты остаются. */
export async function clearSyncedMaps() {
  const ws = readJson<MindWorkspace | null>('tentacles_workspace_v1', null);
  const directory = await api<Directory>('directory');
  if (!ws?.maps || !directory.profile) return;
  const online = new Set(directory.projects.map((p) => p.id));
  const maps = ws.maps.filter((m) => !online.has(m.id) || hasUnsentEdits(m));
  for (const id of online) if (!maps.some((m) => m.id === id)) store.removeItem(`tentacles-shared-base:${id}`);
  writeJson('tentacles_workspace_v1', { ...ws, maps, activeMapId: maps[0]?.id ?? '' });
  // Что не успело уйти на сервер, видно только после входа в этот же аккаунт.
  if (maps.length) store.park(directory.profile.id); else store.removeItem('tentacles_workspace_v1');
  for (const name of ['tentacles_directory_cache_v1', 'tentacles_active_project', 'tentacles_local_backup']) store.removeItem(name);
}

const baseOf = (id: string) => readJson<MindMapDoc | null>(`tentacles-shared-base:${id}`, null);
/** Последняя версия карты, совпадающая с сервером. По ней видно, какие правки ещё не отправлены. */
export const rememberBase = (doc: MindMapDoc) => writeJson(`tentacles-shared-base:${doc.id}`, doc);
export function hasUnsentEdits(doc: MindMapDoc) { const base = baseOf(doc.id); return Boolean(base && diffDocuments(base, doc).length); }
export const wasOnServer = (id: string) => knownIds().has(id);
export const wasDeletedHere = (id: string) => activeTombs().includes(id);
function activeTombs() { const now = Date.now(); return Object.entries(readJson<Record<string, number>>(DELETED_KEY, {})).filter(([, t]) => now - t < TOMBSTONE_MS).map(([id]) => id); }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ключи, привязанные к id карты, переносим, если карта получила новый id. */
function migrateMapKeys(oldId: string, id: string) {
  if (oldId === id) return;
  try {
    for (const name of ['tentacles-style', 'tentacles-offline-draft']) {
      const value = store.getItem(`${name}:${oldId}`);
      if (value !== null) { store.setItem(`${name}:${id}`, value); store.removeItem(`${name}:${oldId}`); }
    }
  } catch { /* только оформление */ }
}

export interface SyncOutcome extends SyncResult<MindMapDoc> {
  uploaded: { oldId: string; id: string; title: string }[];
  /** Почему локальные карты не ушли на сервер (показываем один раз). */
  blocked: string | null;
}

export async function syncAccountMaps(current: MindWorkspace, activeProjectId: string | null, force = false): Promise<SyncOutcome> {
  const outcome: SyncOutcome = { put: [], remove: [], uploaded: [], blocked: null };
  let directory: Directory;
  try { directory = await api<Directory>('directory'); } catch { return outcome; }
  if (!directory.profile) return outcome;

  const plan = planUnion({ local: current.maps, server: directory.projects, trashed: directory.trashedIds ?? [], deleted: activeTombs(), known: knownIds() });
  outcome.remove = plan.remove;

  // Правки, сделанные без связи: дата карты прежняя, но содержимое отличается от последней версии сервера.
  const online = new Set(directory.projects.map((p) => p.id));
  const dirty = current.maps.filter((m) => online.has(m.id) && !plan.download.includes(m.id) && !plan.remove.includes(m.id) && hasUnsentEdits(m)).map((m) => m.id);
  for (const id of [...plan.download, ...dirty]) {
    if (id === activeProjectId) continue; // открытую карту ведёт живая синхронизация
    const local = current.maps.find((m) => m.id === id) ?? null;
    let server: MindMapDoc;
    try { server = (await api<Project>(`projects/${id}`)).document; } catch { continue; }
    if (local) {
      const base = baseOf(id);
      const mineRaw = base ? diffDocuments(base, local) : Date.parse(local.updatedAt) > Date.parse(server.updatedAt) ? diffDocuments(server, local) : [];
      const guard = guardChanges(mineRaw);
      if (guard.quarantined.length) notifyGuard(quarantineMessage(guard.quarantined));
      const mine = guard.send;
      if (mine.length) {
        try { server = (await api<Project>(`projects/${id}`, sendJson('PATCH', { operationId: newId(), label: 'Правки с другого устройства', changes: mine }))).document; }
        catch (e) {
          if (!(e instanceof RequestFailure) || e.status === 0 || e.status >= 500 || e.status === 423) continue;
          if (e.status === 409) {
            // Одно и то же поле изменили в двух местах. Свою версию не выбрасываем: она остаётся отдельной картой.
            outcome.put.push({ baseline: null, doc: renameMap({ ...local, id: newId() }, `${local.title.slice(0, 92)} (копия с этого устройства)`) });
          }
        }
      }
    }
    rememberBase(server);
    if (!local || !equal(local, server)) outcome.put.push({ baseline: local, doc: server });
  }

  const upload = force ? [...plan.upload, ...plan.orphan] : plan.upload;
  if (upload.length) {
    await loadKeys().catch(() => {});
    for (const id of upload) {
      const local = current.maps.find((m) => m.id === id)!;
      const known = plan.orphan.includes(id);
      let doc = UUID.test(id) && !known ? local : { ...local, id: newId() };
      try {
        let made: Project;
        try { made = await createServerMap(doc); }
        catch (e) {
          if (!(e instanceof RequestFailure && e.details.code === 'id_taken')) throw e;
          doc = { ...local, id: newId() };
          made = await createServerMap(doc);
        }
        migrateMapKeys(id, doc.id);
        markSynced([doc.id]);
        rememberBase(made.document);
        outcome.put.push({ baseline: local, doc: { ...made.document, appearance: local.appearance } });
        outcome.uploaded.push({ oldId: id, id: doc.id, title: local.title });
      } catch (e) {
        if (e instanceof RequestFailure && [401, 403].includes(e.status)) break;
        outcome.blocked = e instanceof Error ? e.message : 'Не удалось отправить карту на сервер.';
      }
    }
  }
  markSynced(directory.projects.map((p) => p.id));
  // Участники, которые вошли по письму или создали ключи позже, получают ключ карты от владельца.
  if (keyStatus() === 'unlocked') for (const p of directory.projects) if (p.role === 'owner' && p.keyVersion && (p.memberCount ?? 1) > 1) await grantMissing(p.id).catch(() => {});
  return outcome;
}
