import { nodeHasDue } from '@/collab/calendar';
import { MAX_DEPTH } from '../types/mindmap';
import {
  BranchColorId,
  COLOR_ORDER,
  MindMapDoc,
  MindNode,
  NodeSide,
  QuickFilter,
  uid,
} from '../types/mindmap';

export function isDescendant(
  nodes: Record<string, MindNode>,
  ancestorId: string,
  candidateId: string
): boolean {
  let cur: MindNode | undefined = nodes[candidateId];
  let guard = 0;
  while (cur && guard < 100) {
    if (cur.id === ancestorId) return true;
    cur = cur.parentId ? nodes[cur.parentId] : undefined;
    guard++;
  }
  return false;
}

/** Глубина узла: корень = 0. Подъём по parentId; повторный узел (цикл ссылок) останавливает подъём. */
export function getNodeDepth(nodes: Record<string, MindNode>, id: string): number {
  let depth = 0;
  const seen = new Set<string>();
  let cur = nodes[id];
  while (cur && cur.parentId && !seen.has(cur.id)) {
    seen.add(cur.id);
    depth++;
    cur = nodes[cur.parentId];
  }
  return depth;
}

/** Уровень узла: корень = 1 (как в «20 уровней»). */
export const getNodeLevel = (nodes: Record<string, MindNode>, id: string): number => getNodeDepth(nodes, id) + 1;

/** Можно ли создать ветку под узлом: узел существует и его уровень ниже MAX_DEPTH. */
/** 8.2.6 §8: стикер — лист; к нему не добавляются ветки, подзадачи и штурм. */
export const isStickerNode = (node: MindNode | undefined) => node?.kind === 'sticker';

export function canAddChild(nodes: Record<string, MindNode>, parentId: string): boolean {
  return Boolean(nodes[parentId]) && !isStickerNode(nodes[parentId]) && getNodeLevel(nodes, parentId) < MAX_DEPTH;
}

function pickNextRootColor(map: MindMapDoc, id = map.rootId): BranchColorId {
  const root = map.nodes[id];
  const used = root.children
    .map((cid) => map.nodes[cid]?.color)
    .filter((c): c is BranchColorId => Boolean(c));
  for (const c of COLOR_ORDER) {
    if (!used.includes(c)) return c;
  }
  return COLOR_ORDER[root.children.length % COLOR_ORDER.length];
}

function pickNextRootSide(map: MindMapDoc, id = map.rootId): NodeSide {
  const root = map.nodes[id];
  let left = 0;
  let right = 0;
  for (const cid of root.children) {
    if (map.nodes[cid]?.side === 'left') left++;
    else right++;
  }
  return right <= left ? 'right' : 'left';
}

export function addChildNode(
  map: MindMapDoc,
  parentId: string,
  opts: { text?: string; side?: NodeSide } = {}
): { map: MindMapDoc; newId: string } {
  const parent = map.nodes[parentId];
  if (!parent) return { map, newId: parentId };
  // Предел глубины: на уровне MAX_DEPTH ветки не создаются, карта возвращается без изменений.
  if (!canAddChild(map.nodes, parentId)) return { map, newId: parentId };

  const newId = uid('n');
  const isRootParent = parent.parentId === null;
  // Inherit task status if parent itself is a task or its children are tasks
  const siblingIsTask = parent.children.some((cid) => (map.nodes[cid]?.status ?? 'none') !== 'none');
  const status = parent.status !== 'none' || siblingIsTask ? 'todo' : 'none';

  const newNode: MindNode = {
    id: newId,
    parentId,
    text: opts.text ?? 'Новая ветка',
    children: [],
    status,
    side: isRootParent ? opts.side ?? pickNextRootSide(map, parentId) : undefined,
    color: isRootParent ? pickNextRootColor(map, parentId) : undefined,
    kind: parent.kind === '3d' || parent.kind === 'texturing' ? parent.kind : undefined,
  };

  return {
    newId,
    map: {
      ...map,
      nodes: {
        ...map.nodes,
        [parentId]: {
          ...parent,
          collapsed: false,
          children: [...parent.children, newId],
        },
        [newId]: newNode,
      },
      updatedAt: new Date().toISOString(),
    },
  };
}

