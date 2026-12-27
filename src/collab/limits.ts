import type { MindMapDoc, MindNode } from '@/legacy/types/mindmap';

/** Серверные лимиты открытого текста (collab/document.ts): название 120, узел 600, заметка 14000, описание 240, задача 400, задач на узел 200. */
const SERVER_LIMITS = { title: 120, nodeText: 600, note: 14000, meta: 240, task: 400, tasks: 200 } as const;
/** Старая копия может быть длиннее серверных лимитов: обрезаем, чтобы восстановление не упиралось в 400. */
export function fitToServerLimits(doc: MindMapDoc): { doc: MindMapDoc; changed: boolean } {
  let changed = false;
  const cut = (s: string | undefined, max: number) => {
    if (typeof s !== 'string' || s.length <= max) return s;
    changed = true;
    return s.slice(0, max);
  };
  const nodes: Record<string, MindNode> = {};
  for (const [id, n] of Object.entries(doc.nodes)) {
    const tasks = n.tasks && n.tasks.length > SERVER_LIMITS.tasks ? n.tasks.slice(0, SERVER_LIMITS.tasks) : n.tasks;
    if (tasks !== n.tasks) changed = true;
    nodes[id] = {
      ...n,
      text: cut(n.text, SERVER_LIMITS.nodeText) ?? n.text,
      ...(n.note !== undefined ? { note: cut(n.note, SERVER_LIMITS.note) } : {}),
      ...(n.meta !== undefined ? { meta: cut(n.meta, SERVER_LIMITS.meta) } : {}),
      ...(tasks ? { tasks: tasks.map((t) => ({ ...t, text: cut(t.text, SERVER_LIMITS.task) ?? t.text })) } : {}),
    };
  }
  const title = cut(doc.title, SERVER_LIMITS.title) ?? doc.title;
  return { doc: { ...doc, title, nodes }, changed };
}
