/** Сравнение двух версий карты простыми словами. Работает с расшифрованными документами на устройстве. */
import type { MindMapDoc, MindNode } from '@/legacy/types/mindmap';
import { equal } from './merge';

export interface MapChange { kind: 'added' | 'removed' | 'changed'; text: string; details?: string }
const STATUS: Record<string, string> = { none: 'без статуса', todo: 'нужно сделать', in_progress: 'в работе', blocked: 'вопрос', done: 'готово' };
const date = (v?: string) => (v ? v.split('-').reverse().join('.') : 'нет');
const tasks = (n: MindNode) => { const t = n.tasks ?? []; return `${t.filter((x) => x.done).length}/${t.length}`; };

export function compareMaps(before: MindMapDoc, after: MindMapDoc): MapChange[] {
  const out: MapChange[] = [];
  if (before.title !== after.title) out.push({ kind: 'changed', text: 'Название карты', details: `«${before.title}» → «${after.title}»` });
  for (const id of new Set([...Object.keys(before.nodes), ...Object.keys(after.nodes)])) {
    const a = before.nodes[id], b = after.nodes[id];
    if (!a) { out.push({ kind: 'added', text: b.text || 'Без названия' }); continue; }
    if (!b) { out.push({ kind: 'removed', text: a.text || 'Без названия' }); continue; }
    if (equal(a, b)) continue;
    const d: string[] = [];
    if (a.text !== b.text) d.push(`текст: «${a.text}» → «${b.text}»`);
    if (a.status !== b.status) d.push(`статус: ${STATUS[a.status] ?? a.status} → ${STATUS[b.status] ?? b.status}`);
    if (a.dueAt !== b.dueAt) d.push(`срок: ${date(a.dueAt)} → ${date(b.dueAt)}`);
    if (!equal(a.tasks, b.tasks)) d.push(`задачи: ${tasks(a)} → ${tasks(b)}`);
    if ((a.note ?? '') !== (b.note ?? '')) d.push('заметка');
    if (a.parentId !== b.parentId) d.push('перенесён в другую ветку');
    if (!equal(a.attachments, b.attachments)) d.push(`вложения: ${a.attachments?.length ?? 0} → ${b.attachments?.length ?? 0}`);
    if (a.assigneeId !== b.assigneeId) d.push('исполнитель');
    // Список детей меняется сам, когда ветки добавляют и удаляют: отдельно о нём не пишем.
    if (!d.length && equal({ ...a, children: 0, collapsed: 0 }, { ...b, children: 0, collapsed: 0 })) continue;
    out.push({ kind: 'changed', text: b.text || 'Без названия', details: d.join('; ') || 'оформление' });
  }
  if (!equal(before.links, after.links)) out.push({ kind: 'changed', text: 'Связи между ветками', details: `${before.links.length} → ${after.links.length}` });
  if (!equal(before.appearance, after.appearance) || before.layout !== after.layout) out.push({ kind: 'changed', text: 'Оформление карты' });
  return out;
}
