/**
 * Страж отправки (8.2.6, §1). Каждое изменение проверяется той же mutationSchema, что и на сервере,
 * ДО отправки. Непроходящее правило не блокирует остальные: правка уходит в карантин, человек видит тост.
 * Карантин помнит содержимое правки: пока оно не изменилось, та же правка не повторяется каждый проход.
 */
import { docSchema, mutationSchema } from './document';
import type { Delta } from './protocol';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import { applyChanges, diffDocuments } from './merge';

/** Лимит числа правок в одном запросе (сервер принимает до 910). */
export const MAX_CHANGES_PER_REQUEST = 900;
const PROBE_ID = '00000000-0000-4000-8000-000000000001';
const STORE = 'tentacles-quarantine';

type Stored = Record<string, number>;
const hash = (text: string) => { let h = 5381; for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0; return h * 1000 + Math.min(999, text.length % 1000); };
const pathOf = (c: Pick<Delta, 'scope' | 'key'>) => `${c.scope}:${c.key}`;

function load(): Stored {
  try { return JSON.parse(localStorage.getItem(STORE) || '{}') as Stored; } catch { return {}; }
}
function save(value: Stored) {
  try { localStorage.setItem(STORE, JSON.stringify(value)); } catch { /* места нет: карантин живёт до перезагрузки */ }
}

/** Внешние вложения: до отправки dataUrl становится адресом файла, проверяем уже адрес. */
function probeValue(scope: 'map' | 'node', value: unknown): unknown {
  if (scope !== 'node' || !value || typeof value !== 'object') return value;
  const node = value as { attachments?: { dataUrl: string }[] };
  if (!node.attachments?.length) return value;
  return { ...node, attachments: node.attachments.map((a) => (a.dataUrl.startsWith('data:') ? { ...a, dataUrl: `/projects/${PROBE_ID}/files/x` } : a)) };
}

export interface GuardResult {
  /** Правки для отправки сейчас (не больше MAX_CHANGES_PER_REQUEST). */
  send: Delta[];
  /** Правки, которые сервер не примет и которые отложены в карантин. */
  quarantined: { path: string; reason: string }[];
  /** Сколько правок осталось на следующий проход из-за лимита пакета. */
  deferred: number;
}

/**
 * Структура карты (8.2.6 §1): итоговый документ целиком должен пройти docSchema до отправки.
 * Если правки по отдельности корректны, но вместе ломают ветви (например, родитель ссылается на новый узел,
 * который отброшен карантином), отправлять нельзя: сервер ответил бы конфликтом. Убираем правки узлов,
 * которые ломают структуру, и проверяем снова. Итоговый критерий — тот же docSchema, что у сервера.
 */
function structureHolds(base: MindMapDoc, changes: Delta[]): { ok: boolean; doc: MindMapDoc } {
  let doc: MindMapDoc;
  try { doc = applyChanges(base, changes); } catch { return { ok: false, doc: base }; }
  return { ok: docSchema.safeParse(doc).success, doc };
}

/**
 * Что ломает структуру итоговой карты. missing — у узла есть ссылки на детей, которых нет (их правку отбросили):
 * такие ссылки чинятся — ребёнка убираем из списка, остальные правки уходят. nodes — узлы вне обхода,
 * с циклом, глубже 55 или с дублями вложений: их правки отбрасываются.
 */
function structureCulprits(doc: MindMapDoc): { missing: Map<string, Set<string>>; nodes: Set<string>; links: boolean } {
  const missing = new Map<string, Set<string>>();
  const nodes = new Set<string>();
  for (const [id, n] of Object.entries(doc.nodes)) {
    const gone = n.children.filter((c) => !doc.nodes[c]);
    if (gone.length) missing.set(id, new Set(gone));
    if (n.id !== id) nodes.add(id);
    const att = n.attachments ?? [];
    if (new Set(att.map((a) => a.id)).size !== att.length) nodes.add(id);
  }
  // Обход как в docSchema: от корня и центров; узел вне обхода, цикл или глубже 55 — виновник.
  const seen = new Set<string>();
  const walk = (id: string, parent: string | null, depth: number): void => {
    const n = doc.nodes[id];
    if (!n) return;
    if (depth > 55 || n.parentId !== parent || seen.has(id)) { nodes.add(id); return; }
    seen.add(id);
    for (const c of n.children) if (doc.nodes[c]) walk(c, id, depth + 1);
  };
  for (const r of [doc.rootId, ...(doc.centers ?? [])]) walk(r, null, 0);
  for (const id of Object.keys(doc.nodes)) if (!seen.has(id)) nodes.add(id);
  const links = new Set(doc.links.map((l) => l.id)).size !== doc.links.length
    || doc.links.some((l) => l.fromId === l.toId || !doc.nodes[l.fromId] || !doc.nodes[l.toId]);
  return { missing, nodes, links };
}

