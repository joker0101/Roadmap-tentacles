/**
 * 8.2.4: теги действий ИИ-ассистента и дерево задач. Без зависимостей от браузера и карты — проверяется в Node.
 *
 * Модель отвечает обычным текстом и, если просят изменить карту, добавляет один блок:
 * ```json
 * {"actions":[{"type":"add_subtasks","parentId":"<id узла>","texts":["…","…"]}]}
 * ```
 * Неизвестные или некорректные действия отбрасываются. Текст ответа без блока показывается как есть.
 */

import type { Graph, Item } from './ai-text';

export const AI_STATUS_KEYS = ['none', 'todo', 'in_progress', 'blocked', 'done'] as const;
export type AiStatusKey = (typeof AI_STATUS_KEYS)[number];

export type AiAction =
  | { type: 'create_task'; parentId?: string; text: string }
  | { type: 'create_subtask'; parentId: string; text: string }
  | { type: 'add_subtasks'; parentId: string; texts: string[] }
  | { type: 'rename'; nodeId: string; text: string }
  | { type: 'set_status'; nodeId: string; status: AiStatusKey }
  | { type: 'set_due'; nodeId: string; date: string | null }
  | { type: 'open_calendar' }
  | { type: 'create_project'; name: string; description: string }
  /** 8.2.6 §2: параметрическое «каждому»: один новый ребёнок каждому узлу области. {title} в тексте — текст узла. */
  | { type: 'add_child_to_each'; scope: AddScope; nodeId?: string; text: string }
  | { type: 'move_node'; nodeId: string; parentId: string }
  | { type: 'add_link'; fromId: string; toId: string; label?: string }
  | { type: 'set_note'; nodeId: string; text: string }
  | { type: 'set_icon'; nodeId: string; icon: string }
  | { type: 'set_icons'; items: Array<{ nodeId: string; icon: string }> }
  /** Только по явной команде удаления в сообщении пользователя (проверяет applyAiActions). */
  | { type: 'delete_node'; nodeId: string }
  | { type: 'open_gantt' } | { type: 'open_deadlines' } | { type: 'open_home' };

export const ADD_SCOPES = ['children', 'descendants', 'selected', 'map'] as const;
export type AddScope = (typeof ADD_SCOPES)[number];

/** 8.2.6 §2: объёмные действия параметрические, поэтому лимит числа действий выше (было 20 — резало «создай 50»). */
export const AI_ACTION_LIMIT = 40;
/** Верхняя граница узлов, которые одно параметрическое действие может затронуть. */
export const AI_BULK_NODES = 300;
export const AI_NOTE_MAX = 14000;
export const AI_ICON_MAX = 80;

/** 8.2.6 §2: явная команда удаления в сообщении пользователя. Без неё delete_node не применяется. */
export const isDeleteCommand = (userText: string) => !/(^|[^\p{L}])не\s+(удали\p{L}*|удаляй|сотри\p{L}*|delete)/iu.test(userText) && /(^|[^\p{L}])(удали\p{L}*|удаляй|сотри\p{L}*|delete)(?![\p{L}])/iu.test(userText);
/** 8.2.5: до 100 задач за один ответ/действие. */
export const AI_TEXTS_LIMIT = 100;
const TEXT_MAX = 400;
const NAME_MAX = 200;
const ICON_BATCH = 100;

const clean = (v: unknown, max = TEXT_MAX) => (typeof v === 'string' ? v.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,120}$/.test(v);
/** Строгая дата: 31 февраля и подобное отбрасываются (Date сам переносит такой день). */
const validDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** Одно действие из JSON. Возвращает null, если тип неизвестен или поля не годятся. */
export function validAction(raw: unknown): AiAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case 'create_task': {
      const text = clean(a.text);
      if (!text) return null;
      if (a.parentId !== undefined && !isId(a.parentId)) return null;
      return { type: 'create_task', text, ...(a.parentId ? { parentId: a.parentId as string } : {}) };
    }
    case 'create_subtask': {
      const text = clean(a.text);
      return text && isId(a.parentId) ? { type: 'create_subtask', parentId: a.parentId, text } : null;
    }
    case 'add_subtasks': {
      if (!isId(a.parentId) || !Array.isArray(a.texts)) return null;
      const texts = a.texts.map((t) => clean(t)).filter(Boolean).slice(0, AI_TEXTS_LIMIT);
      return texts.length ? { type: 'add_subtasks', parentId: a.parentId, texts } : null;
    }
    case 'rename': {
      const text = clean(a.text);
      return text && isId(a.nodeId) ? { type: 'rename', nodeId: a.nodeId, text } : null;
    }
    case 'set_status':
      return isId(a.nodeId) && (AI_STATUS_KEYS as readonly string[]).includes(String(a.status))
        ? { type: 'set_status', nodeId: a.nodeId, status: a.status as AiStatusKey } : null;
    case 'set_due': {
      if (!isId(a.nodeId)) return null;
      if (a.date === null) return { type: 'set_due', nodeId: a.nodeId, date: null };
      return typeof a.date === 'string' && validDate(a.date) ? { type: 'set_due', nodeId: a.nodeId, date: a.date } : null;
    }
    case 'open_calendar':
      return { type: 'open_calendar' };
    case 'create_project': {
      const name = clean(a.name, NAME_MAX), description = clean(a.description, 600);
      return name ? { type: 'create_project', name, description } : null;
    }
    case 'add_child_to_each': {
      const text = clean(a.text);
      if (!text || !(ADD_SCOPES as readonly string[]).includes(String(a.scope))) return null;
      if (a.scope === 'children' || a.scope === 'descendants') return isId(a.nodeId) ? { type: 'add_child_to_each', scope: a.scope as AddScope, nodeId: a.nodeId, text } : null;
      return { type: 'add_child_to_each', scope: a.scope as AddScope, text };
    }
    case 'move_node':
      return isId(a.nodeId) && isId(a.parentId) ? { type: 'move_node', nodeId: a.nodeId, parentId: a.parentId } : null;
    case 'add_link': {
      if (!isId(a.fromId) || !isId(a.toId)) return null;
      const label = clean(a.label, 140);
      return { type: 'add_link', fromId: a.fromId, toId: a.toId, ...(label ? { label } : {}) };
    }
    case 'set_note': {
      const text = typeof a.text === 'string' ? a.text.trim().slice(0, AI_NOTE_MAX) : '';
      return isId(a.nodeId) && text ? { type: 'set_note', nodeId: a.nodeId, text } : null;
    }
    case 'set_icon': {
      const icon = typeof a.icon === 'string' ? a.icon.trim().slice(0, AI_ICON_MAX) : '';
      return isId(a.nodeId) && icon ? { type: 'set_icon', nodeId: a.nodeId, icon } : null;
    }
    case 'set_icons': {
      if (!Array.isArray(a.items)) return null;
      const items = a.items.flatMap((x) => {
        const o = x && typeof x === 'object' ? x as Record<string, unknown> : null;
        const icon = typeof o?.icon === 'string' ? o.icon.trim().slice(0, AI_ICON_MAX) : '';
        // id проверяет применение: неизвестный id попадает в отчёт «не удалось», а не теряется здесь.
        return o && typeof o.nodeId === 'string' && o.nodeId.length <= 120 && icon ? [{ nodeId: o.nodeId, icon }] : [];
      }).slice(0, ICON_BATCH);
      return items.length ? { type: 'set_icons', items } : null;
    }
    case 'delete_node':
      return isId(a.nodeId) ? { type: 'delete_node', nodeId: a.nodeId } : null;
    case 'open_gantt':
    case 'open_deadlines':
    case 'open_home':
      return { type: a.type };
    default:
      return null;
  }
}

