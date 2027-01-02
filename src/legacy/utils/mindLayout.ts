import { dueState, dueText, isFinished, ownTasks } from '@/collab/deadlines';
import {
  BRANCH_COLORS,
  BranchColorId,
  LayoutMode,
  MindNode,
  MapAppearance,
  MindMapDoc,
  NodeSide,
} from '../types/mindmap';
import { getAppearance, getLayoutMode, MAP_FONT, MONO_MAP_FONT } from './mapAppearance';
import { getRingSize } from '../components/ProgressRing';
import type { BranchRoute } from './branchGeometry';

/** 8.08: размеры узлов зависят от устройства (мобильный/планшет/десктоп). */
export type LayoutDevice = 'mobile' | 'tablet' | 'desktop';
export function getLayoutDevice(): LayoutDevice {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 768) return 'mobile';
  if (w <= 1024) return 'tablet';
  return 'desktop';
}

export { buildSmoothBranchLine, buildTaperedBranchPath } from './branchGeometry';

export interface LayoutNode {
  id: string;
  node: MindNode;
  centerId: string;
  depth: number;
  side: NodeSide | 'center';
  colorId: BranchColorId;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Y coordinate of the horizontal underline (or vertical center for root) */
  lineY: number;
  /** X where the incoming branch attaches */
  inX: number;
  /** X where outgoing child branches start */
  outX: number;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  lines: string[];
  underlineWidth: number;
  /** Vertical space reserved for attachment thumbnails above the label. */
  thumbHeight: number;
  hiddenDescendants: number;
  visualOpacity?: number;
  visualScale?: number;
  /** Visible fraction of the underline bar, measured from the tentacle side. */
  barReveal?: number;
}

export interface LayoutEdge {
  parentId: string;
  childId: string;
  colorId: BranchColorId;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r0: number;
  r1: number;
  depth: number;
  route?: BranchRoute;
  onSpine?: boolean;
  visualOpacity?: number;
  /** Доля ленты, видимая от головы (0..1) — для покадрового втягивания. */
  reveal?: number;
  /** Phase of the octopus-like squirm used during folding / selection. */
  phase?: number;
  /** Momentary thickness multiplier for the breathing animation. */
  visualWidth?: number;
}

export interface MindLayoutResult {
  nodes: Record<string, LayoutNode>;
  list: LayoutNode[];
  edges: LayoutEdge[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
}

export interface TaskRollup {
  done: number;
  total: number;
  blocked: number;
  inProgress: number;
  nodesDone: number;
  nodes: number;
  tasksDone: number;
  tasks: number;
  /** Кольцо узла: только он сам, без ветки. */
  ring?: { done: number; total: number };
}

export function getNodeOffset(node: MindNode, mode: LayoutMode) {
  const value = node.parentId === null || mode === 'balanced' || mode === 'right' ? node.offset : node.layoutOffsets?.[mode];
  return value && Number.isFinite(value.x) && Number.isFinite(value.y) ? value : { x: 0, y: 0 };
}

export function withNodeOffset(node: MindNode, mode: LayoutMode, offset?: { x: number; y: number }): MindNode {
  if (node.parentId === null || mode === 'balanced' || mode === 'right') return { ...node, offset };
  return { ...node, layoutOffsets: { ...node.layoutOffsets, [mode]: offset } };
}

export function getLayoutBounds(list: LayoutNode[]): MindLayoutResult['bounds'] {
  if (!list.length) return { minX: -100, minY: -100, maxX: 100, maxY: 100, width: 200, height: 200 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const node of list) {
    minX = Math.min(minX, node.x - 24);
    maxX = Math.max(maxX, node.x + node.width + 24);
    const rootControl = node.depth === 0 && node.node.children.length ? 36 : 18;
    minY = Math.min(minY, node.y - rootControl);
    maxY = Math.max(maxY, node.y + node.height + rootControl);
  }
  return { minX, minY, maxX, maxY, width: Math.max(100, maxX - minX), height: Math.max(100, maxY - minY) };
}

let measureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  return measureCtx;
}

const FONT_FAMILY =
  '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';

export function measureWrappedText(
  text: string,
  fontSize: number,
  fontWeight: number,
  maxWidth: number,
  fontFamily = FONT_FAMILY
): { lines: string[]; maxLineWidth: number } {
  const ctx = getMeasureCtx();
  const safeText = text.length > 0 ? text : ' ';

  const measure = (str: string): number => {
    if (!ctx) return str.length * fontSize * 0.58;
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    return ctx.measureText(str).width * 1.03;
  };

  const paragraphs = safeText.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean).flatMap((word) => {
      if (measure(word) <= maxWidth) return [word];
      const chunks: string[] = [];
      let chunk = '';
      for (const char of word) {
        if (chunk && measure(chunk + char) > maxWidth) {
          chunks.push(chunk);
          chunk = '';
        }
        chunk += char;
      }
      return [...chunks, chunk];
    });
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }

  let maxLineWidth = 0;
  for (const line of lines) {
    const w = measure(line);
    if (w > maxLineWidth) maxLineWidth = w;
  }

  return {
    lines,
    maxLineWidth: Math.min(Math.max(maxLineWidth, 28), maxWidth + 6),
  };
}