export function addSiblingNode(
  map: MindMapDoc,
  nodeId: string,
  position: 'before' | 'after' = 'after'
): { map: MindMapDoc; newId: string } {
  const node = map.nodes[nodeId];
  if (!node || !node.parentId) {
    return addChildNode(map, node?.id ?? map.rootId);
  }
  const parent = map.nodes[node.parentId];
  if (!parent) return { map, newId: nodeId };

  const idx = parent.children.indexOf(nodeId);
  const insertIdx = position === 'before' ? Math.max(0, idx) : idx + 1;
  const newId = uid('n');
  const isRootChild = parent.parentId === null;

  const newNode: MindNode = {
    id: newId,
    parentId: parent.id,
    text: 'Новая ветка',
    children: [],
    status: node.status !== 'none' ? 'todo' : 'none',
    side: isRootChild ? node.side ?? 'right' : undefined,
    color: isRootChild ? pickNextRootColor(map, parent.id) : undefined,
    kind: node.kind === '3d' || node.kind === 'texturing' ? node.kind : undefined,
  };

  const nextChildren = [...parent.children];
  nextChildren.splice(insertIdx, 0, newId);

  return {
    newId,
    map: {
      ...map,
      nodes: {
        ...map.nodes,
        [parent.id]: { ...parent, children: nextChildren },
        [newId]: newNode,
      },
      updatedAt: new Date().toISOString(),
    },
  };
}

export function deleteNodeSubtree(
  map: MindMapDoc,
  nodeId: string
): { map: MindMapDoc; nextSelectedId: string; removedCount: number } {
  if (nodeId === map.rootId) {
    return { map, nextSelectedId: map.rootId, removedCount: 0 };
  }
  const target = map.nodes[nodeId];
  if (!target) return { map, nextSelectedId: map.rootId, removedCount: 0 };
  if (!target.parentId) {
    // An independent center: delete its whole subtree and remove it from centers.
    const descendants = new Set<string>();
    const collectAll = (id: string) => {
      descendants.add(id);
      (map.nodes[id]?.children ?? []).forEach(collectAll);
    };
    collectAll(nodeId);
    const nextNodes: Record<string, MindNode> = {};
    for (const [id, n] of Object.entries(map.nodes)) if (!descendants.has(id)) nextNodes[id] = n;
    return {
      nextSelectedId: map.rootId,
      removedCount: descendants.size,
      map: {
        ...map,
        nodes: nextNodes,
        centers: (map.centers ?? []).filter((id) => id !== nodeId),
        links: map.links.filter((l) => !descendants.has(l.fromId) && !descendants.has(l.toId)),
        updatedAt: new Date().toISOString(),
      },
    };
  }

  const toRemove = new Set<string>();
  const collect = (id: string) => {
    toRemove.add(id);
    const n = map.nodes[id];
    if (!n) return;
    for (const cid of n.children) collect(cid);
  };
  collect(nodeId);

  const parent = map.nodes[target.parentId];
  const oldIdx = parent.children.indexOf(nodeId);
  const remaining = parent.children.filter((cid) => cid !== nodeId);
  const nextSelectedId =
    remaining[Math.min(oldIdx, remaining.length - 1)] ?? parent.id;

  const nextNodes: Record<string, MindNode> = {};
  for (const [id, n] of Object.entries(map.nodes)) {
    if (!toRemove.has(id)) nextNodes[id] = n;
  }
  nextNodes[parent.id] = { ...parent, children: remaining };

  const nextLinks = map.links.filter(
    (l) => !toRemove.has(l.fromId) && !toRemove.has(l.toId)
  );

  return {
    nextSelectedId,
    removedCount: toRemove.size,
    map: {
      ...map,
      nodes: nextNodes,
      links: nextLinks,
      updatedAt: new Date().toISOString(),
    },
  };
}

