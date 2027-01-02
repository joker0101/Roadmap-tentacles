/** 8.08: вставка предложений ИИ в карту. Чистые функции: узлы создаются тем же кодом, что и вручную. */
import { addDays } from '../../collab/calendar';
import { today } from '../../collab/deadlines';
import { newId } from '../../collab/protocol';
import type { Graph, Item } from '../../collab/ai-text';
import { type MindLink, type MindMapDoc, type MindNode, uid } from '../types/mindmap';
import { addChildNode, canAddChild, isDescendant } from './mindOps';

const due = (days: number | null) => (days ? addDays(today(), days) : undefined);

/** Добавляет дерево под родителем. Возвращает карту и соответствие id предложения → id узла. */
function addItem(map: MindMapDoc, parentId: string, item: Item, ids: Map<string, string>, cut: { n: number }): MindMapDoc {
  // Предел глубины: ветка и её поддерево не создаются, их число попадает в отчёт «обрезано по глубине».
  if (!canAddChild(map.nodes, parentId)) { cut.n += countItems(item); return map; }
  const made = addChildNode(map, parentId, { text: item.text });
  ids.set(item.id, made.newId);
  let next = made.map;
  const node = next.nodes[made.newId];
  next = {
    ...next,
    nodes: {
      ...next.nodes,
      [made.newId]: {
        ...node,
        ...(item.icon ? { icon: item.icon } : {}),
        ...(item.note ? { note: item.note } : {}),
        ...(item.days ? { dueAt: due(item.days) } : {}),
      } as MindNode,
    },
  };
  // 8.2.4: пункты предложения (tasks) — тоже дочерние узлы: ИИ не пишет в чеклист узла.
  const leaves: Item[] = item.tasks.map((t, i) => ({ id: `${item.id}.t${i}`, text: t.text, days: t.days, tasks: [], children: [] }));
  for (const child of [...item.children, ...leaves]) next = addItem(next, made.newId, child, ids, cut);
  return next;
}

const countItems = (item: Item): number => 1 + item.children.reduce((sum, child) => sum + countItems(child), 0) + item.tasks.length;

/**
 * Связи от ИИ-графа (8.2.6 §1, пункт 4). Создаём только: с текстовой причиной (label), между разными ветками,
 * не между предком и потомком (их и так связывает дерево), без дублей (в любом направлении), без самоссылок и
 * ссылок на отсутствующие узлы. Существующие связи карты не трогаем.
 */
export function addLinks(map: MindMapDoc, pairs: Array<{ from: string; to: string; label?: string }>, ids: Map<string, string>): MindMapDoc {
  const links: MindLink[] = [...map.links];
  for (const p of pairs) {
    const fromId = ids.get(p.from), toId = ids.get(p.to);
    const label = (p.label ?? '').trim();
    if (!fromId || !toId || fromId === toId || !label) continue;
    if (!map.nodes[fromId] || !map.nodes[toId]) continue;
    if (isDescendant(map.nodes, fromId, toId) || isDescendant(map.nodes, toId, fromId)) continue;
    if (links.some((l) => (l.fromId === fromId && l.toId === toId) || (l.fromId === toId && l.toId === fromId))) continue;
    links.push({ id: uid('l'), fromId, toId, label: label.slice(0, 140) });
  }
  return { ...map, links, updatedAt: new Date().toISOString() };
}

/** Предложения становятся дочерними узлами. graph.roots — только выбранные и не удалённые в превью. cut — сколько узлов не создано из-за предела глубины. */
export function attachGraphReport(map: MindMapDoc, parentId: string, graph: Graph): { map: MindMapDoc; cut: number } {
  const ids = new Map<string, string>(), cut = { n: 0 };
  let next = map;
  for (const item of graph.roots) next = addItem(next, parentId, item, ids, cut);
  return { map: addLinks(next, graph.links, ids), cut: cut.n };
}
export function attachGraph(map: MindMapDoc, parentId: string, graph: Graph): MindMapDoc {
  return attachGraphReport(map, parentId, graph).map;
}

/**
 * Новая карта из предложений (проект, GDD, протокол). center=true: единственный корень предложения
 * (центр проекта) становится заголовком карты, а его ветки — дочерними узлами.
 */
export function mapFromGraphReport(name: string, graph: Graph, center = false): { map: MindMapDoc; cut: number } {
  const top = center && graph.roots.length === 1 ? graph.roots[0] : null;
  const title = top?.text || name;
  const rootId = uid('root');
  const empty: MindMapDoc = {
    id: newId(), title, rootId, layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
    nodes: { [rootId]: { id: rootId, parentId: null, text: title, children: [], status: 'none' } },
  };
  if (top) return attachGraphReport(empty, rootId, { roots: top.children, links: graph.links });
  return attachGraphReport(empty, rootId, graph);
}
export function mapFromGraph(name: string, graph: Graph, center = false): MindMapDoc {
  return mapFromGraphReport(name, graph, center).map;
}

/** 8.2.6 §8: стикер штурма — один дочерний узел kind 'sticker' со списком предложений (не склеивается в text). */
export const STICKER_MAX_ITEMS = 100;
export const STICKER_MAX_ITEM = 400;
export function stickerItemsFrom(texts: string[]): string[] {
  return texts.map((t) => t.trim().slice(0, STICKER_MAX_ITEM)).filter(Boolean).slice(0, STICKER_MAX_ITEMS);
}
export function attachSticker(map: MindMapDoc, parentId: string, texts: string[]): MindMapDoc {
  const items = stickerItemsFrom(texts);
  const parent = map.nodes[parentId];
  if (!parent || !items.length) return map;
  const id = newId();
  return {
    ...map,
    updatedAt: new Date().toISOString(),
    nodes: {
      ...map.nodes,
      [parentId]: { ...parent, children: [...parent.children, id] },
      [id]: { id, parentId, text: `Стикер · ${items.length}`, children: [], status: 'none', kind: 'sticker', stickerItems: items },
    },
  };
}

/** Плоский список веток под узлом (мозговой штурм). */
export function attachList(map: MindMapDoc, parentId: string, texts: string[]): MindMapDoc {
  const graph: Graph = { roots: texts.map((text, i) => ({ id: `s${i}`, text, days: null, tasks: [], children: [] })), links: [] };
  return attachGraph(map, parentId, graph);
}

