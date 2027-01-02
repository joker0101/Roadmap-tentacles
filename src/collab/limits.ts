import type { MindMapDoc, MindNode } from '@/legacy/types/mindmap';

/** Серверные лимиты открытого текста (collab/document.ts): название 120, узел 600, заметка 14000, описание 240, задача 400, задач на узел 200. */
export const SERVER_LIMITS = { title: 120, nodeText: 600, note: 14000, meta: 240, task: 400, tasks: 200 } as const;

/** Обрезает поля узла до серверных лимитов. Возвращает тот же объект, если ничего не менялось. */
export function fitNodeToServerLimits(n: MindNode): { node: MindNode; changed: boolean } {
  let changed = false;
  const cut = (s: string | undefined, max: number) => {
    if (typeof s !== 'string' || s.length <= max) return s;
    changed = true;
    return s.slice(0, max);
  };
  const tasks = n.tasks && n.tasks.length > SERVER_LIMITS.tasks ? n.tasks.slice(0, SERVER_LIMITS.tasks) : n.tasks;
  if (tasks !== n.tasks) changed = true;
  const text = cut(n.text, SERVER_LIMITS.nodeText) ?? n.text;
  const note = n.note !== undefined ? cut(n.note, SERVER_LIMITS.note) : undefined;
  const meta = n.meta !== undefined ? cut(n.meta, SERVER_LIMITS.meta) : undefined;
  const fittedTasks = tasks ? tasks.map((t) => ({ ...t, text: cut(t.text, SERVER_LIMITS.task) ?? t.text })) : undefined;
  if (!changed) return { node: n, changed };
  return {
    node: {
      ...n,
      text,
      ...(n.note !== undefined ? { note } : {}),
      ...(n.meta !== undefined ? { meta } : {}),
      ...(fittedTasks ? { tasks: fittedTasks } : {}),
    },
    changed,
  };
}

/** Старая копия может быть длиннее серверных лимитов: обрезаем, чтобы восстановление не упиралось в 400. */
export function fitToServerLimits(doc: MindMapDoc): { doc: MindMapDoc; changed: boolean } {
  let changed = false;
  const nodes: Record<string, MindNode> = {};
  for (const [id, n] of Object.entries(doc.nodes)) {
    const fitted = fitNodeToServerLimits(n);
    if (fitted.changed) changed = true;
    nodes[id] = fitted.node;
  }
  const title = typeof doc.title === 'string' && doc.title.length > SERVER_LIMITS.title ? doc.title.slice(0, SERVER_LIMITS.title) : doc.title;
  if (title !== doc.title) changed = true;
  return { doc: { ...doc, title, nodes }, changed };
}
