import { MindMapDoc } from '../types/mindmap';
import { MindLayoutResult, LayoutEdge, LayoutNode } from './mindLayout';
import { getNodeDepth, isDescendant } from './mindOps';

export interface FoldTransitionPlan {
  fromMap: MindMapDoc;
  toMap: MindMapDoc;
  from: MindLayoutResult;
  to: MindLayoutResult;
  roots: string[];
  direction: 'fold' | 'unfold';
  /** Total duration in ms; grows gently with the number of nested levels. */
  duration: number;
}

/** Duration per nesting level: fast, but each level is still readable. */
const LEVEL_MS = 190;
const LABEL_MS = 110;

export function createFoldTransitionPlan(
  fromMap: MindMapDoc,
  toMap: MindMapDoc,
  from: MindLayoutResult,
  to: MindLayoutResult
): FoldTransitionPlan | null {
  const candidates = Object.keys(fromMap.nodes).filter((id) => {
    const a = fromMap.nodes[id];
    const b = toMap.nodes[id];
    return Boolean(a && b && a.children.length && Boolean(a.collapsed) !== Boolean(b.collapsed));
  });
  let roots: string[];
  let direction: 'fold' | 'unfold';
  if (candidates.length === 0) {
    // Deleted branch: retract it into its surviving parent with the same fold storyboard.
    const visible = new Set(from.list.map((n) => n.id));
    const removedTops = Object.keys(fromMap.nodes).filter((id) => {
      const parentId = fromMap.nodes[id].parentId;
      return !toMap.nodes[id] && visible.has(id) && parentId !== null && Boolean(toMap.nodes[parentId]);
    });
    if (removedTops.length === 0) return null;
    roots = Array.from(new Set(removedTops.map((id) => fromMap.nodes[id].parentId as string)));
    direction = 'fold';
  } else {
    roots = candidates.filter(
      (id) => !candidates.some((other) => other !== id && isDescendant(fromMap.nodes, other, id))
    );
    direction = Boolean(toMap.nodes[roots[0]]?.collapsed) ? 'fold' : 'unfold';
  }
  const full = direction === 'fold' ? from : to;
  const fullMap = direction === 'fold' ? fromMap : toMap;
  const sparse = direction === 'fold' ? to : from;
  const sparseIds = new Set(sparse.list.map((n) => n.id));
  const levels = new Set<number>();
  for (const n of full.list) {
    if (!sparseIds.has(n.id) && roots.some((r) => isDescendant(fullMap.nodes, r, n.id))) {
      levels.add(getNodeDepth(fullMap.nodes, n.id));
    }
  }
  const duration = Math.min(1500, Math.max(1, levels.size) * LEVEL_MS + LABEL_MS / 2);
  return { fromMap, toMap, from, to, roots, direction, duration };
}

function clamp01(v: number) { return Math.max(0, Math.min(1, v)); }
function easeInOut(v: number) { const t = clamp01(v); return t * t * (3 - 2 * t); }

/**
 * "Tree growth" storyboard.
 *
 * Fold (reverse of growth):
 *   leaves first — the deepest level loses its labels, then its underline bars
 *   shrink toward their tentacle, then the tentacles retract into the parent;
 *   the next level follows, the main branch goes last.
 * Unfold: trunk first — the main tentacle grows out of its parent, then the
 *   underline bar extends, then the label appears; deeper levels follow.
 *
 * Nothing morphs toward a point and no dotted ghosts are drawn: every ribbon is
 * cut along its own trajectory (`reveal`), every bar along its own length
 * (`barReveal`).
 */
export function buildFoldTransitionLayout(plan: FoldTransitionPlan, progress: number): MindLayoutResult {
  const p = clamp01(progress);
  if (p >= 1) return plan.to;

  const fold = plan.direction === 'fold';
  const full = fold ? plan.from : plan.to;
  const fullMap = fold ? plan.fromMap : plan.toMap;
  const sparse = fold ? plan.to : plan.from;
  const sparseNodeIds = new Set(sparse.list.map((n) => n.id));

  // Levels of the vanishing nodes, relative order only.
  const vanishing = full.list.filter(
    (n) => !sparseNodeIds.has(n.id) && plan.roots.some((r) => isDescendant(fullMap.nodes, r, n.id))
  );
  const depthOf = (id: string) => getNodeDepth(fullMap.nodes, id);
  const levelList = Array.from(new Set(vanishing.map((n) => depthOf(n.id)))).sort((a, b) => a - b);
  const levelCount = Math.max(1, levelList.length);
  const totalMs = plan.duration;
  const nowMs = p * totalMs;

  // Each level owns one time slot. Fold: deepest slot first. Unfold: shallowest first.
  const slotOf = (depth: number) => {
    const idx = Math.max(0, levelList.indexOf(depth));
    return fold ? levelCount - 1 - idx : idx;
  };
  const slot = (plan.duration - LABEL_MS / 2) / levelCount;
  const slotStart = (depth: number) => slotOf(depth) * slot;

  // Three separate beats: label, underline, then ribbon. Opening reverses them.
  const phaseWindows = (depth: number) => {
    const s = slotStart(depth);
    const labelMs = slot * .22, barMs = slot * .24, tentacleMs = slot - labelMs - barMs;
    if (fold) {
      return {
        label: [s, s + labelMs],
        bar: [s + labelMs, s + labelMs + barMs],
        tentacle: [s + labelMs + barMs, s + slot],
      };
    }
    return {
      tentacle: [s, s + tentacleMs],
      bar: [s + tentacleMs, s + tentacleMs + barMs],
      label: [s + tentacleMs + barMs, s + slot],
    };
  };
  const local = (win: number[]) => clamp01((nowMs - win[0]) / Math.max(1, win[1] - win[0]));

  const nodes: Record<string, LayoutNode> = {};
  for (const n of full.list) {
    if (sparseNodeIds.has(n.id)) {
      nodes[n.id] = n;
      continue;
    }
    const win = phaseWindows(depthOf(n.id));
    const labelT = local(win.label);
    const barT = local(win.bar);
    nodes[n.id] = {
      ...n,
      visualOpacity: fold ? 1 - easeInOut(labelT) : easeInOut(labelT),
      barReveal: fold ? 1 - easeInOut(barT) : easeInOut(barT),
    };
  }

  const edges: LayoutEdge[] = full.edges.map((edge, index) => {
    if (sparseNodeIds.has(edge.childId)) return edge;
    const win = phaseWindows(depthOf(edge.childId));
    const t = local(win.tentacle);
    // A traveling squirm plus a breathing thickness pulse makes each retracting
    // or growing ribbon read like a living octopus arm rather than a sliding bar.
    const active = Math.sin(Math.PI * t);
    return {
      ...edge,
      reveal: fold ? 1 - easeInOut(t) : easeInOut(t),
      phase: active ? (fold ? -1 : 1) * (t * 3.3 + index * .16) : 0,
      visualWidth: 1 + .10 * Math.sin(nowMs / 79 + index * .8) * active,
    };
  });

  // The list drives rendering, so it must point at the animated node copies.
  const list = full.list.map((n) => nodes[n.id] ?? n);
  return { ...full, nodes, list, edges };
}