export function countDescendants(
  nodes: Record<string, MindNode>,
  id: string
): number {
  const n = nodes[id];
  if (!n) return 0;
  let total = 0;
  for (const cid of n.children) {
    total += 1 + countDescendants(nodes, cid);
  }
  return total;
}

/**
 * Готовность: отмеченные задачи из всех задач дерева. Задач нет нигде — доля узлов со статусом «готово».
 * Центр в узлы не входит: иначе карта без задач никогда не дошла бы до 100%.
 */
export function readiness(parts: TaskRollup[]): TaskRollup {
  const r: TaskRollup = { done: 0, total: 0, blocked: 0, inProgress: 0, nodesDone: 0, nodes: 0, tasksDone: 0, tasks: 0 };
  for (const p of parts) { r.blocked += p.blocked; r.inProgress += p.inProgress; r.nodesDone += p.nodesDone; r.nodes += p.nodes; r.tasksDone += p.tasksDone; r.tasks += p.tasks; }
  return { ...r, done: r.tasks ? r.tasksDone : r.nodesDone, total: r.tasks || r.nodes };
}
/** 100 — только когда закрыто всё: 199 из 200 это 99%. */
export const percentOf = ({ done, total }: { done: number; total: number }) => (!total ? 0 : done >= total ? 100 : Math.min(99, Math.round(done / total * 100)));

/**
 * Кольцо: задачи самого узла. Если их нет, но есть дочерние узлы («подзадачи» в меню),
 * считаются только прямые дочерние, без спуска в ветку. У листа без задач кольца нет.
 */
export function ringOf(node: MindNode, nodes: Record<string, MindNode>): { done: number; total: number } | undefined {
  const own = ownTasks(node);
  if (own.total) return own;
  const kids = node.children.map((id) => nodes[id]).filter(Boolean);
  return kids.length ? { done: kids.filter(isFinished).length, total: kids.length } : undefined;
}

export function computeTaskStats(
  nodes: Record<string, MindNode>,
  rootId: string
): Record<string, TaskRollup> {
  const result: Record<string, TaskRollup> = {};
  const walk = (id: string): TaskRollup => {
    const n = nodes[id];
    if (!n) return readiness([]);
    const own = ownTasks(n), node = id === rootId ? 0 : 1, ring = ringOf(n, nodes);
    const sum = readiness([
      { done: 0, total: 0, blocked: n.status === 'blocked' ? 1 : 0, inProgress: n.status === 'in_progress' ? 1 : 0, nodesDone: node && n.status === 'done' ? 1 : 0, nodes: node, tasksDone: own.done, tasks: own.total },
      ...n.children.map(walk),
    ]);
    return (result[id] = ring ? { ...sum, ring } : sum);
  };
  walk(rootId);
  return result;
}

export function computeWorkspaceStats(map: MindMapDoc): Record<string, TaskRollup> {
  const result = computeTaskStats(map.nodes, map.rootId);
  for (const id of map.centers ?? []) if (id !== map.rootId && map.nodes[id]) Object.assign(result, computeTaskStats(map.nodes, id));
  return result;
}

export const getDueLabel = (node: MindNode) => (node.dueAt && dueState(node) !== 'done' ? dueText(node.dueAt) : null);

export function getResolvedColor(
  nodes: Record<string, MindNode>,
  id: string
): BranchColorId {
  let cur: MindNode | undefined = nodes[id];
  let guard = 0;
  while (cur && guard < 30) {
    if (cur.color && BRANCH_COLORS[cur.color]) return cur.color;
    cur = cur.parentId ? nodes[cur.parentId] : undefined;
    guard++;
  }
  return 'cyan';
}

interface NodeMetrics {
  width: number;
  height: number;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  lines: string[];
  underlineWidth: number;
  /** Height of the thumbnail strip drawn above the label (0 when none). */
  thumbHeight: number;
}

export const THUMB_SIZE = 44;
export const THUMB_GAP = 4;
export const THUMB_MAX = 4;

export function imageAttachments(node: MindNode) {
  // Для 3D-модели на карте показываем миниатюру: она лежит внутри зашифрованного узла.
  const images = (node.attachments ?? []).filter((a) => a.kind === 'image' || a.thumb)
    .map((a) => (a.kind === 'image' ? a : { ...a, dataUrl: a.thumb as string, fk: undefined, kind: 'image' as const }));
  const videos = (node.videos ?? [])
    .filter((video) => Boolean(video.thumbUrl))
    .map((video) => ({
      id: `video-${video.provider}-${video.id}`,
      name: video.title || video.url,
      mime: 'image/*',
      size: 0,
      dataUrl: video.thumbUrl as string,
      kind: 'image' as const,
      addedAt: video.addedAt,
    }));
  return [...images, ...videos].slice(0, THUMB_MAX);
}