export function duplicateNodeSubtree(
  map: MindMapDoc,
  nodeId: string
): { map: MindMapDoc; newId: string } {
  const source = map.nodes[nodeId];
  if (!source || !source.parentId) return { map, newId: nodeId };
  const parent = map.nodes[source.parentId];
  if (!parent) return { map, newId: nodeId };

  const nextNodes: Record<string, MindNode> = { ...map.nodes };

  const cloneRec = (id: string, newParentId: string, isTop: boolean): string => {
    const orig = map.nodes[id];
    const copyId = uid('n');
    const copyChildren = orig.children.map((cid) => cloneRec(cid, copyId, false));
    nextNodes[copyId] = {
      ...orig,
      id: copyId,
      parentId: newParentId,
      text: isTop ? `${orig.text} (копия)` : orig.text,
      children: copyChildren,
    };
    return copyId;
  };

  const newRootId = cloneRec(nodeId, parent.id, true);
  const idx = parent.children.indexOf(nodeId);
  const nextChildren = [...parent.children];
  nextChildren.splice(idx + 1, 0, newRootId);
  nextNodes[parent.id] = { ...parent, children: nextChildren };

  return {
    newId: newRootId,
    map: { ...map, nodes: nextNodes, updatedAt: new Date().toISOString() },
  };
}

export type DropPlacement = 'inside' | 'before' | 'after' | 'root-left' | 'root-right';

export function moveNode(
  map: MindMapDoc,
  dragId: string,
  targetId: string,
  placement: DropPlacement
): MindMapDoc {
  if (dragId === map.rootId || dragId === targetId) return map;
  if (isDescendant(map.nodes, dragId, targetId)) return map;

  const dragNode = map.nodes[dragId];
  const targetNode = map.nodes[targetId];
  if (!dragNode || !dragNode.parentId || !targetNode) return map;

  const oldParent = map.nodes[dragNode.parentId];
  if (!oldParent) return map;

  const nextNodes: Record<string, MindNode> = { ...map.nodes };
  nextNodes[oldParent.id] = {
    ...oldParent,
    children: oldParent.children.filter((cid) => cid !== dragId),
  };

  let newParentId = targetId;
  let newSide: NodeSide | undefined = undefined;
  let insertIndex: number | null = null;

  if (placement === 'root-left' || placement === 'root-right') {
    newParentId = map.rootId;
    newSide = placement === 'root-left' ? 'left' : 'right';
  } else if (placement === 'inside') {
    newParentId = targetId;
    if (targetId === map.rootId) {
      newSide = dragNode.side ?? 'right';
    }
  } else {
    if (!targetNode.parentId) {
      newParentId = map.rootId;
      newSide = dragNode.side ?? 'right';
    } else {
      newParentId = targetNode.parentId;
      const freshParent = nextNodes[newParentId];
      const idx = freshParent.children.indexOf(targetId);
      insertIndex = placement === 'before' ? Math.max(0, idx) : idx + 1;
      if (newParentId === map.rootId) {
        newSide = targetNode.side ?? 'right';
      }
    }
  }

  const newParent = nextNodes[newParentId];
  const updatedChildren = [...newParent.children];
  if (insertIndex === null) updatedChildren.push(dragId);
  else updatedChildren.splice(insertIndex, 0, dragId);

  nextNodes[newParentId] = {
    ...newParent,
    collapsed: false,
    children: updatedChildren,
  };

  // Preserve a nice color when promoting to direct child of root
  const promotedColor =
    newParentId === map.rootId && !dragNode.color ? pickNextRootColor(map) : dragNode.color;

  nextNodes[dragId] = {
    ...dragNode,
    parentId: newParentId,
    side: newParentId === map.rootId ? newSide ?? 'right' : undefined,
    color: promotedColor,
  };

  return { ...map, nodes: nextNodes, updatedAt: new Date().toISOString() };
}

