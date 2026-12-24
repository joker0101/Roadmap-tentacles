/**
 * Объединение локального кэша и списка карт сервера (без React, сети и localStorage).
 * Правило одно: карта исчезает с устройства только по явному доказательству удаления —
 * пользователь удалил её здесь или сервер сообщил, что она в корзине. Всё остальное сохраняется.
 */
export interface MapStamp { id: string; updatedAt: string }
export interface UnionInput {
  local: MapStamp[];
  server: MapStamp[];
  /** id карт, которые сервер явно назвал удалёнными. */
  trashed: Iterable<string>;
  /** id карт, удалённых на этом устройстве. */
  deleted: Iterable<string>;
  /** id карт, которые когда-либо были на сервере. */
  known: Iterable<string>;
}
export interface UnionPlan {
  /** Есть только здесь и на сервере никогда не были: загрузить приватными. */
  upload: string[];
  /** Есть на сервере, здесь нет или устарели. */
  download: string[];
  /** Удалены явно. */
  remove: string[];
  /** Были на сервере, теперь их там нет, но удаление не подтверждено: оставить и не загружать без команды. */
  orphan: string[];
}

export function planUnion(input: UnionInput): UnionPlan {
  const server = new Map(input.server.map((m) => [m.id, m]));
  const local = new Map(input.local.map((m) => [m.id, m]));
  const trashed = new Set(input.trashed), deleted = new Set(input.deleted), known = new Set(input.known);
  const plan: UnionPlan = { upload: [], download: [], remove: [], orphan: [] };
  for (const id of local.keys()) {
    if (deleted.has(id) || (trashed.has(id) && !server.has(id))) plan.remove.push(id);
    else if (!server.has(id)) (known.has(id) ? plan.orphan : plan.upload).push(id);
  }
  for (const [id, m] of server) if (!deleted.has(id) && local.get(id)?.updatedAt !== m.updatedAt) plan.download.push(id);
  return plan;
}

export interface SyncResult<T extends { id: string }> {
  /** baseline — локальный объект, с которым сравнивали; doc — что должно быть вместо него. */
  put: { baseline: T | null; doc: T }[];
  remove: string[];
}
/**
 * Применяет результат к ТЕКУЩЕМУ состоянию, а не к снимку начала синхронизации.
 * Если карту успели изменить, правка пользователя остаётся: rebase переносит её на новую версию сервера.
 */
export function applySync<T extends { id: string }, W extends { maps: T[]; activeMapId: string }>(current: W, result: SyncResult<T>, rebase?: (doc: T, baseline: T, mine: T) => T): W {
  const remove = new Set(result.remove);
  let maps = current.maps.filter((m) => !remove.has(m.id));
  let active = current.activeMapId;
  for (const { baseline, doc } of result.put) {
    const targetId = baseline?.id ?? doc.id;
    const i = maps.findIndex((m) => m.id === targetId);
    if (i >= 0) {
      if (maps[i] === baseline) maps = maps.map((m, k) => (k === i ? doc : m));
      else if (targetId !== doc.id) maps = maps.map((m, k) => (k === i ? { ...m, id: doc.id } : m)); // новый id, но правки пользователя
      else if (baseline && rebase) maps = maps.map((m, k) => (k === i ? rebase(doc, baseline, m) : m));
      if (active === targetId) active = doc.id;
    }
    else if (!baseline && !maps.some((m) => m.id === doc.id)) maps = [...maps, doc];
  }
  if (maps.length === current.maps.length && maps.every((m, i) => m === current.maps[i])) return current;
  const activeMapId = maps.some((m) => m.id === active) ? active : maps[0]?.id ?? '';
  return { ...current, maps, activeMapId };
}
