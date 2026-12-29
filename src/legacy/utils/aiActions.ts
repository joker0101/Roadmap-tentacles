/**
 * 8.2.4: применение действий ИИ и дерева задач к карте. Чистые функции: узлы создаются тем же кодом, что и вручную.
 * Задача ИИ — всегда дочерний узел. Пункты чеклиста узла (node.tasks) ИИ не создаёт.
 */
import type { AiAction } from '../../collab/ai-actions';
import type { TaskTreeItem } from '../../collab/ai-actions';
import { type MindMapDoc, type MindNode } from '../types/mindmap';
import { addChildNode, canAddChild } from './mindOps';

/** Верхняя граница узлов за одно действие: защита от лишнего объёма ответа модели. */
export const AI_NODES_PER_ACTION = 200;

export interface TreeApply { map: MindMapDoc; added: number; cut: number }

const countOf = (items: TaskTreeItem[]): number => items.reduce((n, i) => n + 1 + countOf(i.children), 0);

/** Добавляет дерево задач под родителем. cut — сколько узлов не создано из-за предела глубины или лимита. */
export function addTreeNodes(map: MindMapDoc, parentId: string, items: TaskTreeItem[]): TreeApply {
  let next = map, added = 0, cut = 0;
  const put = (parent: string, list: TaskTreeItem[]) => {
    for (const item of list) {
      if (added >= AI_NODES_PER_ACTION || !canAddChild(next.nodes, parent)) { cut += countOf([item]); continue; }
      const made = addChildNode(next, parent, { text: item.text });
      next = made.map;
      added += 1;
      put(made.newId, item.children);
    }
  };
  put(parentId, items);
  return { map: next, added, cut };
}

export interface ActionResult {
  map: MindMapDoc;
  /** Строки отчёта для пользователя: что сделано и что пропущено. */
  log: string[];
  /** Открыть календарь. */
  calendar: boolean;
  /** Проекты «с нуля» — создаёт вызывающая сторона (нужен отдельный запрос к ИИ). */
  projects: Array<{ name: string; description: string }>;
}

const label = (node: MindNode | undefined) => (node?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'без названия';

/**
 * Применяет действия по порядку. canEdit — проверка прав и блокировок узла (как ensureUnlocked в App).
 * Ссылка на несуществующий узел пропускается с отчётом: модель могла ошибиться в id.
 */
export function applyAiActions(map: MindMapDoc, actions: AiAction[], selectedId: string | null, canEdit: (id: string) => boolean): ActionResult {
  let next = map;
  const log: string[] = [], projects: ActionResult['projects'] = [];
  let calendar = false;
  const exists = (id?: string | null) => (id && next.nodes[id] ? id : null);
  const touch = (id: string, patch: Partial<MindNode>) => {
    next = { ...next, nodes: { ...next.nodes, [id]: { ...next.nodes[id], ...patch } }, updatedAt: new Date().toISOString() };
  };

  for (const a of actions) {
    switch (a.type) {
      case 'create_task':
      case 'create_subtask':
      case 'add_subtasks': {
        // create_task без родителя — в выбранный узел, а без выбора — в центр карты.
        const parent = a.type === 'create_task' && !a.parentId ? (exists(selectedId) ?? next.rootId) : exists(a.parentId);
        if (!parent) { log.push('Узел для добавления не найден — пропущено'); break; }
        if (!canEdit(parent)) { log.push(`Узел «${label(next.nodes[parent])}» нельзя изменить`); break; }
        const texts = a.type === 'add_subtasks' ? a.texts : [a.text];
        const r = addTreeNodes(next, parent, texts.map((text) => ({ text, children: [] })));
        next = r.map;
        const what = a.type === 'create_task' ? 'задач' : 'подзадач';
        log.push(r.added ? `Добавлено ${what}: ${r.added} → «${label(next.nodes[parent])}»` : `Не добавлено: достигнут предел глубины`);
        if (r.cut && r.added) log.push(`Не добавлено по пределу глубины: ${r.cut}`);
        break;
      }
      case 'rename': {
        const id = exists(a.nodeId);
        if (!id) { log.push('Узел для переименования не найден — пропущено'); break; }
        if (!canEdit(id)) { log.push(`Узел «${label(next.nodes[id])}» нельзя изменить`); break; }
        touch(id, { text: a.text });
        log.push(`Переименовано: «${a.text.slice(0, 40)}»`);
        break;
      }
      case 'set_status': {
        const id = exists(a.nodeId);
        if (!id) { log.push('Узел для статуса не найден — пропущено'); break; }
        if (!canEdit(id)) { log.push(`Узел «${label(next.nodes[id])}» нельзя изменить`); break; }
        touch(id, { status: a.status });
        log.push(`Статус «${label(next.nodes[id])}» изменён`);
        break;
      }
      case 'set_due': {
        const id = exists(a.nodeId);
        if (!id) { log.push('Узел для срока не найден — пропущено'); break; }
        if (!canEdit(id)) { log.push(`Узел «${label(next.nodes[id])}» нельзя изменить`); break; }
        touch(id, { dueAt: a.date ?? undefined });
        log.push(a.date ? `Срок «${label(next.nodes[id])}»: ${a.date}` : `Срок «${label(next.nodes[id])}» снят`);
        break;
      }
      case 'open_calendar':
        calendar = true;
        log.push('Открыт календарь');
        break;
      case 'create_project':
        projects.push({ name: a.name, description: a.description });
        break;
    }
  }
  return { map: next, log, calendar, projects };
}
