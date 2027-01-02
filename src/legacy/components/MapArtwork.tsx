import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { FileText, FoldHorizontal, Lock, Minus, Paperclip, Play, Plus, UnfoldHorizontal } from 'lucide-react';
import { BRANCH_COLORS, MapAppearance, MindMapDoc, MindLink, NodeSide, ThemeDef } from '../types/mindmap';
import { LayoutEdge, LayoutNode, MindLayoutResult, STICKER_FONT_SIZE, STICKER_LINE_H, STICKER_MAX_LINES, STICKER_PAD, stickerBlockHeight, stickerLines, TaskRollup, THUMB_GAP, THUMB_SIZE, buildCrossLinkPath, buildSmoothBranchLine, buildTaperedBranchPath, getDueLabel, imageAttachments, percentOf } from '../utils/mindLayout';
import { getLayoutMode, getRootPaint, isVerticalMode, MAP_FONT, MAP_STYLES, MONO_MAP_FONT } from '../utils/mapAppearance';
import { LiveDrag } from '../utils/dragLayout';
import { buildOrthogonalBranch } from '../utils/blueprintRoute';
import { EuropaLogo } from './EuropaLogo';
import { ProgressRing, RING_SIZE, currentRingScale } from './ProgressRing';
import { StatusGlyph } from './StatusGlyph';
import { dueState } from '@/collab/deadlines';
import { SvgAttachmentImage } from './AttachmentImage';
import { TaskIcon } from './TaskIcon';
import { customStrokePath } from '../utils/customIcon';
import type { Collaborator, NodeLock } from '@/collab/protocol';
import { sizedSvg } from './CustomSvgIcon';
import { swayParams } from '../utils/branchSway';

export interface ArtworkEvents {
  onNodeDown: (event: ReactPointerEvent<SVGGElement>, node: LayoutNode) => void;
  onEdit: (id: string) => void;
  onContext: (id: string, x: number, y: number) => void;
  onHover: (id: string | null) => void;
  onStatus: (id: string) => void;
  onCollapse: (id: string) => void;
  onAdd: (id: string, side?: NodeSide) => void;
  onNote: (id: string) => void;
  onLinkClick: (link: MindLink, x: number, y: number) => void;
  onLinkHover: (id: string | null) => void;
}

export interface ArtworkUI {
  /** 8.09 · П2: текущий зум — зона захвата считается в экранных пикселях. */
  zoom?: number;
  selectedId: string | null;
  /** 8.10: дополнительно выделенные узлы (Ctrl-клик). */
  multiIds?: string[];
  hoveredId: string | null;
  editingId: string | null;
  hoveredLinkId: string | null;
  linkFromId: string | null;
  filterInfo: { active: boolean; matches: Set<string>; ancestors: Set<string> };
  drag: LiveDrag | null;
  folding?: boolean;
  collaborators?: Collaborator[];
  commentCounts?: Record<string, number>;
  cursorScale?: number;
  nodeLocks?: NodeLock[];
  lockIdentity?: { profileId: string | null; clientId: string } | null;
  /** 8.08: HTML-слой подписей узлов для выделения текста пальцем. */
  textLayer?: boolean;
}