function getTypography(depth: number, device: LayoutDevice = 'desktop') {
  // Мобильный (<768px): текст 16px+, узлы крупные. Планшет (768–1024px): крупнее десктопа.
  if (device === 'mobile') {
    if (depth === 0) return { fontSize: 18, fontWeight: 700, lineHeight: 23, maxWidth: 195, underlineWidth: 0 };
    if (depth === 1) return { fontSize: 16, fontWeight: 600, lineHeight: 20.5, maxWidth: 190, underlineWidth: 3.2 };
    if (depth === 2) return { fontSize: 16, fontWeight: 500, lineHeight: 20.5, maxWidth: 220, underlineWidth: 2.2 };
    return { fontSize: 16, fontWeight: 400, lineHeight: 20.5, maxWidth: 235, underlineWidth: 1.5 };
  }
  if (device === 'tablet') {
    if (depth === 0) return { fontSize: 17.5, fontWeight: 700, lineHeight: 22, maxWidth: 195, underlineWidth: 0 };
    if (depth === 1) return { fontSize: 15, fontWeight: 600, lineHeight: 19, maxWidth: 190, underlineWidth: 3.2 };
    if (depth === 2) return { fontSize: 14.5, fontWeight: 500, lineHeight: 18.5, maxWidth: 220, underlineWidth: 2.2 };
    return { fontSize: 14, fontWeight: 400, lineHeight: 18, maxWidth: 235, underlineWidth: 1.5 };
  }
  if (depth === 0) {
    return { fontSize: 16.5, fontWeight: 700, lineHeight: 21, maxWidth: 195, underlineWidth: 0 };
  }
  if (depth === 1) {
    return { fontSize: 14, fontWeight: 600, lineHeight: 18, maxWidth: 190, underlineWidth: 3.2 };
  }
  if (depth === 2) {
    return { fontSize: 13, fontWeight: 500, lineHeight: 17, maxWidth: 220, underlineWidth: 2.2 };
  }
  return { fontSize: 12.5, fontWeight: 400, lineHeight: 16.5, maxWidth: 235, underlineWidth: 1.5 };
}

/** 8.2.6 §8: стикер. Текст переносится по ширине записки (как у узлов), видно до STICKER_MAX_LINES строк, дальше «ещё N». */
export const STICKER_FONT_SIZE = 11;
export const STICKER_LINE_H = 14;
export const STICKER_MAX_LINES = 9;
export const STICKER_MIN_W = 240;
export const STICKER_PAD = 12;

/** Строки записки: каждое предложение переносится по доступной ширине. Детерминировано для раскладки и отрисовки. */
export function stickerLines(items: string[] | undefined, width: number): string[] {
  if (!items?.length) return [];
  const maxWidth = Math.max(40, width - 2 * STICKER_PAD);
  const out: string[] = [];
  for (const item of items) out.push(...measureWrappedText(item, STICKER_FONT_SIZE, 500, maxWidth).lines);
  return out;
}

/** Высота блока записки по числу строк (включая строку «ещё N»). */
export function stickerBlockHeight(lineCount: number): number {
  if (lineCount <= 0) return 0;
  return 12 + Math.min(lineCount, STICKER_MAX_LINES) * STICKER_LINE_H + (lineCount > STICKER_MAX_LINES ? STICKER_LINE_H : 0);
}

function computeMetrics(
  node: MindNode,
  depth: number,
  stats: Record<string, TaskRollup>,
  appearance: MapAppearance,
  device: LayoutDevice = getLayoutDevice()
): NodeMetrics {
  const base = getTypography(depth, device);
  const ringSize = getRingSize(device);
  const typo = { ...base, fontSize: base.fontSize * appearance.fontScale, lineHeight: base.lineHeight * appearance.fontScale };
  const fontFamily = appearance.style === 'blueprint' ? MONO_MAP_FONT : MAP_FONT;

  if (depth === 0) {
    const measured = measureWrappedText(node.text, typo.fontSize, typo.fontWeight, typo.maxWidth, fontFamily);
    const hasMeta = Boolean(node.meta);
    const hasProgress = (stats[node.id]?.total ?? 0) > 0;
    const width = Math.max(190, Math.ceil(measured.maxLineWidth) + 74);
    const textH = measured.lines.length * typo.lineHeight;
    const extraH = (hasMeta ? 16 : 0) + (hasProgress ? 12 : 0);
    const height = Math.max(60, textH + 28 + extraH);
    return { ...typo, lines: measured.lines, width, height, thumbHeight: 0 };
  }

  // Reserve small horizontal space for inline adornments (status dot, emoji, progress pill, note icon)
  let adornWidth = 14; // horizontal inner padding
  if (node.status !== 'none') adornWidth += 20;
  if (node.icon || node.customIcon || node.customSvg) adornWidth += 20;
  if ((node.attachments?.length ?? 0) + (node.videos?.length ?? 0) > 0) adornWidth += 17;
  const ring = stats[node.id]?.ring, due = getDueLabel(node);
  if (ring) adornWidth += ringSize + 6;
  if (due) adornWidth += due.length * 6.5 + 16;
  if (node.note && node.note.trim().length > 0) adornWidth += 16;

  const measured = measureWrappedText(node.text, typo.fontSize, typo.fontWeight, typo.maxWidth, fontFamily);
  const thumbs = appearance.thumbnails ? imageAttachments(node) : [];
  const thumbHeight = thumbs.length ? THUMB_SIZE + THUMB_GAP + 2 : 0;
  const thumbsWidth = thumbs.length ? thumbs.length * THUMB_SIZE + (thumbs.length - 1) * THUMB_GAP + 8 : 0;
  // Мобильный: узлы мин. 60×60. Планшет: крупнее десктопа.
  const minW = device === 'mobile' ? 60 : device === 'tablet' ? 56 : 58;
  const minH = device === 'mobile' ? 60 : device === 'tablet' ? 48 : 26;
  const width = Math.max(minW, Math.ceil(measured.maxLineWidth) + adornWidth, thumbsWidth);
  const padTop = depth === 1 ? 6 : 4;
  const padBottom = depth === 1 ? 8 : 6;
  // 8.08: на телефоне и планшете узел всегда не ниже минимума (60 / 48), даже с кольцом.
  // Стикер: записка шириной не меньше STICKER_MIN_W; предложения переносятся по этой ширине.
  const isSticker = node.kind === 'sticker';
  const finalWidth = isSticker ? Math.max(width, STICKER_MIN_W) : width;
  const stickerH = isSticker ? stickerBlockHeight(stickerLines(node.stickerItems, finalWidth).length) : 0;
  const height = Math.max(device === 'desktop' ? (ring ? ringSize + 8 : minH) : Math.max(minH, ring ? ringSize + 8 : 0), measured.lines.length * typo.lineHeight + padTop + padBottom) + thumbHeight + stickerH;

  return { ...typo, lines: measured.lines, width: finalWidth, height, thumbHeight };
}

