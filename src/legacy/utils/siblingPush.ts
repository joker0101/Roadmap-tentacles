import type { MindMapDoc } from '../types/mindmap';
import { getLayoutBounds, type LayoutNode, type MindLayoutResult } from './mindLayout';

/**
 * 8.2.6 пакет 2 · п.2: направленное раздвигание братьев в превью вставки.
 *
 * Братья, которые стоят выше перетаскиваемого узла (по оси их стека), уходят вверх,
 * ниже — вниз. Ось выбирается по разбросу братьев, а не по направлению указателя.
 * Перетаскиваемое поддерево не двигается (оно стоит ровно за указателем); каждый брат
 * двигается вместе со своим поддеревом на одну и ту же величину. Только превью: в документ ничего не пишется.
 */
const GAP = { x: 12, y: 10 };
type Axis = 'x' | 'y';

const size = (n: LayoutNode, axis: Axis) => (axis === 'x' ? n.width : n.height);
const start = (n: LayoutNode, axis: Axis) => n[axis];
const centre = (n: LayoutNode, axis: Axis) => n[axis] + size(n, axis) / 2;

function descendants(map: MindMapDoc, id: string, out: string[] = []): string[] {
  out.push(id);
  for (const c of map.nodes[id]?.children ?? []) descendants(map, c, out);
  return out;
}

/** Returns the layout with directed sibling pushes and whether any sibling moved. */
export function pushStackSiblings(
  layout: MindLayoutResult,
  map: MindMapDoc,
  drag: { id: string; targetId: string | null } | null
): { layout: MindLayoutResult; pushed: boolean } {
  if (!drag) return { layout, pushed: false };
  const dragNode = layout.nodes[drag.id];
  if (!dragNode) return { layout, pushed: false };
  const parentId = drag.targetId ?? map.nodes[drag.id]?.parentId ?? null;
  const parent = parentId ? map.nodes[parentId] : null;
  if (!parent) return { layout, pushed: false };
  // Перетаскиваемое поддерево и путь от корня до родителя вставки не двигаем.
  const fixed = new Set(descendants(map, drag.id));
  for (let id: string | null = parentId; id; id = map.nodes[id]?.parentId ?? null) fixed.add(id);

  const isRoot = parentId === map.rootId;
  // 8.2.6 пакет 2 · п.2 (вариант 1): при цели-корне ветки-братья не раздвигаются как поддерево —
  // иначе переход корень ↔ ветка давал скачок по кадрам. Двигается только сам узел; раздвигания нет.
  if (isRoot) return { layout, pushed: true };
  const side = map.nodes[drag.id]?.side ?? 'right';
  const siblings = parent.children
    .filter((c) => c !== drag.id && layout.nodes[c] && !fixed.has(c))
    .filter((c) => !isRoot || (map.nodes[c]?.side ?? 'right') === side)
    .map((c) => layout.nodes[c]);
  if (!siblings.length) return { layout, pushed: false };

  // Ось стека — та, по которой братья разбросаны сильнее (как при выборе места вставки).
  const spread = (axis: Axis) => {
    const v = siblings.map((n) => centre(n, axis));
    return Math.max(...v) - Math.min(...v);
  };
  const axis: Axis = spread('x') > spread('y') ? 'x' : 'y';
  // Раздвигаются только братья своей колонки (перекрытие по поперечной оси), а не весь родитель.
  const cross: Axis = axis === 'x' ? 'y' : 'x';
  const inColumn = siblings.filter((n) => n[cross] < dragNode[cross] + size(dragNode, cross) && n[cross] + size(n, cross) > dragNode[cross]);
  const c0 = centre(dragNode, axis);
  const below = inColumn.filter((n) => centre(n, axis) > c0).sort((a, b) => centre(a, axis) - centre(b, axis));
  const above = inColumn.filter((n) => centre(n, axis) <= c0).sort((a, b) => centre(b, axis) - centre(a, axis));

  const delta = new Map<string, number>(); // сдвиг верхнего узла каждого брата вместе с поддеревом
  // Ниже: каждый следующий брат начинается после предыдущего (и после перетаскиваемого).
  let edge = start(dragNode, axis) + size(dragNode, axis) + GAP[axis];
  for (const n of below) {
    const at = start(n, axis);
    if (at < edge) {
      const d = edge - at;
      delta.set(n.id, d);
      edge = at + d + size(n, axis) + GAP[axis];
    } else edge = at + size(n, axis) + GAP[axis];
  }
  // Выше: каждый следующий брат заканчивается до предыдущего (и до перетаскиваемого).
  let limit = start(dragNode, axis) - GAP[axis];
  for (const n of above) {
    const end = start(n, axis) + size(n, axis);
    if (end > limit) {
      const d = limit - end;
      delta.set(n.id, d);
      limit = start(n, axis) + d - GAP[axis];
    } else limit = start(n, axis) - GAP[axis];
  }
  if (!delta.size) return { layout, pushed: false };

  // Каждый брат двигается вместе со своим поддеревом.
  const shift = new Map<string, { x: number; y: number }>();
  for (const [brother, d] of delta) {
    for (const id of descendants(map, brother)) {
      if (fixed.has(id) || !layout.nodes[id]) continue;
      const s = shift.get(id) ?? { x: 0, y: 0 };
      s[axis] += d;
      shift.set(id, s);
    }
  }
  if (!shift.size) return { layout, pushed: false };

  const nodes = { ...layout.nodes };
  for (const [id, s] of shift) {
    const n = layout.nodes[id];
    const moved: LayoutNode = { ...n, x: n.x + s.x, y: n.y + s.y, lineY: n.lineY + s.y, inX: n.inX + s.x, outX: n.outX + s.x };
    nodes[id] = moved;
  }
  const list = layout.list.map((n) => nodes[n.id]);
  const edges = layout.edges.map((e) => {
    const p = shift.get(e.parentId), c = shift.get(e.childId);
    if (!p && !c) return e;
    return { ...e, x0: e.x0 + (p?.x ?? 0), y0: e.y0 + (p?.y ?? 0), x1: e.x1 + (c?.x ?? 0), y1: e.y1 + (c?.y ?? 0) };
  });
  return { layout: { nodes, list, edges, bounds: getLayoutBounds(list) }, pushed: true };
}
