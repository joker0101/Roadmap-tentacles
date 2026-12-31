import { MindMapDoc, NodeSide } from '../types/mindmap';
import { LayoutNode, MindLayoutResult, computeWorkspaceLayout, computeWorkspaceStats, getLayoutBounds, getNodeOffset, withNodeOffset } from './mindLayout';
import { isDescendant, moveNode } from './mindOps';
import { getLayoutMode } from './mapAppearance';
import { resolveCollisions } from './collisionLayout';
import { pushStackSiblings } from './siblingPush';

/**
 * 8.2.6 §4: зазор между двумя соседними братьями → цель = их общий родитель (вставка между ветками).
 * Условие: тело (или точка) лежит между центрами братьев по оси раскладки и касается обоих в пределах порога.
 * Одна функция для превью и отпускания — цель на отпускании совпадает с последним кадром превью.
 */
/**
 * 8.2.6 пакет 2 · п.3: вставка в зазор — только в коридоре между соседними братьями (по оси стека),
 * без радиуса. Указатель должен лежать между телами братьев и в их поперечном коридоре.
 */
export function gapParentTarget(
  map: MindMapDoc,
  layout: MindLayoutResult,
  dragId: string,
  pointer: { x: number; y: number }
): string | null {
  if (!map.nodes[dragId]) return null;
  const dragged = map.nodes[dragId];
  const parents = Object.values(map.nodes).filter((n) => n.children.length >= 2).map((n) => n.id);
  for (const pid of parents) {
    if (isDescendant(map.nodes, dragId, pid) || pid === dragId) continue;
    const parent = map.nodes[pid];
    const kids = parent.children.filter((k) => k !== dragId && layout.nodes[k]);
    if (kids.length < 2) continue;
    const isRoot = pid === map.rootId;
    const side = dragged.side ?? 'right';
    const cands = isRoot ? kids.filter((k) => (map.nodes[k].side ?? 'right') === side) : kids;
    if (cands.length < 2) continue;
    const cen = (k: string) => { const n = layout.nodes[k]; return { x: n.x + n.width / 2, y: n.y + n.height / 2 }; };
    const spread = (axis: 'x' | 'y') => { const v = cands.map((k) => cen(k)[axis]); return Math.max(...v) - Math.min(...v); };
    const axis: 'x' | 'y' = spread('x') > spread('y') ? 'x' : 'y';
    const cross: 'x' | 'y' = axis === 'x' ? 'y' : 'x';
    const size = (n: LayoutNode, k: 'x' | 'y') => (k === 'x' ? n.width : n.height);
    const ordered = [...cands].sort((p1, p2) => cen(p1)[axis] - cen(p2)[axis]);
    for (let i = 0; i + 1 < ordered.length; i += 1) {
      const a = layout.nodes[ordered[i]], b = layout.nodes[ordered[i + 1]];
      const lo = a[axis] + size(a, axis), hi = b[axis];
      if (pointer[axis] <= lo || pointer[axis] >= hi) continue;
      const cLo = Math.min(a[cross], b[cross]), cHi = Math.max(a[cross] + size(a, cross), b[cross] + size(b, cross));
      if (pointer[cross] < cLo || pointer[cross] > cHi) continue;
      return pid;
    }
  }
  return null;
}

/**
 * 8.2.6 §4: узел, отпущенный в зазор между братьями, встаёт среди них на свою позицию (а не в конец ветки).
 * Ось — та, по которой братья разнесены сильнее (вертикальная раскладка — по y, горизонтальная — по x).
 * Для корня учитывается сторона: порядок считается только среди братьев той же стороны.
 * Возвращает карту с переставленными детьми родителя.
 */