function Tentacle({ edge, color, width, thin, animate, opacity, phaseOffset = 0, amplitudeOverride, join = 0, orthogonal = false, signal = false, swaySpeed = 1, swayAmp = 1, swayFloor = false }: { edge: LayoutEdge; color: string; width: number; thin: boolean; animate: boolean; opacity: number; phaseOffset?: number; amplitudeOverride?: number; orthogonal?: boolean; signal?: boolean; join?: number; /** 8.2.7 §3: множители из настроек ПК (1 — прежнее поведение). */ swaySpeed?: number; swayAmp?: number; /** 8.2.7 §3: «всегда» — база амплитуды не ниже 4 px, иначе короткие ветви (<64 px) не шевелятся. */ swayFloor?: boolean }) {
  const ref = useRef<SVGPathElement>(null);
  const reveal = Math.max(0, Math.min(1, edge.reveal ?? 1));
  const w = width * (edge.visualWidth ?? 1);
  // Штатная амплитуда (как в sampleTentacle) × множитель настроек ПК. Без настроек и без «всегда» — как раньше.
  // sampleTentacle всё равно режет амплитуду безопасным максимумом (maxSafeAmp).
  const baseAmp = Math.min(11, Math.max(0, Math.hypot(edge.x1 - edge.x0, edge.y1 - edge.y0) - 64) * .055);
  const ampOverride = swayFloor || swayAmp !== 1 ? (amplitudeOverride ?? Math.max(baseAmp, 4)) * swayAmp : amplitudeOverride;
  const make = (sway = 0) => orthogonal ? buildOrthogonalBranch(edge.x0, edge.y0, edge.x1, edge.y1, edge.route, reveal) : thin
    ? buildSmoothBranchLine(edge.x0, edge.y0, edge.x1, edge.y1, sway, reveal, ampOverride, edge.route)
    : buildTaperedBranchPath(edge.x0, edge.y0, edge.x1, edge.y1, edge.r0 * w, edge.r1 * w, sway, reveal, ampOverride, edge.route, join * w);
  const { x0, y0, x1, y1, r0, r1, route, phase } = edge;
  const path = useMemo(() => make(phase ?? 0), [x0, y0, x1, y1, r0, r1, route, phase, thin, orthogonal, reveal, w, ampOverride, join]);
  const latest = useRef({ make, path, phaseOffset, swaySpeed });
  // 8.2.6: обновляем ссылку после рендера, а не во время него (правило React; старая ошибка линтера).
  useEffect(() => { latest.current = { make, path, phaseOffset, swaySpeed }; });
  useEffect(() => {
    const el = ref.current;
    if (!el || !animate) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    const started = performance.now();
    const tick = (time: number) => {
      if (!document.hidden) {
        const age = (time - started) / 1000;
        const current = latest.current;
        el.setAttribute('d', current.make(age * 2.25 * current.swaySpeed + current.phaseOffset));
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (!media.matches) frame = requestAnimationFrame(tick);
      else el.setAttribute('d', latest.current.path);
    };
    sync();
    media.addEventListener('change', sync);
    return () => { cancelAnimationFrame(frame); media.removeEventListener('change', sync); };
  }, [animate]);
  const main = <path ref={ref} data-edge-child={edge.childId} data-edge-parent={edge.parentId} data-animated={animate ? 'true' : 'false'} data-reveal={reveal} data-route={edge.route ?? 'horizontal'} d={path} fill={thin ? 'none' : color} stroke={thin ? color : 'none'} strokeWidth={thin ? Math.max(.8, edge.r1 * 1.22 * w) : undefined} strokeLinecap="round" strokeLinejoin="round" opacity={opacity} />;
  // 8.09 П6: бегущий сигнал вдоль выбранной ветки (чертёж). CSS отключает его при prefers-reduced-motion.
  if (!signal) return main;
  return <>{main}<path data-blueprint-signal="true" className="bp-signal" d={path} fill="none" stroke={color} strokeWidth={Math.max(1.6, edge.r1 * 2.4 * w)} strokeDasharray="10 400" strokeLinecap="round" pointerEvents="none" opacity={opacity} /></>;
}

function SvgControl({ x, y, label, onClick, color, fill, children, r = 9, testId }: { x: number; y: number; label: string; onClick: () => void; color: string; fill: string; children: ReactNode; r?: number; testId?: string }) {
  return <g role="button" aria-label={label} data-testid={testId} transform={`translate(${x} ${y})`} className="svg-control" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onClick(); }} style={{ cursor: 'pointer', color }}>
    <title>{label}</title><circle r={r + 9} fill="transparent" /><circle r={r} fill={fill} stroke={color} strokeWidth="1" />{children}
  </g>;
}

