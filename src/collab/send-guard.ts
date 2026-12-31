/**
 * Страж отправки (8.2.6, §1). Каждое изменение проверяется той же mutationSchema, что и на сервере,
 * ДО отправки. Непроходящее правило не блокирует остальные: правка уходит в карантин, человек видит тост.
 * Карантин помнит содержимое правки: пока оно не изменилось, та же правка не повторяется каждый проход.
 */
import { mutationSchema } from './document';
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

/** Проверяет и разбирает набор правок. Нарушения обрезки узла здесь не лечатся: их делает fitDocumentForServer. */
export function guardChanges(changes: Delta[]): GuardResult {
  const stored = load();
  let dirty = false;
  const send: Delta[] = [];
  const quarantined: GuardResult['quarantined'] = [];
  for (const change of changes) {
    const path = pathOf(change);
    const afterHash = hash(JSON.stringify(change.after ?? null));
    if (stored[path] === afterHash) continue; // та же отложенная правка: ждём, пока человек её поменяет
    const probe = { operationId: PROBE_ID, label: 'проверка', changes: [{ ...change, before: probeValue(change.scope, change.before), after: probeValue(change.scope, change.after) }] };
    const result = mutationSchema.safeParse(JSON.parse(JSON.stringify(probe)));
    if (!result.success) {
      const why = result.error.issues[0]?.message ?? '';
      stored[path] = afterHash; dirty = true;
      const field = /: (before|after|повтор|неизвестный ключ)\)/.exec(why)?.[1] ?? 'значение';
      quarantined.push({ path, reason: `${field === 'after' ? 'новое значение' : field === 'before' ? 'прежнее значение' : field} не проходит проверку сервера` });
      continue;
    }
    if (stored[path] !== undefined) { delete stored[path]; dirty = true; }
    send.push(change);
  }
  if (dirty) save(stored);
  const deferred = Math.max(0, send.length - MAX_CHANGES_PER_REQUEST);
  return { send: send.slice(0, MAX_CHANGES_PER_REQUEST), quarantined, deferred };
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
