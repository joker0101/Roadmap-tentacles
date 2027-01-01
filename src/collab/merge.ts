import type { MindMapDoc } from '@/legacy/types/mindmap';
import { MAP_KEYS, type Delta } from './protocol';

type Obj = Record<string, unknown>;
const object = (v: unknown): v is Obj => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const valueAt = (obj: Obj, key: string) => Object.hasOwn(obj, key) ? obj[key] : undefined;
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (object(a) && object(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => equal(valueAt(a, key), valueAt(b, key)));
  }
  return false;
}

const json = (value: unknown): unknown => value === undefined ? null : JSON.parse(JSON.stringify(value));
const backgroundOf = (doc: MindMapDoc) => doc.appearance?.background ?? 'dots';
// 8.2.7 §3: шевеление ветвей — общие поля карты (синхронизируются, как фон).
const SWAY_KEYS = ['branchSwaySpeed', 'branchSwayAmp', 'branchSwayAlways'] as const;
const swayOf = (doc: MindMapDoc) => Object.fromEntries(SWAY_KEYS.map((k) => [k, doc.appearance?.[k] ?? null]));
export function diffDocuments(before: MindMapDoc, after: MindMapDoc): Delta[] {
  const diff: Delta[] = [];
  for (const key of MAP_KEYS) if (!equal(before[key], after[key])) diff.push({ scope: 'map', key, before: json(before[key]), after: json(after[key]) });
  // Из оформления общий только фон: стиль и палитра у каждого свои.
  if (backgroundOf(before) !== backgroundOf(after)) diff.push({ scope: 'map', key: 'appearance', before: { background: backgroundOf(before) }, after: { background: backgroundOf(after) } });
  if (!equal(swayOf(before), swayOf(after))) diff.push({ scope: 'map', key: 'appearance', before: swayOf(before), after: swayOf(after) });
  for (const key of new Set([...Object.keys(before.nodes), ...Object.keys(after.nodes)])) {
    if (!equal(before.nodes[key], after.nodes[key])) diff.push({ scope: 'node', key, before: json(before.nodes[key]), after: json(after.nodes[key]) });
  }
  return diff;
}

export class MergeConflict extends Error {}
const fail = (): never => { throw new MergeConflict('Этот элемент уже изменил другой участник.'); };
const itemKey = (v: unknown): string | null => typeof v === 'string' ? v : object(v) && typeof v.id === 'string' ? v.id : null;

function mergeList(base: unknown[], mine: unknown[], server: unknown[]): unknown[] {
  const indexes = [base, mine, server].map((list) => {
    const m = new Map<string, unknown>();
    for (const item of list) { const id = itemKey(item); if (id === null || m.has(id)) return fail(); m.set(id, item); }
    return m;
  });
  const [b, m, s] = indexes;
  const merged = new Map<string, unknown>();
  for (const id of new Set([...b.keys(), ...m.keys(), ...s.keys()])) {
    const result = mergeValue(b.get(id), m.get(id), s.get(id), id);
    if (result !== undefined) merged.set(id, result);
  }
  // Concurrent reorder of the same survivors is rejected. Independently inserted
  // siblings keep their nearest surviving anchor; neither new child is lost.
  const baseOrder = [...b.keys()].filter((id) => m.has(id) && s.has(id) && merged.has(id));
  const shared = new Set(baseOrder);
  const myOrder = [...m.keys()].filter((id) => shared.has(id));
  const serverOrder = [...s.keys()].filter((id) => shared.has(id));
  const myReorder = !equal(baseOrder, myOrder), serverReorder = !equal(baseOrder, serverOrder);
  if (myReorder && serverReorder && !equal(myOrder, serverOrder)) return fail();
  const order = [...(myReorder ? myOrder : serverOrder)];
  for (const index of [s, m]) {
    let prev: string | undefined;
    for (const id of index.keys()) {
      if (!merged.has(id)) continue;
      if (!order.includes(id)) order.splice(prev === undefined ? 0 : order.indexOf(prev) + 1, 0, id);
      prev = id;
    }
  }
  return order.map((id) => merged.get(id));
}

function mergeValue(base: unknown, mine: unknown, server: unknown, field: string): unknown {
  if (equal(base, mine)) return server;
  if (equal(server, base) || equal(mine, server)) return mine;
  if (['children', 'centers', 'links', 'attachments', 'tasks'].includes(field) && Array.isArray(mine) && Array.isArray(server) && (base === undefined || Array.isArray(base))) {
    return mergeList(base ?? [], mine, server);
  }
  if (field !== 'offset' && object(mine) && object(server) && (object(base) || (field === 'appearance' && base === undefined))) {
    const b = object(base) ? base : {};
    return Object.fromEntries([...new Set([...Object.keys(b), ...Object.keys(mine), ...Object.keys(server)])].flatMap((key) => {
      const value = mergeValue(valueAt(b, key), valueAt(mine, key), valueAt(server, key), key);
      return value === undefined ? [] : [[key, value]];
    }));
  }
  return fail();
}

export function applyChanges(doc: MindMapDoc, changes: Delta[]): MindMapDoc {
  const next = { ...doc, nodes: { ...doc.nodes } };
  for (const { scope, key, before, after } of changes) {
    // Фон выбирают из списка: побеждает последний выбор, конфликта быть не может.
    if (scope === 'map' && key === 'appearance') {
      if (object(after) && typeof after.background === 'string') next.appearance = { ...next.appearance, background: after.background } as MindMapDoc['appearance'];
      if (object(after) && SWAY_KEYS.some((k) => after[k] !== undefined && after[k] !== null)) {
        const sway: Obj = {};
        for (const k of SWAY_KEYS) if (after[k] !== undefined && after[k] !== null) sway[k] = after[k];
        next.appearance = { ...next.appearance, ...sway } as MindMapDoc['appearance'];
      }
      continue;
    }
    const target = (scope === 'node' ? next.nodes : next) as Obj;
    const value = mergeValue(before ?? undefined, after ?? undefined, valueAt(target, key), key);
    if (value === undefined) delete target[key]; else target[key] = value;
  }
  return next;
}

/**
 * Переносит на новую версию сервера правки, сделанные, пока она загружалась: mine относительно baseline.
 * Если то же поле изменил кто-то ещё, остаётся правка пользователя: чужая сохраняется в истории версий, а его больше нигде нет.
 */
export function rebase(doc: MindMapDoc, baseline: MindMapDoc, mine: MindMapDoc): MindMapDoc {
  let next = doc;
  for (const change of diffDocuments(baseline, mine)) {
    try { next = applyChanges(next, [change]); }
    catch (e) {
      if (!(e instanceof MergeConflict)) throw e;
      const { scope, key } = change, now = (scope === 'node' ? next.nodes : next) as unknown as Obj;
      next = applyChanges(next, [{ ...change, before: json(valueAt(now, key)) }]);
    }
  }
  return next;
}