export function reorderSibling(
  map: MindMapDoc,
  nodeId: string,
  dir: -1 | 1
): MindMapDoc {
  const node = map.nodes[nodeId];
  if (!node || !node.parentId) return map;
  const parent = map.nodes[node.parentId];
  if (!parent) return map;

  // For root children in balanced mode, reorder within the same side
  if (parent.id === map.rootId && map.layout === 'balanced') {
    const mySide = node.side ?? 'right';
    const sameSideIndices = parent.children
      .map((cid, idx) => ({ cid, idx, side: map.nodes[cid]?.side ?? 'right' }))
      .filter((x) => x.side === mySide);
    const pos = sameSideIndices.findIndex((x) => x.cid === nodeId);
    const targetPos = pos + dir;
    if (pos < 0 || targetPos < 0 || targetPos >= sameSideIndices.length) return map;
    const next = [...parent.children];
    const iA = sameSideIndices[pos].idx;
    const iB = sameSideIndices[targetPos].idx;
    [next[iA], next[iB]] = [next[iB], next[iA]];
    return {
      ...map,
      nodes: { ...map.nodes, [parent.id]: { ...parent, children: next } },
      updatedAt: new Date().toISOString(),
    };
  }

  const idx = parent.children.indexOf(nodeId);
  const nextIdx = idx + dir;
  if (idx < 0 || nextIdx < 0 || nextIdx >= parent.children.length) return map;
  const next = [...parent.children];
  [next[idx], next[nextIdx]] = [next[nextIdx], next[idx]];
  return {
    ...map,
    nodes: { ...map.nodes, [parent.id]: { ...parent, children: next } },
    updatedAt: new Date().toISOString(),
  };
}

export function setBranchCollapsedDeep(
  map: MindMapDoc,
  nodeId: string,
  collapsed: boolean,
  maxExpandDepth = 99
): MindMapDoc {
  const nextNodes = { ...map.nodes };
  const walk = (id: string, depth: number) => {
    const n = nextNodes[id];
    if (!n) return;
    if (n.children.length > 0) {
      nextNodes[id] = {
        ...n,
        collapsed: collapsed ? true : depth >= maxExpandDepth,
      };
    }
    for (const cid of n.children) walk(cid, depth + 1);
  };
  walk(nodeId, getNodeDepth(map.nodes, nodeId));
  return { ...map, nodes: nextNodes, updatedAt: new Date().toISOString() };
}

export function computeFilterHighlight(
  map: MindMapDoc,
  query: string,
  quickFilter: QuickFilter
): {
  active: boolean;
  matches: Set<string>;
  ancestors: Set<string>;
} {
  const q = query.trim().toLowerCase();
  const active = q.length > 0 || quickFilter !== 'all';
  const matches = new Set<string>();
  const ancestors = new Set<string>();

  if (!active) return { active: false, matches, ancestors };

  const isMatch = (n: MindNode): boolean => {
    if ((quickFilter === 'overdue' || quickFilter === 'soon') && !nodeHasDue(n, quickFilter)) return false;
    if (n.id === map.rootId && quickFilter !== 'overdue' && quickFilter !== 'soon') return false;
    if (quickFilter === 'active' && n.status !== 'in_progress' && n.status !== 'blocked') {
      return false;
    }
    if (quickFilter === 'blocked' && n.status !== 'blocked') {
      return false;
    }
    if (quickFilter === 'done' && n.status !== 'done') {
      return false;
    }
    if (q) {
      const hay = `${n.text} ${n.note || ''} ${n.meta || ''} ${(n.tasks ?? []).map((t) => t.text).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  for (const n of Object.values(map.nodes)) {
    if (isMatch(n)) {
      matches.add(n.id);
      let pid = n.parentId;
      let guard = 0;
      while (pid && guard < 100) {
        ancestors.add(pid);
        pid = map.nodes[pid]?.parentId ?? null;
        guard++;
      }
    }
  }

  return { active: true, matches, ancestors };
}


/** Add an independent center (another project/subproject) to the same map. */
export function addCenter(
  map: MindMapDoc,
  text: string,
  position: { x: number; y: number }
): { map: MindMapDoc; newId: string } {
  const newId = uid('center');
  const usedColors = [map.rootId, ...(map.centers ?? [])]
    .map((id) => map.nodes[id]?.color)
    .filter((c): c is BranchColorId => Boolean(c));
  const color: BranchColorId = COLOR_ORDER.find((c) => !usedColors.includes(c)) ?? COLOR_ORDER[(map.centers?.length ?? 0) % COLOR_ORDER.length];
  const center: MindNode = {
    id: newId,
    parentId: null,
    text: text.trim() || 'Новый центр',
    children: [],
    status: 'none',
    color,
    offset: position,
  };
  return {
    newId,
    map: {
      ...map,
      centers: [...(map.centers ?? []).filter((id) => id !== map.rootId && Boolean(map.nodes[id])), newId],
      nodes: { ...map.nodes, [newId]: center },
      updatedAt: new Date().toISOString(),
    },
  };
}
