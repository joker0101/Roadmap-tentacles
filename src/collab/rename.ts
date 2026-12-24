import type { MindMapDoc } from '@/legacy/types/mindmap';

export const cleanTitle = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 120);
const centerText = (map: MindMapDoc) => map.nodes[map.rootId]?.text ?? '';

/** Новое название карты: меняются и заголовок, и текст центрального узла. */
export function renameMap(map: MindMapDoc, title: string, at = new Date().toISOString()): MindMapDoc {
  const next = cleanTitle(title), root = map.nodes[map.rootId];
  if (!next || !root || (next === map.title && cleanTitle(root.text) === next)) return map;
  return { ...map, title: next, nodes: { ...map.nodes, [map.rootId]: { ...root, text: next } }, updatedAt: at };
}

/**
 * Единственное место, где связаны название и центр карты. Через него проходит каждая правка:
 * изменили центр — меняется название, изменили название — меняется центр. Обе части уходят на сервер одной операцией.
 */
export function tieTitle(before: MindMapDoc, after: MindMapDoc): MindMapDoc {
  if (after === before) return after;
  if (after.title !== before.title) return renameMap(after, after.title, after.updatedAt);
  const text = centerText(after);
  if (text === centerText(before)) return after;
  const title = cleanTitle(text);
  return title && title !== after.title ? { ...after, title } : after;
}

/** Старая карта, где центр уже переименовали, а название осталось прежним: верным считается центр, его видели в редакторе. */
export function repairTitle(map: MindMapDoc): MindMapDoc {
  const title = cleanTitle(centerText(map));
  return title && title !== map.title ? { ...map, title, updatedAt: new Date().toISOString() } : map;
}