export function insertAtDropPosition(map: MindMapDoc, parentId: string, dragId: string, topLeft: { x: number; y: number }): MindMapDoc {
  const parent = map.nodes[parentId];
  if (!parent || !parent.children.includes(dragId)) return map;
  const layout = computeWorkspaceLayout(map, computeWorkspaceStats(map), undefined, map.appearance);
  const dragged = layout.nodes[dragId];
  if (!dragged) return map;
  const drop = { x: topLeft.x + dragged.width / 2, y: topLeft.y + dragged.height / 2 };
  const isRoot = parentId === map.rootId;
  const side = map.nodes[dragId].side ?? 'right';
  const siblings = parent.children.filter((c) => c !== dragId && layout.nodes[c]);
  const cands = isRoot ? siblings.filter((c) => (map.nodes[c].side ?? 'right') === side) : siblings;
  if (!cands.length) return map;
  const centre = (c: string) => { const n = layout.nodes[c]; return { x: n.x + n.width / 2, y: n.y + n.height / 2 }; };
  const spread = (axis: 'x' | 'y') => { const v = cands.map((c) => centre(c)[axis]); return Math.max(...v) - Math.min(...v); };
  const axis: 'x' | 'y' = spread('x') > spread('y') ? 'x' : 'y';
  const at = (c: string) => centre(c)[axis];
  const point = drop[axis];
  const children = parent.children.filter((c) => c !== dragId);
  const after = cands.filter((c) => at(c) > point).sort((a, b) => at(a) - at(b))[0];
  let index: number;
  if (after) index = children.indexOf(after);
  else index = Math.max(...cands.map((c) => children.indexOf(c))) + 1;
  if (index < 0) return map;
  const nextChildren = [...children];
  nextChildren.splice(index, 0, dragId);
  if (nextChildren.every((c, i) => c === parent.children[i])) return map;
  return { ...map, nodes: { ...map.nodes, [parentId]: { ...parent, children: nextChildren } } };
}

/** 8.1.1: сдвиг узла относительно авто-места не зажимается по UI-порогу (раньше ±260 px «отпрыгивал» узел при переподчинении).
 *  Единственная граница — схема документа (`document.ts`, offset ±100000), чтобы сохранение не отклонялось. */
const OFFSET_LIMIT = 100000;

export interface LiveDrag {
  id: string;
  dx: number;
  dy: number;
  targetId: string | null;
  motion?: { x: number; y: number };
}

function distanceToNode(x: number, y: number, n: LayoutNode) {
  return Math.hypot(Math.max(n.x - x, 0, x - n.x - n.width), Math.max(n.y - y, 0, y - n.y - n.height));
}

/** 8.2.0 · 4D: расстояние между прямоугольником тела перетаскиваемого узла и прямоугольником цели (мировые px). */
function rectGap(a: { x: number; y: number; width: number; height: number }, n: LayoutNode) {
  const dx = Math.max(n.x - (a.x + a.width), 0, a.x - (n.x + n.width));
  const dy = Math.max(n.y - (a.y + a.height), 0, a.y - (n.y + n.height));
  return Math.hypot(dx, dy);
}

/** 8.2.0 · 4D: цель при отпускании. Без гистерезиса: вход 30 px (касание 48 px) экранных от тела узла до прямоугольника цели.
 *  Проход мимо узла (зазор больше порога) цель не захватывает; нет цели — null. */
/** 8.2.6 пакет 2 · п.3: мышь — 8 экранных px от границы тела, касание — 20 px. Без «липкого» радиуса. */
export const TARGET_REACH_PX = { mouse: 8, touch: 20 };

function distanceToBody(p: { x: number; y: number }, n: LayoutNode) {
  const dx = Math.max(n.x - p.x, 0, p.x - (n.x + n.width));
  const dy = Math.max(n.y - p.y, 0, p.y - (n.y + n.height));
  return Math.hypot(dx, dy);
}

/**
 * 8.2.6 пакет 2 · п.3: ЕДИНАЯ функция цели для превью и отпускания.
 * Цель-прикрепление — только когда указатель на теле узла (в пределах допуска).
 * Удержание предыдущей цели — только внутри того же поля (тот же допуск), без отдельного радиуса.
 * Иначе — только коридор между братьями (вставка в зазор). Пороги в экранных px.
 */
export function findMagnetTarget(
  map: MindMapDoc,
  layout: MindLayoutResult,
  dragId: string,
  pointer: { x: number; y: number },
  zoom: number,
  previous: string | null,
  touch = false
): string | null {
  const reach = (touch ? TARGET_REACH_PX.touch : TARGET_REACH_PX.mouse) / zoom;
  // 8.2.6 §8: стикер — лист, цель прикрепления быть не может.
  const eligible = (id: string) => !!layout.nodes[id] && id !== dragId && !isDescendant(map.nodes, dragId, id) && map.nodes[id]?.kind !== 'sticker';
  // 1) Указатель внутри тела узла — цель он.
  const inside = layout.list.filter((n) => eligible(n.id) && distanceToBody(pointer, n) === 0);
  if (inside.length) {
    const held = inside.find((n) => n.id === previous);
    return (held ?? inside[0]).id;
  }
  // 2) Коридор между соседними братьями — вставка в зазор (без радиуса; важнее допуска у края тела,
  //    иначе в узком зазоре указатель всегда попадал бы в допуск братьев).
  const between = gapParentTarget(map, layout, dragId, pointer);
  if (between) return between;
  // 3) Допуск у границы тела: мышь 8 px, касание 20 px. Предыдущая цель держится только внутри своего поля.
  if (previous && eligible(previous) && distanceToBody(pointer, layout.nodes[previous]) <= reach) return previous;
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const n of layout.list) {
    if (!eligible(n.id)) continue;
    const distance = distanceToBody(pointer, n);
    if (distance <= reach && distance < bestDistance) {
      best = n.id;
      bestDistance = distance;
    }
  }
  return best;
}

