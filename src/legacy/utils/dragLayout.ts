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
type CorridorRect = { pid: string; axis: 'x' | 'y'; x0: number; y0: number; x1: number; y1: number };

/** 8.2.7 · единое правило цели: коридоры — зазоры между телами соседних братьев (по оси стека) в поперечном диапазоне колонки. */
function corridorRects(map: MindMapDoc, layout: MindLayoutResult, dragId: string): CorridorRect[] {
  if (!map.nodes[dragId]) return [];
  const dragged = map.nodes[dragId];
  const out: CorridorRect[] = [];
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
      if (hi <= lo) continue;
      const cLo = Math.min(a[cross], b[cross]), cHi = Math.max(a[cross] + size(a, cross), b[cross] + size(b, cross));
      out.push(axis === 'y'
        ? { pid, axis, x0: cLo, x1: cHi, y0: lo, y1: hi }
        : { pid, axis, x0: lo, x1: hi, y0: cLo, y1: cHi });
    }
  }
  return out;
}

/** 8.2.7 · полоса колонки: поперечный диапазон и путь между крайними братьями каждого родителя-колонки. */
function columnBandRects(map: MindMapDoc, layout: MindLayoutResult, dragId: string, zoomForBand: number, touch: boolean): { r: CorridorRect; members: Set<string> }[] {
  if (!map.nodes[dragId]) return [];
  const dragNode = layout.nodes[dragId];
  const dragged = map.nodes[dragId];
  const out: { r: CorridorRect; members: Set<string> }[] = [];
  for (const pid of Object.values(map.nodes).filter((n) => n.children.length >= 2).map((n) => n.id)) {
    if (isDescendant(map.nodes, dragId, pid) || pid === dragId) continue;
    const kids = map.nodes[pid].children.filter((k) => k !== dragId && layout.nodes[k]);
    if (kids.length < 2) continue;
    const isRoot = pid === map.rootId;
    const side = dragged.side ?? 'right';
    const candIds = isRoot ? kids.filter((k) => (map.nodes[k].side ?? 'right') === side) : kids;
    const cands = candIds.map((k) => layout.nodes[k]);
    if (cands.length < 2) continue;
    const cen = (n: LayoutNode, axis: 'x' | 'y') => n[axis] + (axis === 'x' ? n.width : n.height) / 2;
    const spread = (axis: 'x' | 'y') => { const v = cands.map((n) => cen(n, axis)); return Math.max(...v) - Math.min(...v); };
    const axis: 'x' | 'y' = spread('x') > spread('y') ? 'x' : 'y';
    const cross: 'x' | 'y' = axis === 'x' ? 'y' : 'x';
    const size = (n: LayoutNode, k: 'x' | 'y') => (k === 'x' ? n.width : n.height);
    const a0 = Math.min(...cands.map((n) => n[axis])), a1 = Math.max(...cands.map((n) => n[axis] + size(n, axis)));
    const c0 = Math.min(...cands.map((n) => n[cross])), c1 = Math.max(...cands.map((n) => n[cross] + size(n, cross)));
    // Полоса: поперёк — ширина колонки + допуск прикрепления; вдоль стека — от верхнего брата до нижнего + высота перетаскиваемого тела.
    const dirSize = (k: 'x' | 'y') => (k === 'x' ? dragNode.width : dragNode.height);
    const tol = (touch ? TARGET_REACH_PX.touch : TARGET_REACH_PX.mouse) / zoomForBand;
    const r: CorridorRect = axis === 'y'
      ? { pid, axis, x0: c0 - tol, x1: c1 + tol, y0: a0 - dirSize(axis), y1: a1 + dirSize(axis) }
      : { pid, axis, x0: a0 - dirSize(axis), x1: a1 + dirSize(axis), y0: c0 - tol, y1: c1 + tol };
    out.push({ r, members: new Set(candIds) });
  }
  return out;
}

const inRect = (p: { x: number; y: number }, r: CorridorRect) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;

function rectDistance(p: { x: number; y: number }, r: CorridorRect) {
  return Math.hypot(Math.max(r.x0 - p.x, 0, p.x - r.x1), Math.max(r.y0 - p.y, 0, p.y - r.y1));
}

