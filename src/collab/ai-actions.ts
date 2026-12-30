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
  | { type: 'create_project'; name: string; description: string };

export const AI_ACTION_LIMIT = 20;
/** 8.2.5: до 100 задач за один ответ/действие. */
export const AI_TEXTS_LIMIT = 100;
const TEXT_MAX = 400;
const NAME_MAX = 200;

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
    default:
      return null;
  }
}

const BLOCK = /```(?:json|actions)?\s*\n?([\s\S]*?)```/gi;

/** Разбор ответа: текст без блока действий и список корректных действий. */
export function parseActions(raw: string): { text: string; actions: AiAction[]; invalid: number } {
  const actions: AiAction[] = [];
  let invalid = 0, text = raw;
  for (const m of raw.matchAll(BLOCK)) {
    if (!/"actions"\s*:/.test(m[1])) continue;
    text = text.replace(m[0], '');
    let data: unknown = null;
    try { data = JSON.parse(m[1].trim()); } catch { data = null; }
    const list = data && typeof data === 'object' && Array.isArray((data as { actions?: unknown }).actions) ? (data as { actions: unknown[] }).actions : [];
    for (const item of list) {
      const ok = validAction(item);
      if (ok) actions.push(ok); else invalid += 1;
    }
  }
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), actions: actions.slice(0, AI_ACTION_LIMIT), invalid };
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