function getHorizontalGap(parentDepth: number): number {
  if (parentDepth === 0) return 48;
  if (parentDepth === 1) return 36;
  return 28;
}

function getVerticalGap(depth: number): number {
  if (depth === 1) return 20;
  if (depth === 2) return 9;
  return 5;
}

function getStemRadii(parentDepth: number): { r0: number; r1: number } {
  if (parentDepth === 0) return { r0: 5.8, r1: 1.7 };
  if (parentDepth === 1) return { r0: 2.3, r1: 1.15 };
  if (parentDepth === 2) return { r0: 1.35, r1: 0.78 };
  return { r0: 0.95, r1: 0.72 };
}

function computeTreeLayout(
  nodes: Record<string, MindNode>,
  rootId: string,
  layout: LayoutMode,
  stats: Record<string, TaskRollup>,
  forceExpandIds?: Set<string>,
  appearanceInput?: Partial<MapAppearance>
): MindLayoutResult {
  const appearance = getAppearance({ appearance: appearanceInput });
  if (layout !== 'balanced' && layout !== 'right') {
    return computeSectionLayout(nodes, rootId, layout, stats, forceExpandIds, appearance);
  }
  const root = nodes[rootId];
  if (!root) {
    return {
      nodes: {},
      list: [],
      edges: [],
      bounds: { minX: -100, minY: -100, maxX: 100, maxY: 100, width: 200, height: 200 },
    };
  }

  const metricsMap = new Map<string, NodeMetrics>();
  const subtreeHeightMap = new Map<string, number>();

  const isExpanded = (n: MindNode): boolean => {
    if (n.children.length === 0) return false;
    if (forceExpandIds && forceExpandIds.has(n.id)) return true;
    return !n.collapsed;
  };

  const measureSubtree = (id: string, depth: number): number => {
    const n = nodes[id];
    if (!n) return 0;
    const m = computeMetrics(n, depth, stats, appearance);
    metricsMap.set(id, m);

    if (!isExpanded(n)) {
      subtreeHeightMap.set(id, m.height);
      return m.height;
    }

    const vGap = getVerticalGap(depth + 1);
    let sum = 0;
    const validChildren = n.children.filter((cid) => Boolean(nodes[cid]));
    validChildren.forEach((cid, idx) => {
      sum += measureSubtree(cid, depth + 1);
      if (idx > 0) sum += vGap;
    });

    const totalH = Math.max(m.height, sum);
    subtreeHeightMap.set(id, totalH);
    return totalH;
  };

  const rootMetrics = computeMetrics(root, 0, stats, appearance);
  metricsMap.set(rootId, rootMetrics);

  const rootExpanded = !root.collapsed || Boolean(forceExpandIds?.has(rootId));
  const rootChildren = rootExpanded ? root.children.filter((cid) => Boolean(nodes[cid])) : [];
  const rightIds: string[] = [];
  const leftIds: string[] = [];

  if (layout === 'right') {
    rightIds.push(...rootChildren);
  } else {
    rootChildren.forEach((cid, idx) => {
      const child = nodes[cid];
      const side: NodeSide = child.side ?? (idx % 2 === 0 ? 'right' : 'left');
      if (side === 'left') leftIds.push(cid);
      else rightIds.push(cid);
    });
  }

  const l1Gap = getVerticalGap(1);
  const rightHeights = rightIds.map((id) => measureSubtree(id, 1));
  const leftHeights = leftIds.map((id) => measureSubtree(id, 1));

  const rightTotalH =
    rightHeights.reduce((a, b) => a + b, 0) + Math.max(0, rightHeights.length - 1) * l1Gap;
  const leftTotalH =
    leftHeights.reduce((a, b) => a + b, 0) + Math.max(0, leftHeights.length - 1) * l1Gap;

  const layoutNodes: Record<string, LayoutNode> = {};
  const list: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];

  // Place root centered at (0, 0)
  const rootX = -rootMetrics.width / 2;
  const rootY = -rootMetrics.height / 2;
  const rootLayout: LayoutNode = {
    id: rootId,
    node: root,
    centerId: rootId,
    depth: 0,
    side: 'center',
    colorId: root.color ?? 'cyan',
    x: rootX,
    y: rootY,
    width: rootMetrics.width,
    height: rootMetrics.height,
    lineY: 0,
    inX: 0,
    outX: 0,
    fontSize: rootMetrics.fontSize,
    fontWeight: rootMetrics.fontWeight,
    lineHeight: rootMetrics.lineHeight,
    lines: rootMetrics.lines,
    underlineWidth: 0,
    thumbHeight: 0,
    hiddenDescendants: !rootExpanded ? countDescendants(nodes, rootId) : 0,
  };
  layoutNodes[rootId] = rootLayout;
  list.push(rootLayout);

  const placeSubtree = (
    id: string,
    depth: number,
    side: NodeSide,
    inheritedColor: BranchColorId,
    anchorX: number,
    bandTop: number,
    bandHeight: number,
    parentId: string,
    parentOutX: number,
    parentLineY: number
  ) => {
    const n = nodes[id];
    const m = metricsMap.get(id);
    if (!n || !m) return;

    const colorId = n.color && BRANCH_COLORS[n.color] ? n.color : inheritedColor;
    const { x: offsetX, y: offsetY } = getNodeOffset(n, layout);
    const x = (side === 'right' ? anchorX : anchorX - m.width) + offsetX;
    const expanded = isExpanded(n);
    const validChildren = n.children.filter((cid) => Boolean(nodes[cid]));

    // Vertically center the node inside its subtree band
    const y = bandTop + (bandHeight - m.height) / 2 + offsetY;
    const lineY = y + m.height - Math.max(1.5, m.underlineWidth / 2);
    const inX = side === 'right' ? x : x + m.width;
    const outX = side === 'right' ? x + m.width : x;

    const ln: LayoutNode = {
      id,
      node: n,
      centerId: rootId,
      depth,
      side,
      colorId,
      x,
      y,
      width: m.width,
      height: m.height,
      lineY,
      inX,
      outX,
      fontSize: m.fontSize,
      fontWeight: m.fontWeight,
      lineHeight: m.lineHeight,
      lines: m.lines,
      underlineWidth: m.underlineWidth,
      thumbHeight: m.thumbHeight,
      hiddenDescendants: !expanded && validChildren.length > 0 ? countDescendants(nodes, id) : 0,
    };
    layoutNodes[id] = ln;
    list.push(ln);

    const { r0 } = getStemRadii(depth - 1);
    const parent = layoutNodes[parentId];
    const geometricRight = x + m.width / 2 >= parent.x + parent.width / 2;
    edges.push({
      parentId,
      childId: id,
      colorId,
      x0: parentId === rootId ? parentOutX : geometricRight ? parent.x + parent.width : parent.x,
      y0: parentLineY,
      x1: geometricRight ? x : x + m.width,
      y1: lineY,
      r0: parentId === rootId ? r0 : parent.underlineWidth / 2,
      r1: m.underlineWidth / 2,
      depth: depth - 1,
      route: 'horizontal',
    });

    if (!expanded || validChildren.length === 0) return;

    const vGap = getVerticalGap(depth + 1);
    const hGap = getHorizontalGap(depth);
    const childAnchorX = side === 'right' ? outX + hGap : outX - hGap;

    let childrenSumH = 0;
    validChildren.forEach((cid, idx) => {
      childrenSumH += subtreeHeightMap.get(cid) ?? 0;
      if (idx > 0) childrenSumH += vGap;
    });

    let cursorY = bandTop + offsetY + (bandHeight - childrenSumH) / 2;
    validChildren.forEach((cid) => {
      const ch = subtreeHeightMap.get(cid) ?? 0;
      placeSubtree(
        cid,
        depth + 1,
        side,
        colorId,
        childAnchorX,
        cursorY,
        ch,
        id,
        outX,
        lineY
      );
      cursorY += ch + vGap;
    });
  };

  const l0Gap = getHorizontalGap(0);
  // Tuck stem origin slightly inside root capsule so thick tapered stem emerges seamlessly
  const rootRightOutX = rootX + rootMetrics.width - 10;
  const rootLeftOutX = rootX + 10;

  let curY = -rightTotalH / 2;
  rightIds.forEach((cid, idx) => {
    const h = rightHeights[idx];
    const startY =
      rightIds.length > 1
        ? ((idx / (rightIds.length - 1)) * 2 - 1) * Math.min(12, rootMetrics.height * 0.16)
        : 0;
    placeSubtree(cid, 1, 'right', root.color ?? 'cyan', rootX + rootMetrics.width + l0Gap, curY, h, rootId, rootRightOutX, startY);
    curY += h + l1Gap;
  });

  curY = -leftTotalH / 2;
  leftIds.forEach((cid, idx) => {
    const h = leftHeights[idx];
    const startY =
      leftIds.length > 1
        ? ((idx / (leftIds.length - 1)) * 2 - 1) * Math.min(12, rootMetrics.height * 0.16)
        : 0;
    placeSubtree(cid, 1, 'left', root.color ?? 'blue', rootX - l0Gap, curY, h, rootId, rootLeftOutX, startY);
    curY += h + l1Gap;
  });

  return { nodes: layoutNodes, list, edges, bounds: getLayoutBounds(list) };
}