/** Убирает из пакета правки, которые ломают структуру, пока итоговая карта не пройдёт проверку. Пусто — значит пакет не отправляем. */
function structureFilter(base: MindMapDoc, changes: Delta[], quarantined: GuardResult['quarantined']): Delta[] {
  let current = changes;
  for (let round = 0; round < 60; round += 1) {
    const { ok, doc } = structureHolds(base, current);
    if (ok) return current;
    const { missing, nodes, links } = structureCulprits(doc);
    let repaired = false;
    // Починка: родитель без отброшенного ребёнка — его правка уходит с очищенным списком детей.
    current = current.map((c) => {
      const gone = c.scope === 'node' ? missing.get(c.key) : undefined;
      if (!gone || !c.after || typeof c.after !== 'object') return c;
      const node = c.after as { children?: string[] };
      const kids = (node.children ?? []).filter((id) => !gone.has(id));
      if (kids.length === (node.children ?? []).length) return c;
      repaired = true;
      return { ...c, after: { ...node, children: kids } };
    });
    if (repaired) continue;
    const drop = new Set<string>();
    for (const c of current) {
      if (c.scope === 'node' && nodes.has(c.key)) drop.add(pathOf(c));
      if (c.scope === 'map' && c.key === 'links' && links) drop.add(pathOf(c));
    }
    if (!drop.size) break;
    current = current.filter((c) => {
      if (!drop.has(pathOf(c))) return true;
      quarantined.push({ path: pathOf(c), reason: 'нарушает структуру ветвей' });
      return false;
    });
  }
  if (structureHolds(base, current).ok) return current;
  // Виновника не нашли: ничего из пакета не отправляем, чтобы не слать частичную карту.
  for (const c of current) quarantined.push({ path: pathOf(c), reason: 'итоговая карта не проходит проверку структуры' });
  return [];
}

/** Проверяет и разбирает набор правок. Нарушения обрезки узла здесь не лечатся: их делает fitDocumentForServer.
 *  base (8.2.6 §1): если задана, итоговый документ проверяется целиком до отправки. */
export function guardChanges(changes: Delta[], base?: MindMapDoc): GuardResult {
  const stored = load();
  let dirty = false;
  const send: Delta[] = [];
  const quarantined: GuardResult['quarantined'] = [];
  for (const change of changes) {
    const path = pathOf(change);
    const afterHash = hash(JSON.stringify(change.after ?? null));
    if (stored[path] === afterHash) continue; // та же отложенная правка: ждём, пока человек её поменяет
    const probeWith = (c: Delta) => mutationSchema.safeParse(JSON.parse(JSON.stringify({ operationId: PROBE_ID, label: 'проверка', changes: [{ ...c, before: probeValue(c.scope, c.before), after: probeValue(c.scope, c.after) }] })));
    let effective = change;
    let result = probeWith(effective);
    // Прежнее значение (before) — служебное: у старых карт в нём бывают пустые ключи (null), которых схема не принимает.
    // Если после нормализации before проходит, а after валиден — отправляем с очищенным before, а не карантиним навсегда.
    if (!result.success && change.scope === 'map' && change.key === 'appearance' && change.before && typeof change.before === 'object') {
      const cleaned = Object.fromEntries(Object.entries(change.before as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined));
      const retry = probeWith({ ...change, before: cleaned });
      if (retry.success) { effective = { ...change, before: cleaned }; result = retry; }
    }
    if (!result.success) {
      const why = result.error.issues[0]?.message ?? '';
      stored[path] = afterHash; dirty = true;
      const field = /: (before|after|повтор|неизвестный ключ)\)/.exec(why)?.[1] ?? 'значение';
      quarantined.push({ path, reason: `${field === 'after' ? 'новое значение' : field === 'before' ? 'прежнее значение' : field} не проходит проверку сервера` });
      continue;
    }
    if (stored[path] !== undefined) { delete stored[path]; dirty = true; }
    send.push(effective);
  }
  if (dirty) save(stored);
  const checked = base ? structureFilter(base, send, quarantined) : send;
  const deferred = Math.max(0, checked.length - MAX_CHANGES_PER_REQUEST);
  return { send: checked.slice(0, MAX_CHANGES_PER_REQUEST), quarantined, deferred };
}

/** Текст тоста для карантина: что не ушло и что делать. Без содержимого текста — только путь и причина. */
export function quarantineMessage(items: GuardResult['quarantined']): string {
  const first = items[0];
  return `Правка не отправлена (${items.length}): ${first.path} — ${first.reason}. Остальные правки сохранены и отправлены.`;
}

export function notifyGuard(message: string, tone: 'info' | 'error' = 'error') {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('tentacles:notice', { detail: { message, tone } }));
}

/**
 * Карта после ответа сервера на частичную отправку (8.2.6 §1).
 * leftover=true: часть правок не ушла (карантин или остаток сверх лимита) — берём разницу от базы отправки,
 * чтобы неотправленное не пропало. Иначе — только правки, сделанные во время запроса (прежнее поведение).
 */
export function mergeAfterSend(saved: MindMapDoc, sentBase: MindMapDoc, current: MindMapDoc, now: MindMapDoc, leftover: boolean): MindMapDoc {
  return applyChanges(saved, leftover ? diffDocuments(sentBase, now) : diffDocuments(current, now));
}