const BLOCK = /```(?:json|actions)?\s*\n?([\s\S]*?)```/gi;

/** Разбор ответа: текст без блока действий и список корректных действий. */
export function parseActions(raw: string): { text: string; actions: AiAction[]; invalid: number; dropped: number; broken: number } {
  const actions: AiAction[] = [];
  let invalid = 0, broken = 0, text = raw;
  for (const m of raw.matchAll(BLOCK)) {
    const body = m[1];
    // 8.2.6 приёмка §1: блок, похожий на действия, но не разбираемый, — отброшен и посчитан (не молча).
    const looksLikeActions = /"actions"\s*:/.test(body) || /"type"\s*:\s*"(create_|add_|rename|set_|move_|delete_|open_|add_link)/.test(body);
    if (!looksLikeActions) continue;
    text = text.replace(m[0], '');
    let data: unknown = null;
    try { data = JSON.parse(body.trim()); } catch { data = null; }
    // Объекты-действия без обёртки {"actions":[…]} тоже принимаем.
    const list: unknown[] | null = Array.isArray(data) ? data
      : data && typeof data === 'object' && Array.isArray((data as { actions?: unknown }).actions) ? (data as { actions: unknown[] }).actions
      : data && typeof data === 'object' && typeof (data as { type?: unknown }).type === 'string' ? [data] : null;
    if (!list) { broken += 1; continue; }
    for (const item of list) {
      const ok = validAction(item);
      if (ok) actions.push(ok); else invalid += 1;
    }
  }
  // 8.2.6 §2: отброшенное — и неизвестное, и сверх лимита. Пользователь видит число в отчёте, а не молчаливую обрезку.
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), actions: actions.slice(0, AI_ACTION_LIMIT), invalid, dropped: invalid + Math.max(0, actions.length - AI_ACTION_LIMIT), broken };
}

/** Дерево задач от ИИ: задача → подзадачи 1 ур. → подзадачи 2 ур. Глубже двух не берём. */
export interface TaskTreeItem { text: string; children: TaskTreeItem[] }
export const TASK_TREE_DEPTH = 2;

export function parseTaskTree(data: Record<string, unknown> | null): TaskTreeItem[] | null {
  if (!data) return null;
  const walk = (value: unknown, depth: number): TaskTreeItem[] => {
    if (!Array.isArray(value)) return [];
    const out: TaskTreeItem[] = [];
    for (const x of value) {
      const obj = x && typeof x === 'object' ? (x as Record<string, unknown>) : null;
      const text = clean(typeof x === 'string' ? x : obj?.text);
      if (!text) continue;
      const kids = obj && depth < TASK_TREE_DEPTH ? walk(obj.subtasks ?? obj.children, depth + 1) : [];
      out.push({ text, children: kids });
      if (out.length >= 30) break;
    }
    return out;
  };
  const tree = walk(data.tasks, 0);
  return tree.length ? tree : null;
}

export const countTree = (items: TaskTreeItem[]): number => items.reduce((n, i) => n + 1 + countTree(i.children), 0);

/** 8.2.5: сравнение названий без регистра, пробелов и знаков препинания. */
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * «Развить с ИИ» не повторяет название выбранного узла или проекта: если корень предложения совпадает с ним,
 * его дети становятся ветками этого узла. Остальные корни остаются как есть.
 */
export function dropEcho(graph: Graph, topic: string): Graph {
  const t = norm(topic);
  if (!t) return graph;
  const roots = graph.roots.flatMap((r) => (norm(r.text) === t ? r.children : [r]));
  const ids = new Set<string>();
  const collect = (items: Item[]) => items.forEach((i) => { ids.add(i.id); collect(i.children); });
  collect(roots);
  return { roots, links: graph.links.filter((l) => ids.has(l.from) && ids.has(l.to)) };
}