/** Graceful curved cross-link path between any two branches */
export function buildCrossLinkPath(
  a: LayoutNode,
  b: LayoutNode
): { d: string; midX: number; midY: number } {
  const ax = a.x + a.width / 2;
  const ay = a.lineY;
  const bx = b.x + b.width / 2;
  const by = b.lineY;

  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy) || 1;
  // Gently arc outward to avoid slicing directly through siblings
  const bend = Math.min(110, Math.max(38, dist * 0.24));
  const nx = -dy / dist;
  const ny = dx / dist;
  // Prefer bowing away from root (0, 0)
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const sign = (mx + nx * 10) ** 2 + (my + ny * 10) ** 2 >= mx ** 2 + my ** 2 ? 1 : -1;

  const cx = mx + nx * bend * sign;
  const cy = my + ny * bend * sign;

  // Quadratic midpoint at t=0.5
  const midX = 0.25 * ax + 0.5 * cx + 0.25 * bx;
  const midY = 0.25 * ay + 0.5 * cy + 0.25 * by;

  return {
    d: `M ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`,
    midX,
    midY,
  };
}


/**
 * Lay out all independent centers of a map (subprojects) side by side in one
 * world coordinate system. Each center keeps its own automatic layout, its own
 * hierarchy and its own tentacles; no tentacle is drawn between centers.
 */