/** Вставка в родителя, если указатель в коридоре (расстояние 0). Совместимость: прежняя сигнатура. */
export function gapParentTarget(
  map: MindMapDoc,
  layout: MindLayoutResult,
  dragId: string,
  pointer: { x: number; y: number }
): string | null {
  for (const r of corridorRects(map, layout, dragId)) if (rectDistance(pointer, r) === 0) return r.pid;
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
  /** 8.2.7: веса режимов цели (для непрерывного превью). */
  modes?: MagnetModes;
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
/** 8.2.7 · компенсация пальца: у касания зона веса 1 — тело, расширенное на 6 экр. px. Мышь — строго тело. */
export const TOUCH_PAD_PX = 6;

function distanceToBody(p: { x: number; y: number }, n: LayoutNode) {
  const dx = Math.max(n.x - p.x, 0, p.x - (n.x + n.width));
  const dy = Math.max(n.y - p.y, 0, p.y - (n.y + n.height));
  return Math.hypot(dx, dy);
}

/** Ширина перехода цели, экранные px (монотонный коэффициент 0→1 по глубине в области). */
export const MAGNET_RAMP_PX = 16;

export interface MagnetModes {
  /** Цель-вставка: родитель коридора, в котором указатель (вес wIns). */
  ins: string | null;
  wIns: number;
  /** Цель-прикрепление: узел, тело которого в допуске (вес wAtt). */
  att: string | null;
  wAtt: number;
  /** Цель, которую получит отпускание: режим с весом 1; иначе null (в зоне перехода цели нет). */
  targetId: string | null;
}

/**
 * 8.2.7 · единое правило цели (превью и отпускание — одна функция).
 * • Коридор важнее прикрепления: внутри коридора прикрепления нет (wAtt = 0).
 * • Прикрепление — тело узла в допуске мышь 8 / касание 20 экр. px; вес 1 у тела → 0 на границе допуска, умножен на (1 − wIns); удержание предыдущей цели — в поле допуска.
 * • Вставка — вес = 1 − d/16 экр. px до коридора. Вес прикрепления умножается на (1 − wIns): граница непрерывна.
 */
export function magnetModes(
  map: MindMapDoc,
  layout: MindLayoutResult,
  dragId: string,
  pointer: { x: number; y: number },
  zoom: number,
  previous: string | null,
  touch = false
): MagnetModes {
  const reach = (touch ? TARGET_REACH_PX.touch : TARGET_REACH_PX.mouse) / zoom;
  const ramp = MAGNET_RAMP_PX / zoom;
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  // 1) Коридор (вставка). Вдоль оси стека зазор — жёсткий; поперёк колонки вес растёт от её края внутрь (0 на краю, 1 на глубине ramp).
  //    Вне колонки вес 0: превью не меняется до входа в колонку (ТЗ: вне колонки смещение 0).
  let ins: string | null = null, wIns = 0;
  for (const r of corridorRects(map, layout, dragId)) {
    const along = r.axis === 'y' ? pointer.y : pointer.x;
    const a0 = r.axis === 'y' ? r.y0 : r.x0, a1 = r.axis === 'y' ? r.y1 : r.x1;
    if (!(along > a0 && along < a1)) continue;
    const cr = r.axis === 'y' ? pointer.x : pointer.y;
    const c0 = r.axis === 'y' ? r.x0 : r.y0, c1 = r.axis === 'y' ? r.x1 : r.y1;
    if (cr < c0 || cr > c1) continue;
    const w = clamp01(Math.min(cr - c0, c1 - cr) / ramp);
    if (w > wIns) { wIns = w; ins = r.pid; }
  }
  if (wIns === 0) ins = null;
  // 2) Прикрепление. Касание: зона веса 1 расширена на TOUCH_PAD_PX (компенсация пальца); допуск — reach.
  const pad = touch ? TOUCH_PAD_PX / zoom : 0;
  const eligible = (id: string) => !!layout.nodes[id] && id !== dragId && !isDescendant(map.nodes, dragId, id) && map.nodes[id]?.kind !== 'sticker';
  const dRaw = (id: string) => distanceToBody(pointer, layout.nodes[id]);
  const dEff = (id: string) => Math.max(0, dRaw(id) - pad);
  let att: string | null = null, dEffAtt = Infinity;
  const inside = layout.list.filter((n) => eligible(n.id) && dEff(n.id) === 0);
  if (inside.length) {
    att = (inside.find((n) => n.id === previous) ?? inside[0]).id;
    dEffAtt = 0;
  } else if (previous && eligible(previous) && dRaw(previous) <= reach) {
    att = previous; dEffAtt = dEff(previous);
  } else {
    for (const n of layout.list) {
      if (!eligible(n.id) || dRaw(n.id) > reach) continue;
      const d = dEff(n.id);
      if (d < dEffAtt) { att = n.id; dEffAtt = d; }
    }
  }
  // Решение владельца (ramp): вес 1 у тела → 0 на допуске, умножен на (1 − wIns).
  let wAtt = att ? clamp01(1 - dEffAtt / (reach - pad)) * (1 - wIns) : 0;
  // 8.2.7 · вход в колонку: в полосе колонки (поперёк — ширина колонки + допуск; вдоль — весь стек + высота тела) частичного прикрепления её братьев нет; полный вес у тела не подавляется.
  if (att && wAtt < 1 && columnBandRects(map, layout, dragId, zoom, touch).some((b) => b.members.has(att as string) && inRect(pointer, b.r))) wAtt = 0;
  // Отпускание — только цель с весом 1 (внутри тела или внутри коридора).
  const targetId = wIns === 1 ? ins : wAtt === 1 ? att : null;
  return {
    ins: wIns > 0 ? ins : null,
    wIns,
    att: wAtt > 0 ? att : null,
    wAtt,
    targetId,
  };
}

/** Совместимость: цель только при полном весе (ТЗ п.3: превью и отпускание — одна функция). */
export function findMagnetTarget(
  map: MindMapDoc,
  layout: MindLayoutResult,
  dragId: string,
  pointer: { x: number; y: number },
  zoom: number,
  previous: string | null,
  touch = false
): string | null {
  return magnetModes(map, layout, dragId, pointer, zoom, previous, touch).targetId;
}

/**
 * 8.2.7 · непрерывное превью у границы коридора: позиции соседей = база + wIns·(раскладка вставки − база) + wAtt·(раскладка прикрепления − база).
 * Перетаскиваемое поддерево и корень не интерполируются (стоят за указателем). Рёбра — от базы, их концы сдвигаются с узлами.
 */
export function blendMagnetLayouts(
  map: MindMapDoc,
  base: MindLayoutResult,
  ins: MindLayoutResult,
  att: MindLayoutResult,
  wIns: number,
  wAtt: number,
  draggedId: string
): MindLayoutResult {
  const fixed = new Set<string>([map.rootId]);
  const walk = (id: string) => { fixed.add(id); for (const c of map.nodes[id]?.children ?? []) walk(c); };
  walk(draggedId);
  const delta = (id: string) => ({
    x: wIns * ((ins.nodes[id]?.x ?? base.nodes[id].x) - base.nodes[id].x) + wAtt * ((att.nodes[id]?.x ?? base.nodes[id].x) - base.nodes[id].x),
    y: wIns * ((ins.nodes[id]?.y ?? base.nodes[id].y) - base.nodes[id].y) + wAtt * ((att.nodes[id]?.y ?? base.nodes[id].y) - base.nodes[id].y),
  });
  const shift = new Map<string, { x: number; y: number }>();
  const nodes: Record<string, LayoutNode> = { ...base.nodes };
  for (const id of Object.keys(base.nodes)) {
    if (fixed.has(id)) continue;
    const d = delta(id);
    if (d.x === 0 && d.y === 0) continue;
    shift.set(id, d);
    const n = base.nodes[id];
    nodes[id] = { ...n, x: n.x + d.x, y: n.y + d.y, lineY: n.lineY + d.y, inX: n.inX + d.x, outX: n.outX + d.x };
  }
  const list = base.list.map((n) => nodes[n.id]);
  const edges = base.edges.map((e) => {
    const p = shift.get(e.parentId), c = shift.get(e.childId);
    if (!p && !c) return e;
    return { ...e, x0: e.x0 + (p?.x ?? 0), y0: e.y0 + (p?.y ?? 0), x1: e.x1 + (c?.x ?? 0), y1: e.y1 + (c?.y ?? 0) };
  });
  return { nodes, list, edges, bounds: getLayoutBounds(list) };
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