/** Отпускание использует ту же функцию цели, что и превью (без удержания: цель считается по точке отпускания). */
export function findReleaseTarget(
  map: MindMapDoc,
  layout: MindLayoutResult,
  dragId: string,
  pointer: { x: number; y: number },
  zoom: number,
  touch = false
): string | null {
  return findMagnetTarget(map, layout, dragId, pointer, zoom, null, touch);
}

export function previewDragLayout(map: MindMapDoc, layout: MindLayoutResult, drag: LiveDrag | null): MindLayoutResult {
  if (!drag) return layout;
  const dragged = new Set(layout.list.filter((n) => isDescendant(map.nodes, drag.id, n.id)).map((n) => n.id));
  const nodes = { ...layout.nodes };
  for (const id of dragged) {
    const n = layout.nodes[id];
    nodes[id] = { ...n, x: n.x + drag.dx, y: n.y + drag.dy, lineY: n.lineY + drag.dy, inX: n.inX + drag.dx, outX: n.outX + drag.dx };
  }
  const list = layout.list.map((n) => nodes[n.id]);
  const edges = layout.edges.map((e) => {
    if (e.childId === drag.id) {
      const parent = nodes[drag.targetId ?? e.parentId];
      const child = nodes[e.childId];
      if (!parent) return e;
      const goesLeft = child.x + child.width / 2 < parent.x + parent.width / 2;
      const isRoot = parent.depth === 0;
      if (e.route === 'elbow' || e.route === 'rib' || e.route === 'bus') {
        const up = child.y + child.height / 2 < parent.y + parent.height / 2;
        const spine = parent.id === e.parentId && e.onSpine;
        return {
          ...e, parentId: parent.id, route: spine ? 'rib' as const : parent.id === e.parentId && e.route === 'bus' ? 'bus' as const : 'elbow' as const, onSpine: spine,
          x0: spine ? e.x0 : isRoot ? parent.x + parent.width * (goesLeft ? .34 : .66) : parent.inX + (parent.side === 'left' ? -7 : 7),
          y0: spine ? e.y0 : parent.y + (up ? 1 : parent.height - 1),
          x1: goesLeft ? child.x + child.width - 1.6 : child.x + 1.6,
          y1: child.y + (child.height + child.thumbHeight) / 2,
        };
      }
      return {
        ...e,
        parentId: parent.id,
        x0: isRoot ? parent.x + (goesLeft ? 7 : parent.width - 7) : goesLeft ? parent.x : parent.x + parent.width,
        y0: parent.lineY,
        x1: goesLeft ? child.x + child.width : child.x,
        y1: child.lineY,
        r0: isRoot ? 5.8 : parent.underlineWidth / 2,
      };
    }
    return {
      ...e,
      x0: e.x0 + (dragged.has(e.parentId) ? drag.dx : 0),
      y0: e.y0 + (dragged.has(e.parentId) ? drag.dy : 0),
      x1: e.x1 + (dragged.has(e.childId) ? drag.dx : 0),
      y1: e.y1 + (dragged.has(e.childId) ? drag.dy : 0),
    };
  });
  return { nodes, list, edges, bounds: getLayoutBounds(list) };
}