export function computeWorkspaceLayout(
  map: MindMapDoc,
  stats: Record<string, TaskRollup>,
  forceExpandIds?: Set<string>,
  appearanceInput?: Partial<MapAppearance>
): MindLayoutResult {
  const centerIds = [map.rootId, ...(map.centers ?? []).filter((id) => id !== map.rootId && Boolean(map.nodes[id]))];
  const mode = getLayoutMode({ layout: map.layout, appearance: appearanceInput ?? map.appearance });
  const parts = centerIds.map((id) => {
    return computeMindLayout(map.nodes, id, mode, stats, forceExpandIds, appearanceInput ?? map.appearance);
  });
  const nodes: Record<string, LayoutNode> = {};
  let list: LayoutNode[] = [];
  let edges: LayoutEdge[] = [];
  let cursorY = 0;
  parts.forEach((part, partIndex) => {
    const centerId = centerIds[partIndex];
    const off = map.nodes[centerId]?.offset;
    const dx = Number.isFinite(off?.x) ? off!.x : 0;
    const dy = Number.isFinite(off?.y) ? off!.y : partIndex === 0 ? 0 : cursorY - part.bounds.minY;
    for (const n of part.list) {
      const moved: LayoutNode = { ...n, x: n.x + dx, y: n.y + dy, lineY: n.lineY + dy, inX: n.inX + dx, outX: n.outX + dx };
      nodes[n.id] = moved;
      list.push(moved);
    }
    for (const e of part.edges) {
      edges.push({ ...e, x0: e.x0 + dx, y0: e.y0 + dy, x1: e.x1 + dx, y1: e.y1 + dy });
    }
    cursorY = Math.max(cursorY, part.bounds.maxY + dy + 150);
  });
  return { nodes, list, edges, bounds: getLayoutBounds(list) };
}

