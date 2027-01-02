/**
 * 8.2.4 / 8.2.6 §2: применение действий ИИ и дерева задач к карте. Чистые функции: узлы создаются тем же кодом, что и вручную.
 * Задача ИИ — всегда дочерний узел. Пункты чеклиста узла (node.tasks) ИИ не создаёт.
 * Все действия одного ответа — одна правка карты (один Ctrl+Z): результат возвращается целиком, записывает его вызывающая сторона.
 */
import type { AiAction, AddScope, TaskTreeItem } from '../../collab/ai-actions';
import { AI_BULK_NODES } from '../../collab/ai-actions';
import { type MindMapDoc, type MindNode, MAX_DEPTH, uid } from '../types/mindmap';
import { addChildNode, canAddChild, deleteNodeSubtree, getNodeDepth, isDescendant } from './mindOps';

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
  /** Экраны, которые открыть после ответа: диаграмма, сроки, стартовый экран. */
  views: Array<'gantt' | 'deadlines' | 'home'>;
  /** Проекты «с нуля» — создаёт вызывающая сторона (нужен отдельный запрос к ИИ). */
  projects: Array<{ name: string; description: string }>;
}

export interface ActionOptions {
  /** Узлы, выделенные Ctrl-выделением (для scope «selected»). */
  selectedIds?: string[];
  /** Удаление разрешено только если пользователь прямо попросил удалить в этом сообщении. */
  allowDelete?: boolean;
}