/** 8.09 П6: реактивный prefers-reduced-motion (импульсы чертежа выключаются сразу). */
function usePrefersReducedMotion(): boolean {
  const [reduce, setReduce] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduce(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return reduce;
}

function MapArtworkBase({ map, layout, stats, theme, appearance, ui, events }: {
  map: MindMapDoc;
  layout: MindLayoutResult;
  stats: Record<string, TaskRollup>;
  theme: ThemeDef;
  appearance: MapAppearance;
  ui?: ArtworkUI;
  events?: ArtworkEvents;
}) {
  const preset = MAP_STYLES.find((s) => s.id === appearance.style) ?? MAP_STYLES[0];
  const reduceMotion = usePrefersReducedMotion();
  // 8.2.7 §3: шевеление всегда — только на ПК, при включённом «Живом щупальце» и без reduceMotion; амплитуда 0 — статично.
  const sway = swayParams(appearance);
  const alwaysSway = sway.always && appearance.animate && !reduceMotion && sway.amp > 0;
  const layoutMode = getLayoutMode(map);
  const font = appearance.style === 'blueprint' ? MONO_MAP_FONT : MAP_FONT;
  const rootPaint = getRootPaint(theme, appearance.style);
  const outgoing = new Map<string, LayoutEdge[]>();
  for (const edge of layout.edges) {
    const entries = outgoing.get(edge.parentId) ?? [];
    entries.push(edge);
    outgoing.set(edge.parentId, entries);
  }
  const selectedCenter = ui?.selectedId && layout.nodes[ui.selectedId]?.depth === 0 ? ui.selectedId : null;
  const opacity = (id: string) => {
    if (!ui?.filterInfo.active || id === map.rootId) return 1;
    return ui.filterInfo.matches.has(id) ? 1 : ui.filterInfo.ancestors.has(id) ? .72 : .14;
  };
  const colors = (id: LayoutNode['colorId']) => BRANCH_COLORS[appearance.palette === 'color' ? id : appearance.palette];
  const branchColor = (n: LayoutNode) => {
    const c = colors(n.colorId);
    return theme.isDark ? c.lineDark : c.lineLight;
  };
  const activateLink = (e: ReactMouseEvent | ReactPointerEvent, l: MindLink) => { e.stopPropagation(); events?.onLinkClick(l, e.clientX, e.clientY); };

  return <g fontFamily={font} strokeLinejoin="round" strokeLinecap="round">
    <defs><marker id="mind-link-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke={theme.textMuted} strokeWidth="1.5" /></marker></defs>
    <g data-layer="links">
      {map.links.map((link) => {
        const a = layout.nodes[link.fromId], b = layout.nodes[link.toId];
        if (!a || !b) return null;
        const c = colors(link.color ?? a.colorId);
        const color = theme.isDark ? c.lineDark : c.lineLight;
        const { d, midX, midY } = buildCrossLinkPath(a, b);
        return <g key={link.id} opacity={Math.min(a.visualOpacity ?? 1, b.visualOpacity ?? 1) * (ui?.filterInfo.active ? .2 : ui?.hoveredLinkId === link.id ? 1 : .65)}>
          <path d={d} fill="none" stroke={color} strokeWidth="1.2" strokeDasharray="5 5" markerEnd="url(#mind-link-arrow)" pointerEvents="none" />
          {events && <path d={d} fill="none" stroke="transparent" strokeWidth="15" style={{ cursor: 'pointer' }} onPointerDown={(e) => activateLink(e, link)} onMouseEnter={() => events.onLinkHover(link.id)} onMouseLeave={() => events.onLinkHover(null)} />}
          {link.label && <g onPointerDown={events ? (e) => activateLink(e, link) : undefined} style={{ cursor: events ? 'pointer' : undefined }}><rect x={midX - link.label.length * 3.2 - 7} y={midY - 9} width={link.label.length * 6.4 + 14} height="18" rx="9" fill={theme.canvasBg} stroke={color} strokeWidth=".6" /><text x={midX} y={midY + 3} textAnchor="middle" fill={color} fontSize="9.5">{link.label}</text></g>}
        </g>;
      })}
    </g>
    <g data-layer="tentacles" pointerEvents="none">
      {layout.list.filter((n) => n.depth === 0).map((n) => {
        const arms = outgoing.get(n.id)?.filter((edge) => edge.onSpine && (edge.reveal ?? 1) > .001);
        if (!arms?.length) return null;
        const direction = layoutMode === 'fish-left' ? -1 : 1;
        const start = n.x + (direction === 1 ? n.width - 3 : 3);
        const reach = Math.max(0, ...arms.map((arm) => ((arm.x0 - start) * direction + 24) * Math.min(1, (arm.reveal ?? 1) * 2.6)));
        return <line key={n.id} data-testid="fish-spine" x1={start} y1={n.lineY} x2={start + reach * direction} y2={n.lineY} stroke={branchColor(n)} strokeWidth={3.4 * appearance.branchWidth} />;
      })}
      {layout.edges.map((edge, index) => {
        const c = colors(edge.colorId);
        const color = theme.isDark ? c.lineDark : c.lineLight;
        const centerSelected = Boolean(selectedCenter && layout.nodes[edge.childId]?.centerId === selectedCenter);
        const selected = Boolean(ui?.selectedId && (edge.childId === ui.selectedId || edge.parentId === ui.selectedId));
        // Widen the first few pixels of the ribbon itself, without an extra shape over the join.
        const join = 0; // No shoulder at forks: overlapping shoulders formed visible knots.
        // 8.09 П6: чертёж — ортогональные ветки без качания; сигнал бежит по выбранной ветке.
        const blueprint = appearance.style === 'blueprint';
        const live = Boolean(ui && appearance.animate && !ui.editingId && !ui.folding);
        return <Tentacle key={edge.childId} edge={edge} color={color} width={appearance.branchWidth} thin={preset.line === 'thin' || blueprint} orthogonal={blueprint} signal={blueprint && live && (selected || alwaysSway) && !reduceMotion} swaySpeed={sway.speed} swayAmp={sway.amp} swayFloor={alwaysSway} animate={!blueprint && (alwaysSway || Boolean(ui && (centerSelected || selected) && appearance.animate && !ui.editingId && !ui.folding))} phaseOffset={centerSelected ? index * .72 : 0} amplitudeOverride={centerSelected ? 4.5 : undefined} join={join} opacity={opacity(edge.childId) * (edge.visualOpacity ?? 1)} />;
      })}
    </g>
    <g data-layer="nodes">
      {layout.list.map((n) => {
        const root = n.depth === 0;
        const selected = ui?.selectedId === n.id || Boolean(ui?.multiIds?.includes(n.id));
        const hovered = ui?.hoveredId === n.id;
        const editing = ui?.editingId === n.id;
        const magnet = Boolean(ui?.drag?.targetId === n.id && map.nodes[ui.drag.id]?.parentId !== n.id);
        const color = branchColor(n);
        const def = colors(n.colorId);
        const textColor = theme.isDark ? def.textDark : def.textLight;
        const soft = theme.isDark ? def.softDark : def.softLight;
        const ring = root ? undefined : stats[n.id]?.ring;
        const dueLabel = getDueLabel(n.node);
        const due = dueState(n.node);
        const dueColor = due === 'overdue' ? (theme.isDark ? '#fb7185' : '#be123c') : due === 'soon' ? (theme.isDark ? '#fbbf24' : '#b45309') : undefined;
        const commentCount = ui?.commentCounts?.[n.id] ?? 0;
        const hasNote = Boolean(n.node.note?.trim());
        const hasIcon = Boolean(n.node.icon || n.node.customIcon || n.node.customSvg);
        const attachmentCount = (n.node.attachments?.length ?? 0) + (n.node.videos?.length ?? 0);
        const controls = Boolean(events && !editing && !ui?.drag && (selected || hovered));
        const shape = preset.shape;
        const thumbs = appearance.thumbnails ? imageAttachments(n.node) : [];
        const textTop = n.y + n.thumbHeight + (ring ? Math.max(n.depth === 1 ? 6 : 4, (n.height - n.thumbHeight - 8 - n.lines.length * n.lineHeight) / 2) : n.depth === 1 ? 6 : 4);
        let textX = n.x + 6;
        if (n.node.status !== 'none') textX += 20;
        if (hasIcon) textX += 20;
        const textCy = textTop + (n.lines.length * n.lineHeight) / 2;
        const progressW = dueLabel ? dueLabel.length * 6.5 + 12 : 0;
        const noteX = n.x + n.width - 15 - (attachmentCount ? 17 : 0);
        const progressX = n.x + n.width - 6 - (hasNote ? 17 : 0) - (attachmentCount ? 17 : 0) - progressW;
        // 8.08: кольцо подзадач на мобильных крупнее на 20% (место под него уже учтено в раскладке).
        const ringSize = Boolean(ui) ? RING_SIZE * currentRingScale() : RING_SIZE;
        // 8.08: на устройстве с касанием подписи узла дублируются прозрачным HTML,
        // чтобы работали двойной тап (выделить слово) и удержание (выделить фрагмент).
        const liveText = Boolean(events && ui?.textLayer) && !editing;
        const dragged = ui?.drag?.id === n.id;
        const hidden = n.hiddenDescendants > 0;
        const rootStats = stats[n.id];
        const pct = rootStats ? percentOf(rootStats) : 0;
        const labelOpacity = n.visualOpacity ?? 1;
        const controlY = shape === 'underline' ? n.lineY : textCy;

        const scale = n.visualScale ?? 1;
        const activeLock = ui?.nodeLocks?.find((l) => l.nodeId === n.id);
        const foreignLock = Boolean(activeLock && (!ui?.lockIdentity?.profileId || activeLock.profileId !== ui.lockIdentity.profileId || (ui.lockIdentity.clientId && activeLock.clientId && activeLock.clientId !== ui.lockIdentity.clientId)));
        // 8.1.1: ореол не должен накрывать соседние узлы на низком зуме: поле в мировых px ограничено сверху (на зуме ≥1,2 значения прежние).
        const haloPad = Math.min(Math.max(14, 24 / (ui?.zoom ?? 1)), 20);
        return <g key={n.id} data-node-id={n.id} data-dragging={dragged ? 'true' : undefined} data-node-text={n.node.text} data-locked-by={foreignLock && activeLock ? activeLock.name : undefined} data-attachment-count={attachmentCount || undefined} data-selected={selected ? 'true' : 'false'} data-magnet-target={magnet ? 'true' : undefined} data-side={n.side} data-label-opacity={labelOpacity} data-node-x={n.x} data-node-y={n.y} data-node-w={n.width} data-node-h={n.height} role="treeitem" aria-label={foreignLock && activeLock ? `${n.node.text} (редактирует ${activeLock.name})` : n.node.text} aria-selected={selected} aria-expanded={n.node.children.length ? !hidden : undefined} opacity={opacity(n.id)} transform={scale === 1 ? undefined : `translate(${n.x + n.width / 2} ${n.y + n.height / 2}) scale(${scale}) translate(${-n.x - n.width / 2} ${-n.y - n.height / 2})`} onPointerDown={events ? (e) => events.onNodeDown(e, n) : undefined} onDoubleClick={events ? (e) => { e.stopPropagation(); events.onEdit(n.id); } : undefined} onContextMenu={events ? (e) => { e.preventDefault(); e.stopPropagation(); events.onContext(n.id, e.clientX, e.clientY); } : undefined} onMouseEnter={events ? () => events.onHover(n.id) : undefined} onMouseLeave={events ? () => events.onHover(null) : undefined} style={{ cursor: events ? foreignLock ? 'not-allowed' : ui?.drag ? 'grabbing' : ui?.linkFromId ? 'crosshair' : 'pointer' : undefined }}>
          <title>{n.node.text}</title>
          {/* 8.09 · П2: невидимая зона захвата ≥44px вокруг узла — включается только на сенсорных экранах (CSS .node-halo). */}
          {/* 8.2.4: fill/stroke заданы атрибутами: эскиз (SVG в <img>) не видит CSS и без них рисовал чёрную рамку. */}
          <rect className="node-halo" fill="transparent" stroke="none" x={n.x - haloPad} y={n.y - haloPad} width={n.width + 2 * haloPad} height={n.height + 2 * haloPad} rx={haloPad + 4} />
          {root ? <>
            {selected && <rect x={n.x - 3} y={n.y - 3} width={n.width + 6} height={n.height + 6} rx={rootPaint.radius + 3} fill="none" stroke={theme.accent} strokeOpacity=".23" strokeWidth="3" pointerEvents="none" />}
            <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={rootPaint.radius} fill={rootPaint.fill} stroke={magnet ? theme.accent : rootPaint.stroke} strokeWidth={appearance.style === 'neon' ? 2.2 : 1.6} />
            <g transform={`translate(${n.x + 13} ${n.y + (n.height - 34) / 2})`} pointerEvents="none">
              {n.node.customSvg ? (
                <g data-testid="svg-root-icon-rendered" transform="translate(2 2)" dangerouslySetInnerHTML={{ __html: sizedSvg(n.node.customSvg, 28) }} />
              ) : n.node.customIcon ? (
                <g data-testid="custom-root-icon-rendered" transform="translate(2 2) scale(.28)">{n.node.customIcon.strokes.map((stroke, i) => <path key={i} d={customStrokePath(stroke.points)} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />)}</g>
              ) : n.node.icon ? (
                <g transform="translate(2 2)"><TaskIcon value={n.node.icon} inSvg size={28} color={theme.accent} /></g>
              ) : <EuropaLogo size={34} className="map-root-logo" interactive={Boolean(ui && !ui.folding)} />}
            </g>
            {!editing && <g pointerEvents="none"><text fontWeight="700" fontSize={n.fontSize} fill={liveText ? 'transparent' : rootPaint.text} letterSpacing="-.4">{n.lines.map((line, i) => <tspan key={i} x={n.x + 58} y={n.y + 21 + i * n.lineHeight}>{line}</tspan>)}</text>
              {n.node.meta && <text x={n.x + 58} y={n.y + 20 + n.lines.length * n.lineHeight} fill={rootPaint.sub} fontSize="9.5">{n.node.meta}</text>}
              {rootStats?.total > 0 && <g><rect x={n.x + 58} y={n.y + n.height - 14} width={n.width - 96} height="3.5" rx="1.75" fill={theme.isDark ? '#00000035' : '#00000015'} /><rect x={n.x + 58} y={n.y + n.height - 14} width={Math.max(0, n.width - 96) * pct / 100} height="3.5" rx="1.75" fill="#34c99b" /><text x={n.x + n.width - 13} y={n.y + n.height - 10} textAnchor="end" fill={rootPaint.sub} fontSize="9" fontWeight="600">{pct}%</text></g>}
            </g>}
            {/* 8.08: заголовок центра на сенсорном экране — HTML-подпись (выделяется двойным тапом), как у остальных узлов. */}
            {liveText && !editing && <foreignObject x={n.x + 58} y={n.y + 18} width={Math.max(20, n.width - 62)} height={n.lines.length * n.lineHeight + 8} className="node-text-fo">
              <div data-tr-key={`node:${n.id}`} data-tr-original={n.node.text} data-node-label={n.id} style={{ fontFamily: appearance.style === 'blueprint' ? MONO_MAP_FONT : MAP_FONT, fontSize: n.fontSize, fontWeight: 700, lineHeight: `${n.lineHeight}px`, letterSpacing: '-.4px', color: rootPaint.text, whiteSpace: 'nowrap', userSelect: 'text', WebkitUserSelect: 'text', cursor: 'text' }}>
                {n.lines.map((line, i) => <div key={i}>{line}</div>)}
              </div>
            </foreignObject>}
            {events && n.node.children.length > 0 && <g role="button" aria-label={hidden ? 'Развернуть все ветви у головы' : 'Свернуть все ветви у головы'} data-testid="root-collapse" transform={`translate(${n.x + n.width / 2 - 62} ${layoutMode === 'down' ? n.y - 32 : n.y + n.height + 8})`} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); events.onCollapse(n.id); }} style={{ cursor: 'pointer' }}>
              <rect width="124" height="22" rx="11" fill={theme.canvasBg} stroke={theme.borderStrong} strokeWidth=".8" />
              <g transform="translate(8 5)" color={theme.textMuted}>{hidden ? <UnfoldHorizontal size={12} /> : <FoldHorizontal size={12} />}</g>
              <text x="25" y="14.5" fill={theme.textMuted} fontSize="9.5">{hidden ? `Развернуть · ${n.node.children.length}` : 'Свернуть ветви'}</text>
            </g>}
            {controls && <>
              {layoutMode !== 'fish-left' && <SvgControl x={n.x + n.width + 1} y={n.lineY} label={isVerticalMode(layoutMode) ? 'Добавить ветку' : 'Добавить ветку справа'} onClick={() => events!.onAdd(n.id, 'right')} color={theme.accent} fill={theme.surface}><g transform="translate(-5 -5)"><Plus size={10} /></g></SvgControl>}
              {(layoutMode === 'balanced' || layoutMode === 'fish-left') && <SvgControl x={n.x - 1} y={n.lineY} label="Добавить ветку слева" onClick={() => events!.onAdd(n.id, 'left')} color={theme.accent} fill={theme.surface}><g transform="translate(-5 -5)"><Plus size={10} /></g></SvgControl>}
            </>}
          </> : <>
            <rect x={n.x - 3} y={n.y - 2} width={n.width + 6} height={n.height + 5} rx={appearance.style === 'blueprint' ? 3 : shape === 'capsule' ? 10 : 7} opacity={labelOpacity} fill={selected || hovered || magnet || ui?.filterInfo.matches.has(n.id) || shape === 'capsule' ? soft : shape === 'outline' ? theme.canvasBg : 'transparent'} stroke={magnet ? theme.accent : selected || shape !== 'underline' ? color : 'none'} strokeOpacity={magnet ? 1 : shape === 'capsule' && !selected ? .30 : .5} strokeWidth={magnet ? 1.7 : .8} />
            {magnet && <rect className="magnet-ring" x={n.x - 7} y={n.y - 6} width={n.width + 14} height={n.height + 13} rx="11" fill="none" stroke={theme.accent} strokeWidth="1" strokeDasharray="4 4" pointerEvents="none" />}
            {appearance.style === 'blueprint' && !root && (
              <g pointerEvents="none" stroke={color} strokeWidth=".7" strokeOpacity=".75" opacity={labelOpacity}>
                {[[n.x - 3, n.y - 2], [n.x + n.width + 3, n.y - 2], [n.x - 3, n.y + n.height + 4], [n.x + n.width + 3, n.y + n.height + 4]].map(([cx, cy], i) => (
                  <path key={i} d={`M ${cx - 3.2} ${cy} H ${cx + 3.2} M ${cx} ${cy - 3.2} V ${cy + 3.2}`} />
                ))}
              </g>
            )}
            {shape === 'underline' && (() => {
              const bar = n.barReveal ?? 1;
              if (bar <= 0) return null;
              // The bar retracts toward the side where its tentacle attaches.
              const x1 = n.side === 'left' ? n.x + n.width - n.width * bar : n.x;
              const x2 = n.side === 'left' ? n.x + n.width : n.x + n.width * bar;
              return <line data-testid="node-bar" x1={x1} y1={n.lineY} x2={x2} y2={n.lineY} stroke={color} strokeWidth={n.underlineWidth * appearance.branchWidth} />;
            })()}
            {thumbs.length > 0 && <g data-testid="node-thumbnails" pointerEvents="none" opacity={labelOpacity}>
              {thumbs.map((att, i) => {
                const tx = n.x + 4 + i * (THUMB_SIZE + THUMB_GAP);
                const ty = n.y + 2;
                const isVideo = att.id.startsWith('video-');
                return <g key={att.id}>
                  <clipPath id={`thumb-${n.id}-${att.id}`}><rect x={tx} y={ty} width={THUMB_SIZE} height={THUMB_SIZE} rx="6" /></clipPath>
                  <rect x={tx} y={ty} width={THUMB_SIZE} height={THUMB_SIZE} rx="6" fill={theme.canvasBg} stroke={color} strokeOpacity=".55" strokeWidth=".8" />
                  <SvgAttachmentImage item={att} x={tx} y={ty} width={THUMB_SIZE} height={THUMB_SIZE} preserveAspectRatio="xMidYMid slice" clipPath={`url(#thumb-${n.id}-${att.id})`} />
                  {isVideo && <g pointerEvents="none">
                    <circle cx={tx + THUMB_SIZE / 2} cy={ty + THUMB_SIZE / 2} r="8" fill="rgba(0,0,0,.58)" stroke="rgba(255,255,255,.65)" strokeWidth=".8" />
                    <Play x={tx + THUMB_SIZE / 2 - 4} y={ty + THUMB_SIZE / 2 - 4} width="8" height="8" color="#fff" fill="#fff" strokeWidth="1.4" />
                  </g>}
                </g>;
              })}
              {((n.node.attachments?.filter((a) => a.kind === 'image' || a.thumb).length ?? 0) + (n.node.videos?.filter((v) => Boolean(v.thumbUrl)).length ?? 0)) > thumbs.length && <text x={n.x + 4 + thumbs.length * (THUMB_SIZE + THUMB_GAP) + 2} y={n.y + THUMB_SIZE / 2 + 5} fontSize="10" fill={color}>+{((n.node.attachments?.filter((a) => a.kind === 'image' || a.thumb).length ?? 0) + (n.node.videos?.filter((v) => Boolean(v.thumbUrl)).length ?? 0)) - thumbs.length}</text>}
            </g>}
            {!editing && <g opacity={labelOpacity}>
              {n.node.status !== 'none' && <g role="button" aria-label={`Изменить статус: ${n.node.text}`} data-status={n.node.status} transform={`translate(${n.x + 5} ${textCy - 7})`} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={events ? (e) => { e.stopPropagation(); events.onStatus(n.id); } : undefined}>
                <rect x="-3" y="-4" width="20" height="22" fill="transparent" /><StatusGlyph status={n.node.status} isDark={theme.isDark} size={14} />
              </g>}
              {n.node.customIcon && <g data-testid="custom-icon-rendered" transform={`translate(${n.x + 6 + (n.node.status !== 'none' ? 20 : 0)} ${textCy - 9}) scale(.18)`} pointerEvents="none">{n.node.customIcon.strokes.map((stroke, i) => <path key={i} d={customStrokePath(stroke.points)} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />)}</g>}
              {n.node.customSvg && <g data-testid="svg-icon-rendered" transform={`translate(${n.x + 6 + (n.node.status !== 'none' ? 20 : 0)} ${textCy - 8})`} pointerEvents="none" dangerouslySetInnerHTML={{ __html: sizedSvg(n.node.customSvg, 16) }} />}
              {!n.node.customIcon && !n.node.customSvg && n.node.icon && <g transform={`translate(${n.x + 6 + (n.node.status !== 'none' ? 20 : 0)} ${textCy - 8})`} pointerEvents="none"><TaskIcon value={n.node.icon} inSvg size={16} color={color} /></g>}
              <text fill={liveText ? 'transparent' : appearance.style === 'minimal' ? theme.text : textColor} fontSize={n.fontSize} fontWeight={n.fontWeight} opacity={n.node.status === 'done' ? .58 : 1} textDecoration={n.node.status === 'done' ? 'line-through' : undefined} pointerEvents="none" xmlSpace="preserve">{n.lines.map((line, i) => <tspan key={i} x={textX} y={textTop + n.fontSize * .84 + i * n.lineHeight}>{line}</tspan>)}</text>
              {ring && <ProgressRing cx={progressX - (dueLabel ? 4 : 0) - ringSize / 2 + (dueLabel ? 0 : progressW)} cy={textCy} done={ring.done} total={ring.total} color={color} text={textColor} live={Boolean(ui)} />}
              {dueLabel && <g pointerEvents="none" data-due={due ?? undefined}><rect x={progressX} y={textCy - 7.5} width={progressW} height="15" rx="7.5" fill={dueColor ? `${dueColor}2e` : soft} /><text x={progressX + progressW / 2} y={textCy + 3} textAnchor="middle" fill={dueColor ?? color} fontSize="9" fontWeight="500" fontFamily={MONO_MAP_FONT}>{dueLabel}</text></g>}
              {attachmentCount > 0 && <g role="button" aria-label={`Вложения: ${n.node.text}`} transform={`translate(${n.x + n.width - 15} ${textCy - 5.5})`} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={events ? (e) => { e.stopPropagation(); events.onNote(n.id); } : undefined} color={color} opacity=".7"><rect x="-2" y="-3" width="16" height="18" fill="transparent" /><Paperclip size={11} /><title>{`Вложений: ${attachmentCount}`}</title></g>}
              {hasNote && <g role="button" aria-label={`Заметка: ${n.node.text}`} transform={`translate(${noteX} ${textCy - 5.5})`} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={events ? (e) => { e.stopPropagation(); events.onNote(n.id); } : undefined} color={color} opacity=".5"><rect x="-2" y="-3" width="16" height="18" fill="transparent" /><FileText size={11} /></g>}
            </g>}
            {liveText && <foreignObject x={root ? n.x + 58 : textX - 2} y={root ? n.y + 18 : textTop - 2} width={Math.max(20, (root ? n.width - 66 : n.x + n.width - textX - 4) + 4)} height={n.lines.length * n.lineHeight + 8} className="node-text-fo">
              <div data-tr-key={`node:${n.id}`} data-tr-original={n.node.text} data-node-label={n.id} style={{ fontFamily: appearance.style === 'blueprint' ? MONO_MAP_FONT : MAP_FONT, fontSize: n.fontSize, fontWeight: root ? 700 : n.fontWeight, lineHeight: `${n.lineHeight}px`, letterSpacing: root ? '-.4px' : undefined, color: appearance.style === 'minimal' ? theme.text : root ? rootPaint.text : textColor, opacity: n.node.status === 'done' ? .58 : 1, whiteSpace: 'nowrap', userSelect: 'text', WebkitUserSelect: 'text', cursor: 'text' }}>
                {n.lines.map((line, i) => <div key={i}>{line}</div>)}
              </div>
            </foreignObject>}
          {/* 8.2.6 §8: стикер — записка внизу узла. Строки — те же, что в раскладке (перенос по ширине), высота учтена. */}
          {!editing && n.node.kind === 'sticker' && n.node.stickerItems?.length ? (() => {
            const lines = stickerLines(n.node.stickerItems, n.width);
            const h = stickerBlockHeight(lines.length);
            const top = n.y + n.height - h + 4;
            const shown = lines.slice(0, STICKER_MAX_LINES);
            return (
              <g pointerEvents="none" data-sticker-items={n.node.stickerItems.length} data-sticker-lines={lines.length}>
                <title>{n.node.stickerItems.join('\n')}</title>
                <rect x={n.x + 6} y={top} width={n.width - 12} height={h - 8} rx={6} fill="#fde68a" stroke="#ca8a04" strokeOpacity={0.6} />
                  {shown.map((t, i) => (
                    <text key={i} x={n.x + STICKER_PAD} y={top + 14 + i * STICKER_LINE_H} fontSize={STICKER_FONT_SIZE} fill="#422006">{t}</text>
                  ))}
                {lines.length > STICKER_MAX_LINES && <text x={n.x + STICKER_PAD} y={top + 14 + STICKER_MAX_LINES * STICKER_LINE_H} fontSize={STICKER_FONT_SIZE} fill="#713f12">ещё {lines.length - STICKER_MAX_LINES} стр.</text>}
              </g>
            );
          })() : null}
            {events && (hidden || controls) && n.node.children.length > 0 && <SvgControl x={n.outX + (n.side === 'left' ? -11 : 11)} y={controlY} r={10} label={hidden ? `Развернуть: ${n.node.text}` : `Свернуть: ${n.node.text}`} onClick={() => events.onCollapse(n.id)} color={color} fill={hidden ? color : theme.canvasBg}>
              {hidden ? <text y="3" textAnchor="middle" fontSize="8.5" fontWeight="600" fill={theme.isDark ? '#0b1420' : '#ffffff'} stroke="none">{n.hiddenDescendants}</text> : <g transform="translate(-5 -5)"><Minus size={10} /></g>}
            </SvgControl>}
            {controls && !hidden && n.node.kind !== 'sticker' && <SvgControl x={n.outX + (n.side === 'left' ? -1 : 1) * (n.node.children.length ? 36 : 11)} y={controlY} label={`Добавить подзадачу: ${n.node.text}`} onClick={() => events!.onAdd(n.id)} color={color} fill={theme.canvasBg} r={7}><g transform="translate(-4.5 -4.5)"><Plus size={9} /></g></SvgControl>}
          </>}
          {commentCount > 0 && <g role="button" data-testid="comment-count" aria-label={`Комментарии: ${commentCount}`} transform={`translate(${n.x + n.width - 2} ${n.y - 7})`} style={{ cursor: events ? 'pointer' : undefined }} onPointerDown={(e) => e.stopPropagation()} onClick={events ? (e) => { e.stopPropagation(); events.onNote(n.id); } : undefined}><path d="M2 0H15A2 2 0 0 1 17 2V9A2 2 0 0 1 15 11H6L2.5 14V11H2A2 2 0 0 1 0 9V2A2 2 0 0 1 2 0Z" fill={theme.accent} /><text x="8.5" y="8.6" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#0b1420">{commentCount > 99 ? '99+' : commentCount}</text></g>}
        </g>;
      })}
    </g>
    <g data-layer="locks" pointerEvents="none">
      {(ui?.nodeLocks ?? []).map((lock) => {
        const node = layout.nodes[lock.nodeId];
        if (!node) return null;
        const isForeign = !ui?.lockIdentity?.profileId || lock.profileId !== ui.lockIdentity.profileId || Boolean(ui.lockIdentity.clientId && lock.clientId && lock.clientId !== ui.lockIdentity.clientId);
        if (!isForeign) return null;
        const scale = Math.max(.65, Math.min(1.4, ui?.cursorScale ?? 1));
        // Подпись: «Пётр · Windows» / «Пётр · iPhone». Гость без имени: «Гость · устройство N» (N — по порядку устройств этого профиля).
        const rawName = (lock.name || '').trim();
        const isGuest = !rawName || rawName === 'Гость';
        const sameProfileIds = [...new Set((ui?.nodeLocks ?? []).filter((item) => item.profileId === lock.profileId).map((item) => item.clientId))];
        const deviceNo = Math.max(1, sameProfileIds.indexOf(lock.clientId) + 1);
        const who = isGuest ? 'Гость' : (rawName.length > 16 ? `${rawName.slice(0, 15)}…` : rawName);
        const tail = isGuest ? `устройство ${deviceNo}` : ((lock.device || '').split(' · ')[0] || 'устройство');
        const label = `${who} · ${tail}`;
        const badgeW = Math.max(58, label.length * 6.2 + 24);
        const tooltip = lock.userAgent ? `${lock.device ?? ''}\n${lock.userAgent}` : label;
        return <g key={`lock-${lock.nodeId}`} data-testid={`node-lock-badge-${lock.nodeId}`} aria-label={`Заблокировано: ${label}`} pointerEvents="visiblePainted">
          <rect x={node.x - 5 * scale} y={node.y - 5 * scale} width={node.width + 10 * scale} height={node.height + 10 * scale} rx={9 * scale} fill="#f59e0b" fillOpacity=".09" stroke="#f59e0b" strokeWidth={1.8 * scale} strokeDasharray={`${5 * scale} ${3 * scale}`} />
          <g transform={`translate(${node.x} ${node.y - 22 * scale}) scale(${scale})`}>
            <rect width={badgeW} height="18" rx="9" fill="#f59e0b" />
            <g transform="translate(6 3.5)" color="#0b1420"><Lock size={11} strokeWidth={2.5} /></g>
            <text x="20" y="12.5" fill="#0b1420" fontSize="9.5" fontWeight="700">{label}</text>
          </g>
        </g>;
      })}
    </g>
    <g data-layer="collaborators" pointerEvents="none">
      {(ui?.collaborators ?? []).map((peer) => {
        const node = peer.nodeId ? layout.nodes[peer.nodeId] : undefined;
        const scale = Math.max(.55, Math.min(1.5, ui?.cursorScale ?? 1));
        const label = peer.device ? `${peer.name} · ${peer.device}` : peer.name;
        return <g key={`collaborator-${peer.connection ?? peer.id}`} aria-label={`${label}, онлайн`}>
          {node && <g>
            <rect x={node.x - 5 * scale} y={node.y - 5 * scale} width={node.width + 10 * scale} height={node.height + 10 * scale} rx={8 * scale} fill={peer.color} fillOpacity=".055" stroke={peer.color} strokeWidth={1.6 * scale} strokeDasharray={`${4 * scale} ${3 * scale}`} />
            {peer.x === undefined && <g transform={`translate(${node.x + node.width + 7 * scale} ${node.y - 9 * scale}) scale(${scale})`}>
              <rect width={Math.max(38, Math.min(210, label.length * 6.2 + 13))} height="17" rx="6" fill={peer.color} />
              <text x="7" y="11.8" fill="#101320" fontSize="9.5" fontWeight="700">{label.length > 30 ? `${label.slice(0,29)}…` : label}</text>
            </g>}
          </g>}
          {peer.x !== undefined && peer.y !== undefined && <g data-testid="peer-cursor" style={{ transform: `translate(${peer.x}px, ${peer.y}px) scale(${scale})`, transition: 'transform 110ms linear' }}>
            <path d="M0 0L3 17L8.1 10.5L14.4 9Z" fill={peer.color} stroke="#101320" strokeWidth="1.2" strokeLinejoin="round" />
            <rect x="12" y="13" width={Math.max(44, Math.min(210, label.length * 6.2 + 13))} height="19" rx="6" fill={peer.color} />
            <text x="18" y="26" fill="#101320" fontSize="9.5" fontWeight="700">{label.length > 30 ? `${label.slice(0,29)}…` : label}</text>
          </g>}
        </g>;
      })}
    </g>
  </g>;
}

/** 8.2.0 · 4C-1: карта не перерисовывается на кадрах панорамы и щипка (пропсы стабильны). */
export const MapArtwork = memo(MapArtworkBase);