/** Pack each top-level branch as an indented column, not a row of all its leaves. */
function computeSectionLayout(
  nodes: Record<string, MindNode>,
  rootId: string,
  mode: Exclude<LayoutMode, 'balanced' | 'right'>,
  stats: Record<string, TaskRollup>,
  forceExpandIds: Set<string> | undefined,
  appearance: MapAppearance
): MindLayoutResult {
  const root = nodes[rootId];
  const positioned: Record<string, LayoutNode> = {};
  const list: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];
  if (!root) return { nodes: positioned, list, edges, bounds: getLayoutBounds(list) };
  const fish = mode === 'fish-left' || mode === 'fish-right';
  const expanded = (n: MindNode) => !n.collapsed || Boolean(forceExpandIds?.has(n.id));
  const rootMetrics = computeMetrics(root, 0, stats, appearance);

  function book(node: MindNode, depth: number, m: NodeMetrics, x: number, y: number, side: LayoutNode['side'], colorId: BranchColorId) {
    const n: LayoutNode = {
      ...m, id: node.id, node, centerId: rootId, depth, side, colorId, x, y,
      lineY: depth ? y + m.height - 2 : y + m.height / 2,
      inX: side === 'left' ? x + m.width : x,
      outX: side === 'left' ? x : x + m.width,
      hiddenDescendants: expanded(node) ? 0 : countDescendants(nodes, node.id),
    };
    positioned[n.id] = n;
    list.push(n);
    return n;
  }
  book(root, 0, rootMetrics, -rootMetrics.width / 2, -rootMetrics.height / 2, 'center', root.color ?? 'cyan');
  if (!expanded(root)) return { nodes: positioned, list, edges, bounds: getLayoutBounds(list) };

  type Row = { n: MindNode; depth: number; metrics: NodeMetrics; across: number; along: number; g?: number };
  const sections = root.children.filter((id) => Boolean(nodes[id])).map((id) => {
    const head = nodes[id];
    const headMetrics = computeMetrics(head, 1, stats, appearance);
    const rows: Row[] = [{ n: head, depth: 1, metrics: headMetrics, across: 0, along: 0 }];
    const groups = expanded(head) ? head.children.filter((child) => Boolean(nodes[child])).map((child) => {
      const stack: Row[] = [];
      let height = 0, width = 0;
      const walk = (n: MindNode, depth: number) => {
        const metrics = computeMetrics(n, depth, stats, appearance);
        const across = (depth - 1) * 24;
        stack.push({ n, depth, metrics, across, along: height });
        height += metrics.height + 10;
        width = Math.max(width, across + metrics.width);
        if (expanded(n)) n.children.forEach((id) => { if (nodes[id]) walk(nodes[id], depth + 1); });
      };
      walk(nodes[child], 2);
      return { stack, height, width };
    }) : [];

    // Split long sections into two stacks after a shared header. Children keep
    // their hierarchy and don't turn into a full-width row of leaf nodes.
    const split = groups.length > 1 && groups.reduce((sum, g) => sum + g.height, 0) > 620;
    const top = headMetrics.height + (split ? 48 : 25);
    const cols = [{ height: 0, width: 0, groups: [] as typeof groups }, { height: 0, width: 0, groups: [] as typeof groups }];
    for (const group of groups) {
      const col = split && cols[1].height < cols[0].height ? cols[1] : cols[0];
      col.groups.push(group);
      col.height += group.height + 4;
      col.width = Math.max(col.width, group.width);
    }
    // 8.2.7: на верхних полосах (снизу вверх, рыбка сверху) братья читаются сверху вниз в порядке списка:
    // порядок групп в колонке переворачивается целиком, поддеревья внутри группы остаются как были.
    const shiftUp: number[] = [];
    cols.forEach((col, i) => {
      let y = top;
      const x = i === 0 ? 0 : cols[0].width + 32;
      const span = col.groups.reduce((sum, g) => sum + g.height + 4, 0);
      let offset = 0;
      for (const group of col.groups) {
        const gi = groups.indexOf(group);
        shiftUp[gi] = span - offset - (group.height + 4) - offset;
        offset += group.height + 4;
        rows.push(...group.stack.map((row) => ({ ...row, across: row.across + x, along: row.along + y, g: gi })));
        y += group.height + 4;
      }
    });
    const weight = 1 + countDescendants(nodes, id);
    return { rows, split, shiftUp, weight: weight > 42 ? 42 + (weight - 42) * .44 : weight, height: groups.length ? top + Math.max(...cols.map((col) => col.height)) : headMetrics.height, width: Math.max(...rows.map((row) => row.metrics.width + row.across)) };
  });

  const laneCursor = [rootMetrics.height / 2 + 72, rootMetrics.height / 2 + 72];
  const laneWeight = [0, 0];
  const travel = mode === 'fish-left' ? -1 : 1;
  let ribColumn = rootMetrics.width / 2 + 54;

  sections.forEach(({ rows, width, height, split, weight, shiftUp }, index) => {
    // Estimate from the full subtree so a lane does not change on folding a task.
    const lane = fish ? index % 2 : laneWeight[0] <= laneWeight[1] ? 0 : 1;
    laneWeight[lane] += weight;
    const signX = fish ? travel : lane === 0 ? -1 : 1;
    const signY = fish ? lane === 0 ? -1 : 1 : mode === 'up' ? -1 : 1;
    const near = signX * (fish ? ribColumn + 78 : 94);
    const cursor = fish ? 86 : laneCursor[lane];
    const inherited: Record<string, { x: number; y: number }> = {};
    for (const row of rows) {
      const { n, depth, metrics, across } = row;
      // Перевёрнутый порядок братьев только для полос, уходящих вверх от корня.
      const along = signY < 0 && row.g !== undefined ? row.along + shiftUp[row.g] : row.along;
      const parent = positioned[n.parentId!];
      const off = getNodeOffset(n, mode);
      const parentOffset = inherited[parent.id] ?? { x: 0, y: 0 };
      const offsetX = parentOffset.x + off.x;
      const offsetY = parentOffset.y + off.y;
      inherited[n.id] = { x: offsetX, y: offsetY };
      const edgeX = near + signX * across + offsetX;
      const x = signX === 1 ? edgeX : edgeX - metrics.width;
      const y = signY * (cursor + along) - (signY < 0 ? metrics.height : 0) + offsetY;
      const colorId = n.color ?? parent.colorId;
      book(n, depth, metrics, x, y, signX === 1 ? 'right' : 'left', colorId);
      const fromX = depth === 1
        ? fish ? travel * ribColumn : signX * rootMetrics.width * .16
        : parent.inX + signX * 7;
      const fromY = depth === 1
        ? fish ? 0 : signY * (rootMetrics.height / 2 - 2)
        : parent.y + (signY > 0 ? parent.height - 1 : 1);
      edges.push({
        parentId: parent.id, childId: n.id, colorId, depth: depth - 1,
        x0: fromX, y0: fromY, x1: edgeX + signX * 1.6, y1: y + (metrics.height + metrics.thumbHeight) / 2,
        r0: depth === 1 ? 2.35 : 1.4, r1: depth === 1 ? 1.55 : 1.05,
        route: fish && depth === 1 ? 'rib' : split && depth === 2 ? 'bus' : 'elbow', onSpine: fish && depth === 1,
      });
    }
    if (!fish) laneCursor[lane] = cursor + height + 36;
    else if (lane === 1) ribColumn += Math.max(224, width, sections[index - 1].width) + 42;
  });

  return { nodes: positioned, list, edges, bounds: getLayoutBounds(list) };
}