/** Commit a drag once, retaining the pointer position instead of snapping back to auto layout. */
export function placeDraggedNode(
  map: MindMapDoc,
  id: string,
  position: { x: number; y: number },
  targetId: string | null,
  side?: NodeSide,
  motion?: { x: number; y: number }
): MindMapDoc {
  if (!map.nodes[id]) return map;
  const isCenter = map.nodes[id].parentId === null;
  const mode = getLayoutMode(map);
  let next = map;
  if (!isCenter && targetId && targetId !== map.nodes[id].parentId) {
    if (isDescendant(map.nodes, id, targetId)) return map;
    next = moveNode(map, id, targetId, targetId === map.rootId ? side === 'left' ? 'root-left' : 'root-right' : 'inside');
    // 8.2.6 §4: на позицию отпускания среди братьев, а не в конец ветки.
    next = insertAtDropPosition(next, targetId, id, position);
  } else if (!isCenter && map.nodes[id].parentId === map.rootId && side && side !== map.nodes[id].side) {
    next = { ...map, nodes: { ...map.nodes, [id]: { ...map.nodes[id], side } } };
  }
  const cleared = { ...next, nodes: { ...next.nodes, [id]: withNodeOffset(next.nodes[id], mode) } };
  const stats = computeWorkspaceStats(cleared);
  const auto = computeWorkspaceLayout(cleared, stats, undefined, cleared.appearance).nodes[id];
  if (!auto) return map;
  let offset = isCenter
    ? { x: position.x + auto.width / 2, y: position.y + auto.height / 2 }
    : { x: position.x - auto.x, y: position.y - auto.y };
  // Узел остаётся там, куда его отпустили (и после смены родителя тоже); только граница схемы.
  offset = {
    x: Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, offset.x)),
    y: Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, offset.y)),
  };
  const placed = {
    ...cleared,
    nodes: { ...cleared.nodes, [id]: withNodeOffset(cleared.nodes[id], mode, offset) },
    updatedAt: new Date().toISOString(),
  };
  // 8.2.6 §4: при смене родителя соседи тоже остаются там, где их показало превью (иначе они прыгают назад на отпускании).
  // 8.2.6 пакет 2 · п.2: братья на отпускании раздвигаются так же, как в превью (направленно по оси стека).
  // Позиция самого отпущенного узла здесь не меняется — только смещения братьев.
  const final = computeWorkspaceLayout(placed, stats);
  const pushed = pushStackSiblings(final, placed, { id, targetId: null });
  if (!motion && !pushed.pushed) return settleAsRendered(placed, id);
  const displaced = pushed.pushed ? pushed.layout : resolveCollisions(final, placed, id, motion);
  if (final === displaced) return settleAsRendered(placed, id);
  // Store the displacement relative to each parent so a push survives release
  // and remains part of the same undoable action as the drag.
  return settleAsRendered(applyDisplacement(placed, final, displaced), id);
}

/** 8.2.0 · этап 1: записывает смещения, которые посчитал `displaced` относительно `from`. */
function applyDisplacement(doc: MindMapDoc, from: MindLayoutResult, displaced: MindLayoutResult): MindMapDoc {
  const mode = getLayoutMode(doc);
  const shifts = Object.fromEntries(displaced.list.map((n) => [n.id, { x: n.x - from.nodes[n.id].x, y: n.y - from.nodes[n.id].y }]));
  const nodes = { ...doc.nodes };
  for (const n of displaced.list) {
    const node = nodes[n.id];
    const parent = node.parentId ? shifts[node.parentId] : undefined;
    const dx = shifts[n.id].x - (parent?.x ?? 0), dy = shifts[n.id].y - (parent?.y ?? 0);
    if (Math.abs(dx) < .01 && Math.abs(dy) < .01) continue;
    const prev = node.parentId === null && !node.offset
      ? { x: from.nodes[n.id].x + n.width / 2, y: from.nodes[n.id].y + n.height / 2 }
      : getNodeOffset(node, mode);
    nodes[n.id] = withNodeOffset(node, mode, { x: prev.x + dx, y: prev.y + dy });
  }
  return { ...doc, nodes };
}

/** 8.2.0 · этап 1: сохраняем ровно то, что рисует рендер. Рендер разрешает коллизии без закрепления узла;
 *  если дроп лёг поверх закреплённого (например, корня), без этого узел «прыгал» бы при отпускании и вставал иначе после F5. */
function settleAsRendered(doc: MindMapDoc, lockedId: string): MindMapDoc {
  const stats = computeWorkspaceStats(doc);
  const layout = computeWorkspaceLayout(doc, stats);
  // Отпущенная ветка закреплена: соседи уходят от неё, сама она не сдвигается.
  const displaced = resolveCollisions(layout, doc, lockedId);
  return displaced === layout ? doc : applyDisplacement(doc, layout, displaced);
}
