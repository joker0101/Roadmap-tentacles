/** 8.08: вставка предложений ИИ в карту. Чистые функции: узлы создаются тем же кодом, что и вручную. */
import { addDays } from '../../collab/calendar';
import { today } from '../../collab/deadlines';
import { newId } from '../../collab/protocol';
import type { Graph, Item } from '../../collab/ai-text';
import { type MindLink, type MindMapDoc, type MindNode, uid } from '../types/mindmap';
import { addChildNode, canAddChild } from './mindOps';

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

/** Связи добавляются только по одной паре: повтор не создаёт вторую линию. */
export function addLinks(map: MindMapDoc, pairs: Array<{ from: string; to: string }>, ids: Map<string, string>): MindMapDoc {
  const links: MindLink[] = [...map.links];
  for (const p of pairs) {
    const fromId = ids.get(p.from), toId = ids.get(p.to);
    if (!fromId || !toId || links.some((l) => l.fromId === fromId && l.toId === toId)) continue;
    links.push({ id: uid('l'), fromId, toId });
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

/** Плоский список веток под узлом (мозговой штурм). */
export function attachList(map: MindMapDoc, parentId: string, texts: string[]): MindMapDoc {
  const graph: Graph = { roots: texts.map((text, i) => ({ id: `s${i}`, text, days: null, tasks: [], children: [] })), links: [] };
  return attachGraph(map, parentId, graph);
}