/**
 * 8.2.6 §8 (правка): стикер — записка на столе, а не ветка. Дерево раскладывается без стикеров
 * (ни линии, ни места в ветке), затем каждая записка ставится правее всего дерева, у строки своего
 * родителя; две записки не наезжают друг на друга. Смещение узла (драг) учитывается как у веток.
 */
export function computeMindLayout(
  nodes: Record<string, MindNode>,
  rootId: string,
  layout: LayoutMode,
  stats: Record<string, TaskRollup>,
  forceExpandIds?: Set<string>,
  appearanceInput?: Partial<MapAppearance>
): MindLayoutResult {
  const isSticker = (id: string) => nodes[id]?.kind === 'sticker';
  const hasStickerChild = Object.values(nodes).some((n) => n.children.some(isSticker));
  if (!hasStickerChild) return computeTreeLayout(nodes, rootId, layout, stats, forceExpandIds, appearanceInput);

  const treeNodes: Record<string, MindNode> = { ...nodes };
  for (const n of Object.values(nodes)) {
    if (n.children.some(isSticker)) treeNodes[n.id] = { ...n, children: n.children.filter((c) => !isSticker(c)) };
  }
  const base = computeTreeLayout(treeNodes, rootId, layout, stats, forceExpandIds, appearanceInput);
  if (!base.list.length) return base;

  const appearance = getAppearance({ appearance: appearanceInput });
  const nodesOut: Record<string, LayoutNode> = { ...base.nodes };
  const list: LayoutNode[] = [...base.list];
  const columnX = base.bounds.maxX + 72;
  const placed: { x: number; y: number; w: number; h: number }[] = [];

  // Порядок: по дереву (родитель раньше), внутри родителя — по порядку детей.
  const parents = Object.values(nodes).filter((n) => n.children.some(isSticker) && base.nodes[n.id]);
  parents.sort((a, b) => (base.nodes[a.id].y - base.nodes[b.id].y) || (base.nodes[a.id].x - base.nodes[b.id].x));
  for (const parent of parents) {
    const pl = base.nodes[parent.id];
    const parentCollapsed = parent.collapsed && !forceExpandIds?.has(parent.id);
    for (const sid of parent.children.filter(isSticker)) {
      const sticker = nodes[sid];
      if (!sticker) continue;
      // Свёрнутый родитель прячет и свои записки, как и ветки.
      if (parentCollapsed) continue;
      const m = computeMetrics(sticker, pl.depth + 1, stats, appearance);
      const { x: ox, y: oy } = getNodeOffset(sticker, layout);
      let y = pl.y;
      // Не наезжать на уже поставленные записки в той же колонке.
      let moved = true;
      while (moved) {
        moved = false;
        for (const q of placed) {
          if (columnX < q.x + q.w + 16 && columnX + m.width > q.x - 16 && y < q.y + q.h + 16 && y + m.height > q.y - 16) {
            y = q.y + q.h + 16;
            moved = true;
          }
        }
      }
      placed.push({ x: columnX, y, w: m.width, h: m.height });
      const x = columnX + ox;
      const yy = y + oy;
      const ln: LayoutNode = {
        id: sid,
        node: sticker,
        centerId: rootId,
        depth: pl.depth + 1,
        side: pl.side === 'center' ? 'right' : pl.side,
        colorId: pl.colorId,
        x,
        y: yy,
        width: m.width,
        height: m.height,
        lineY: yy + m.height - 1.5,
        inX: x,
        outX: x + m.width,
        fontSize: m.fontSize,
        fontWeight: m.fontWeight,
        lineHeight: m.lineHeight,
        lines: m.lines,
        underlineWidth: 0,
        thumbHeight: m.thumbHeight,
        hiddenDescendants: 0,
      };
      nodesOut[sid] = ln;
      list.push(ln);
    }
  }
  return { nodes: nodesOut, list, edges: base.edges, bounds: getLayoutBounds(list) };
}
