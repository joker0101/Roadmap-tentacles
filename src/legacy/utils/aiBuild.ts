/** 8.08: вставка предложений ИИ в карту. Чистые функции: узлы создаются тем же кодом, что и вручную. */
import { addDays } from '../../collab/calendar';
import { today } from '../../collab/deadlines';
import { newId } from '../../collab/protocol';
import type { Graph, Item } from '../../collab/ai-text';
import { type MindLink, type MindMapDoc, type MindNode, uid } from '../types/mindmap';
import { addChildNode } from './mindOps';

const due = (days: number | null) => (days ? addDays(today(), days) : undefined);

/** Добавляет дерево под родителем. Возвращает карту и соответствие id предложения → id узла. */
function addItem(map: MindMapDoc, parentId: string, item: Item, ids: Map<string, string>): MindMapDoc {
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
        ...(item.tasks.length ? { tasks: item.tasks.map((t) => ({ id: uid('task'), text: t.text, done: false, ...(t.days ? { dueAt: due(t.days) } : {}) })) } : {}),
      } as MindNode,
    },
  };
  for (const child of item.children) next = addItem(next, made.newId, child, ids);
  return next;
}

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

/** Предложения становятся дочерними узлами. graph.roots — только выбранные и не удалённые в превью. */
export function attachGraph(map: MindMapDoc, parentId: string, graph: Graph): MindMapDoc {
  const ids = new Map<string, string>();
  let next = map;
  for (const item of graph.roots) next = addItem(next, parentId, item, ids);
  return addLinks(next, graph.links, ids);
}

/**
 * Новая карта из предложений (проект, GDD, протокол). center=true: единственный корень предложения
 * (центр проекта) становится заголовком карты, а его ветки — дочерними узлами.
 */
export function mapFromGraph(name: string, graph: Graph, center = false): MindMapDoc {
  const top = center && graph.roots.length === 1 ? graph.roots[0] : null;
  const title = top?.text || name;
  const rootId = uid('root');
  const empty: MindMapDoc = {
    id: newId(), title, rootId, layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
    nodes: { [rootId]: { id: rootId, parentId: null, text: title, children: [], status: 'none' } },
  };
  if (top) return attachGraph(empty, rootId, { roots: top.children, links: graph.links });
  return attachGraph(empty, rootId, graph);
}

/** Плоский список веток под узлом (мозговой штурм). */
export function attachList(map: MindMapDoc, parentId: string, texts: string[]): MindMapDoc {
  const graph: Graph = { roots: texts.map((text, i) => ({ id: `s${i}`, text, days: null, tasks: [], children: [] })), links: [] };
  return attachGraph(map, parentId, graph);
}