const label = (node: MindNode | undefined) => (node?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'без названия';

/** Все потомки узла (без него самого), в порядке обхода. */
function descendantsOf(nodes: Record<string, MindNode>, id: string): string[] {
  const out: string[] = [];
  const walk = (x: string) => { for (const c of nodes[x]?.children ?? []) if (nodes[c] && !out.includes(c)) { out.push(c); walk(c); } };
  walk(id);
  return out;
}

/** Максимальная глубина поддерева относительно его корня (0 — лист). */
const relHeight = (nodes: Record<string, MindNode>, id: string): number => {
  const kids = (nodes[id]?.children ?? []).filter((c) => nodes[c]);
  return kids.length ? 1 + Math.max(...kids.map((c) => relHeight(nodes, c))) : 0;
};

/**
 * Применяет действия по порядку. canEdit — проверка прав и блокировок узла (как ensureUnlocked в App).
 * Ссылка на несуществующий узел пропускается с отчётом: модель могла ошибиться в id.
 */
export function applyAiActions(map: MindMapDoc, actions: AiAction[], selectedId: string | null, canEdit: (id: string) => boolean, options: ActionOptions = {}): ActionResult {
  let next = map;
  const log: string[] = [], projects: ActionResult['projects'] = [], views: ActionResult['views'] = [];
  let calendar = false;
  const exists = (id?: string | null) => (id && next.nodes[id] ? id : null);
  const touch = (id: string, patch: Partial<MindNode>) => {
    next = { ...next, nodes: { ...next.nodes, [id]: { ...next.nodes[id], ...patch } }, updatedAt: new Date().toISOString() };
  };
  const selected = (options.selectedIds ?? []).filter((id) => next.nodes[id]);
  const isCenter = (id: string) => id === next.rootId || (next.centers ?? []).includes(id);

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
      case 'add_child_to_each': {
        // 8.2.6 §2: один новый ребёнок каждому узлу области. Глубина не выше MAX_DEPTH, общий предел — AI_BULK_NODES.
        let targets: string[] = [];
        if (a.scope === 'children' || a.scope === 'descendants') {
          const base = exists(a.nodeId);
          if (!base) { log.push('Узел для области не найден — пропущено'); break; }
          targets = a.scope === 'children' ? next.nodes[base].children.filter((c) => next.nodes[c]) : descendantsOf(next.nodes, base);
        } else if (a.scope === 'selected') {
          if (!selected.length) { log.push('Выделенных узлов нет — пропущено'); break; }
          targets = selected;
        } else {
          targets = Object.keys(next.nodes).filter((id) => !isCenter(id));
        }
        const scopeName = a.scope === 'children' ? 'подзадач' : a.scope === 'descendants' ? 'узлов поддерева' : a.scope === 'selected' ? 'выделенных' : 'узлов карты';
        let added = 0, depthCut = 0, lockCut = 0, limitCut = 0;
        for (const id of targets) {
          if (added >= AI_BULK_NODES) { limitCut += 1; continue; }
          if (!canAddChild(next.nodes, id)) { depthCut += 1; continue; }
          if (!canEdit(id)) { lockCut += 1; continue; }
          const title = label(next.nodes[id]).slice(0, 80);
          const made = addChildNode(next, id, { text: a.text.replace(/\{title\}/g, title).slice(0, 400) });
          if (made.newId === id) { depthCut += 1; continue; }
          next = made.map;
          added += 1;
        }
        log.push(`Добавлено к ${scopeName}: ${added}`);
        if (depthCut) log.push(`Не добавлено по пределу глубины ${MAX_DEPTH}: ${depthCut}`);
        if (lockCut) log.push(`Не добавлено: узлы заблокированы или недоступны: ${lockCut}`);
        if (limitCut) log.push(`Не добавлено по лимиту ${AI_BULK_NODES} узлов за действие: ${limitCut}`);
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
      case 'move_node': {
        const id = exists(a.nodeId), parent = exists(a.parentId);
        if (!id || !parent) { log.push('Перемещение: узел или новый родитель не найден — пропущено'); break; }
        if (id === next.rootId) { log.push('Корень карты не перемещается'); break; }
        if (!canEdit(id) || !canEdit(parent)) { log.push(`«${label(next.nodes[id])}»: перемещение запрещено (блокировка или права)`); break; }
        if (parent === id || descendantsOf(next.nodes, id).includes(parent)) { log.push(`«${label(next.nodes[id])}» нельзя переместить в собственную ветку`); break; }
        if (next.nodes[id].parentId === parent) { log.push(`«${label(next.nodes[id])}» уже в этом узле`); break; }
        const newLevel = getNodeDepth(next.nodes, parent) + 2;
        if (newLevel + relHeight(next.nodes, id) > MAX_DEPTH) { log.push(`«${label(next.nodes[id])}» не перемещено: глубина превысит ${MAX_DEPTH}`); break; }
        const oldParent = next.nodes[id].parentId;
        if (oldParent && next.nodes[oldParent]) touch(oldParent, { children: next.nodes[oldParent].children.filter((c) => c !== id) });
        touch(parent, { children: [...next.nodes[parent].children, id] });
        touch(id, { parentId: parent });
        log.push(`Перемещено: «${label(next.nodes[id])}» → «${label(next.nodes[parent])}»`);
        break;
      }
      case 'add_link': {
        const from = exists(a.fromId), to = exists(a.toId);
        if (!from || !to || from === to) { log.push('Связь: узел не найден или связь с самим собой — пропущено'); break; }
        if (!canEdit(from)) { log.push(`«${label(next.nodes[from])}» нельзя изменить`); break; }
        // 8.2.6 §1 (пункт 4): предок и потомок уже связаны деревом — вторая линия не нужна.
        if (isDescendant(next.nodes, from, to) || isDescendant(next.nodes, to, from)) { log.push(`Связь не нужна: «${label(next.nodes[from])}» и «${label(next.nodes[to])}» уже связаны деревом`); break; }
        if (next.links.some((l) => (l.fromId === from && l.toId === to) || (l.fromId === to && l.toId === from))) { log.push('Связь уже есть'); break; }
        next = { ...next, links: [...next.links, { id: uid('l'), fromId: from, toId: to, ...(a.label ? { label: a.label } : {}) }], updatedAt: new Date().toISOString() };
        log.push(`Связь: «${label(next.nodes[from])}» — «${label(next.nodes[to])}»`);
        break;
      }
      case 'set_note': {
        const id = exists(a.nodeId);
        if (!id) { log.push('Узел для описания не найден — пропущено'); break; }
        if (!canEdit(id)) { log.push(`Узел «${label(next.nodes[id])}» нельзя изменить`); break; }
        touch(id, { note: a.text });
        log.push(`Описание «${label(next.nodes[id])}» обновлено`);
        break;
      }
      case 'set_icon': {
        const id = exists(a.nodeId);
        if (!id) { log.push('Узел для иконки не найден — пропущено'); break; }
        if (!canEdit(id)) { log.push(`Узел «${label(next.nodes[id])}» нельзя изменить`); break; }
        touch(id, { icon: a.icon });
        log.push(`Иконка «${label(next.nodes[id])}» поставлена`);
        break;
      }
      case 'set_icons': {
        let done = 0, failed = 0;
        for (const { nodeId, icon } of a.items) {
          const id = exists(nodeId);
          if (!id || !canEdit(id)) { failed += 1; continue; }
          touch(id, { icon }); done += 1;
        }
        log.push(`Иконки поставлены: ${done}${failed ? `, не удалось: ${failed}` : ''}`);
        break;
      }
      case 'delete_node': {
        // 8.2.6 §2: молчаливого удаления нет. Без прямой команды в сообщении пользователя — не выполняем.
        if (!options.allowDelete) { log.push('Удаление не выполнено: удаление применяется только по прямой команде в вашем сообщении'); break; }
        const id = exists(a.nodeId);
        if (!id || isCenter(id)) { log.push('Узел для удаления не найден или это центр — пропущено'); break; }
        if (!canEdit(id)) { log.push(`Узел «${label(next.nodes[id])}» нельзя удалить`); break; }
        const r = deleteNodeSubtree(next, id);
        log.push(`Удалено узлов: ${r.removedCount} (Ctrl+Z вернёт)`);
        next = r.map;
        break;
      }
      case 'open_calendar':
        calendar = true;
        log.push('Открыт календарь');
        break;
      case 'open_gantt': views.push('gantt'); log.push('Открыта диаграмма'); break;
      case 'open_deadlines': views.push('deadlines'); log.push('Открыты сроки'); break;
      case 'open_home': views.push('home'); log.push('Открыт начальный экран'); break;
      case 'create_project':
        projects.push({ name: a.name, description: a.description });
        break;
    }
  }
  void selectedId;
  return { map: next, log, calendar, views, projects };
}
