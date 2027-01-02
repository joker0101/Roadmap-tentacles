import type { MindMapDoc } from '../types/mindmap';
import { getLayoutBounds, type LayoutNode, type MindLayoutResult } from './mindLayout';
import { getLayoutMode } from './mapAppearance';

const GAP = { x: 12, y: 10 };
type Axis = 'x' | 'y';
type Point = { x: number; y: number };
const size = (n: LayoutNode, axis: Axis) => axis === 'x' ? n.width : n.height;
const middle = (n: LayoutNode, axis: Axis) => n[axis] + size(n, axis) / 2;

/** Separate moving rectangles while keeping parent IDs and the logical sibling order. */
export function resolveCollisions(
  layout: MindLayoutResult,
  map: MindMapDoc,
  lockedId?: string | null,
  motion?: Point,
  reference = layout
): MindLayoutResult {
  const list = layout.list.map((node) => ({ ...node }));
  const nodes = Object.fromEntries(list.map((n) => [n.id, n]));
  const ancestry = new Map<string, string[]>();
  const subtrees = new Map<string, LayoutNode[]>();
  const shifts = new Map<string, Point>();
  const pushed = new Set<string>();
  const direction: Axis | undefined = motion && Math.hypot(motion.x, motion.y) > 1
    ? Math.abs(motion.x) > Math.abs(motion.y) * 1.10 ? 'x' : 'y'
    : undefined;

  for (const n of list) {
    const path: string[] = [];
    const seen = new Set<string>();
    for (let id: string | null = n.id; id && !seen.has(id); id = map.nodes[id]?.parentId ?? null) {
      path.push(id);
      seen.add(id);
      const group = subtrees.get(id) ?? [];
      group.push(n);
      subtrees.set(id, group);
    }
    ancestry.set(n.id, path.reverse());
  }
  const locked = new Set((lockedId ? subtrees.get(lockedId) ?? [] : []).map((n) => n.id));
  // 8.2.0 · 4D-fix: узел с ручным смещением (его поставил пользователь) не выталкивается из своего места:
  // соседи обходят его, а не он соседей. Иначе отпущенный на пустом месте узел съезжал от коллизии с корнем/соседом.
  const mode = getLayoutMode(map);
  const pinned = new Set(list.filter((n) => {
    const node = map.nodes[n.id];
    if (!node) return false;
    const raw = node.parentId === null || mode === 'balanced' || mode === 'right' ? node.offset : node.layoutOffsets?.[mode];
    return !!raw && Number.isFinite(raw.x) && Number.isFinite(raw.y);
  }).map((n) => n.id));
  const fixed = (id: string) => id === map.rootId || locked.has(id) || pinned.has(id);
  const move = (n: LayoutNode, axis: Axis, amount: number) => {
    n[axis] += amount;
    if (axis === 'x') { n.inX += amount; n.outX += amount; } else n.lineY += amount;
    const shift = shifts.get(n.id) ?? { x: 0, y: 0 };
    shift[axis] += amount;
    shifts.set(n.id, shift);
  };

  const groupFor = (moving: LayoutNode, obstacle: LayoutNode, axis: Axis, sign: number) => {
    const group = [moving];
    // Carry the branch when it is safe to do so. In particular, moving an
    // ancestor may not displace a descendant that is under the pointer.
    for (const id of [...(ancestry.get(moving.id) ?? [])].reverse()) {
      const candidate = subtrees.get(id) ?? [];
      if (!candidate.length || candidate.some((n) => fixed(n.id) || n.id === obstacle.id)) break;
      if (id === moving.id) {
        group.splice(0, group.length, ...candidate);
        continue;
      }
      const obstacleBranch = ancestry.get(obstacle.id) ?? [];
      const parent = map.nodes[id]?.parentId;
      if (!parent || !obstacleBranch.includes(parent)) break;
      // Separate neighbouring groups only when their reference positions agree
      // with the displacement. Never exchange two groups on opposite sides.
      const a = reference.nodes[id] ?? nodes[id];
      const b = reference.nodes[obstacle.id] ?? obstacle;
      if ((middle(a, axis) - middle(b, axis)) * sign < 0) break;
      group.splice(0, group.length, ...candidate);
    }
    return group;
  };

  for (let pass = 0; pass < 10; pass++) {
    let changed = false;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (fixed(a.id) && fixed(b.id)) continue;
      const ax = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) + GAP.x;
      const ay = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) + GAP.y;
      if (ax <= .05 || ay <= .05) continue;

      const spreading = locked.has(a.id) || locked.has(b.id) || pushed.has(a.id) || pushed.has(b.id);
      const axis = spreading && direction ? direction : ax < ay * .83 ? 'x' : 'y';
      const ar = reference.nodes[a.id] ?? a, br = reference.nodes[b.id] ?? b;
      const aFirst = middle(ar, axis) <= middle(br, axis);
      let blocker = aFirst ? a : b;
      let mover = aFirst ? b : a;
      if (fixed(mover.id) || (!fixed(blocker.id) && (pushed.has(mover.id) && !pushed.has(blocker.id)))) {
        [mover, blocker] = [blocker, mover];
      }
      if (fixed(mover.id)) continue;

      const stableSide = (mover === a ? aFirst : !aFirst) ? -1 : 1;
      const sign = spreading && direction && motion && map.nodes[mover.id]?.parentId !== map.nodes[blocker.id]?.parentId
        ? Math.sign(motion[axis]) || stableSide
        : stableSide;
      const amount = sign > 0
        ? blocker[axis] + size(blocker, axis) + GAP[axis] - mover[axis]
        : blocker[axis] - size(mover, axis) - GAP[axis] - mover[axis];
      for (const node of groupFor(mover, blocker, axis, sign)) {
        move(node, axis, amount);
        if (spreading) pushed.add(node.id);
      }
      changed = true;
    }
    if (!changed) break;
  }
  if (!shifts.size) return layout;
  const edges = layout.edges.map((edge) => {
    const parent = shifts.get(edge.parentId), child = shifts.get(edge.childId);
    if (!parent && !child) return edge;
    return { ...edge, x0: edge.x0 + (parent?.x ?? 0), y0: edge.y0 + (parent?.y ?? 0), x1: edge.x1 + (child?.x ?? 0), y1: edge.y1 + (child?.y ?? 0) };
  });
  return { nodes, list, edges, bounds: getLayoutBounds(list) };
}