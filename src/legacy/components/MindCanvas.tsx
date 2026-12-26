import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Link2, Magnet, Trash2 } from 'lucide-react';
import { MapAppearance, MindLink, MindMapDoc, NodeSide, ThemeDef } from '../types/mindmap';
import { LayoutNode, MindLayoutResult, TaskRollup } from '../utils/mindLayout';
import { getAppearance, getCanvasTheme, getRootPaint, MAP_FONT, MONO_MAP_FONT } from '../utils/mapAppearance';
import { LiveDrag, findMagnetTarget, previewDragLayout } from '../utils/dragLayout';
import { MapArtwork } from './MapArtwork';
import { MapBackdrop } from './MapBackgrounds';
import { buildFoldTransitionLayout, createFoldTransitionPlan, FoldTransitionPlan } from '../utils/foldTransition';
import { resolveCollisions } from '../utils/collisionLayout';
import type { Collaborator, NodeLock, PeerDrag } from '@/collab/protocol';
import { usePeerDrags } from '../utils/usePeerDrags';
import { isCoarsePointer, isSnapEnabled, SNAP_GRID, snapPoint, vibrate } from '../utils/device';
import { useSnapGrid } from '../utils/snapGrid';

export interface Camera { x: number; y: number; zoom: number }

interface MindCanvasProps {
  map: MindMapDoc;
  layout: MindLayoutResult;
  stats: Record<string, TaskRollup>;
  theme: ThemeDef;
  camera: Camera;
  onCameraChange: (next: Camera | ((prev: Camera) => Camera)) => void;
  selectedId: string | null;
  editingId: string | null;
  hoveredLinkId: string | null;
  linkFromId: string | null;
  filterInfo: { active: boolean; matches: Set<string>; ancestors: Set<string> };
  onSelect: (id: string | null, additive?: boolean) => void;
  /** 8.10: набор выделенных Ctrl-кликом узлов (кроме основного). */
  multiIds?: string[];
  onStartEdit: (id: string) => void;
  onCommitEdit: (id: string, text: string) => void;
  onCancelEdit: (id: string) => void;
  onCycleStatus: (id: string) => void;
  onToggleCollapse: (id: string) => void;
  onAddChild: (parentId: string, side?: NodeSide) => void;
  onPlaceNode: (id: string, position: { x: number; y: number }, targetId: string | null, side?: NodeSide, motion?: { x: number; y: number }) => void;
  onDraggingChange: (dragging: boolean) => void;
  onOpenContextMenu: (id: string, clientX: number, clientY: number) => void;
  onOpenNote: (id: string) => void;
  onCompleteLink: (toId: string) => void;
  onHoverLink: (id: string | null) => void;
  onDeleteLink: (id: string) => void;
  onUpdateLinkLabel: (id: string, label: string) => void;
  onCanvasContextMenu: (clientX: number, clientY: number, world: { x: number; y: number }) => void;
  onPointerWorld?: (world: { x: number; y: number }) => void;
  collaborators?: Collaborator[];
  commentCounts?: Record<string, number>;
  nodeLocks?: NodeLock[];
  lockIdentity?: { profileId: string | null; clientId: string } | null;
  onStartDragLock?: (nodeId: string) => Promise<boolean>;
  onEndDragLock?: (nodeId: string) => void;
  onBlockedByLock?: (lock: NodeLock) => void;
  cursorScale?: number;
  /** Personal visual preferences override the shared document appearance. */
  appearanceOverride?: MapAppearance;
  /** Low-power / touch devices: skip continuous tentacle sway. */
  reduceMotion?: boolean;
  /** 8.08: long press (500 мс) на узле → контекстное меню. */
  onLongPress?: (id: string, clientX: number, clientY: number) => void;
}

/** Сдвиг уходит остальным участникам; частоту ограничивает use-original-sync. */
const shareDrag = (drag: PeerDrag | null) => window.dispatchEvent(new CustomEvent('tentacles:drag', { detail: drag }));

/** 8.08: после long press Chrome присылает синтетический click на месте пальца. Меню открыто под пальцем,
 *  поэтому этот click попадал бы в первый пункт меню. Гасим ровно один такой click; любое новое нажатие его сбрасывает. */
let swallowSyntheticClick = false;
let longPressClickBlockUntil = 0;
const blockAfterLongPress = (e: Event) => {
  if (performance.now() >= longPressClickBlockUntil) return;
  if (!(e.target as Element | null)?.closest?.('[data-node-id]')) return;
  e.stopPropagation(); e.preventDefault();
};
if (typeof window !== 'undefined') {
  window.addEventListener('click', (e) => {
    if (!swallowSyntheticClick) return;
    swallowSyntheticClick = false;
    e.stopPropagation(); e.preventDefault();
  }, true);
  window.addEventListener('pointerdown', () => { swallowSyntheticClick = false; }, true);
  window.addEventListener('dblclick', blockAfterLongPress, true);
}

export function MindCanvas(props: MindCanvasProps) {
  const { map, layout, stats, theme, camera, selectedId, editingId, filterInfo, linkFromId } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const cleanupRef = useRef<() => void>(() => {});
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{ dist: number; midX: number; midY: number; camera: Camera } | null>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const [drag, setDrag] = useState<LiveDrag | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const editSession = useRef<{ id: string; done: boolean }>({ id: '', done: true });
  const [linkCursor, setLinkCursor] = useState<{ x: number; y: number } | null>(null);
  const [activeLink, setActiveLink] = useState<{ link: MindLink; x: number; y: number } | null>(null);
  const [linkLabel, setLinkLabel] = useState('');
  const previousLayoutRef = useRef<{ map: MindMapDoc; layout: MindLayoutResult } | null>(null);
  const lastCanvasTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const lastNodeTap = useRef<{ id: string; t: number; x: number; y: number } | null>(null);
  const [touch, setTouch] = useState(() => isCoarsePointer() || window.innerWidth < 768);
  const [foldAnimation, setFoldAnimation] = useState<{ plan: FoldTransitionPlan; startedAt: number; progress: number; token: number } | null>(null);
  const appearance = props.appearanceOverride ?? getAppearance(map);
  // 8.08: на сенсорном устройстве масштаб ограничен 0.5×–3×.
  const zoomBounds = () => (touchRef.current ? { min: 0.25, max: 3 } : { min: 0.05, max: 4 });
  const touchRef = useRef(touch);
  touchRef.current = touch;
  useEffect(() => {
    const update = () => setTouch(isCoarsePointer() || window.innerWidth < 768);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => { window.removeEventListener('resize', update); window.removeEventListener('orientationchange', update); };
  }, []);
  useLayoutEffect(() => {
    const previous = previousLayoutRef.current;
    previousLayoutRef.current = { map, layout };
    if (!previous || previous.map.id !== map.id || drag) { setFoldAnimation(null); return; }
    if (props.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setFoldAnimation(null); return; }
    const plan = createFoldTransitionPlan(previous.map, map, previous.layout, layout);
    if (plan) setFoldAnimation({ plan, startedAt: performance.now(), progress: 0, token: Math.random() });
    else if (previous.map.nodes !== map.nodes) setFoldAnimation(null);
  }, [map, layout, drag]);

  useEffect(() => {
    if (!foldAnimation) return;
    let frame = 0;
    const tick = (time: number) => {
      const progress = Math.min(1, (time - foldAnimation.startedAt) / foldAnimation.plan.duration);
      if (progress >= 1) setFoldAnimation(null);
      else {
        setFoldAnimation((prev) => prev && prev.token === foldAnimation.token ? { ...prev, progress } : prev);
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [foldAnimation?.token]);

  const peerDrags = usePeerDrags(map, Boolean(props.reduceMotion));
  const liveLayout = useMemo(() => {
    const base = foldAnimation ? buildFoldTransitionLayout(foldAnimation.plan, foldAnimation.progress) : layout;
    if ((!drag && !peerDrags.length) || foldAnimation) return base;
    // Свой узел последним: его положение главнее чужого.
    return [...peerDrags.filter((d) => d.id !== drag?.id && base.nodes[d.id]), ...(drag ? [drag] : [])]
      .reduce((next, d) => resolveCollisions(previewDragLayout(map, next, d), map, d.id, d.motion, next), base);
  }, [map, layout, drag, foldAnimation, peerDrags]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => () => cleanupRef.current(), []);
  useEffect(() => { setActiveLink(null); }, [map.id]);

  const world = (clientX: number, clientY: number) => {
    const rect = containerRef.current!.getBoundingClientRect();
    const c = propsRef.current.camera;
    return { x: (clientX - rect.left - c.x) / c.zoom, y: (clientY - rect.top - c.y) / c.zoom };
  };

  useEffect(() => {
    const el = containerRef.current!;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('textarea,input')) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      propsRef.current.onCameraChange((c) => {
        if (e.shiftKey && !e.ctrlKey) return { ...c, x: c.x - (e.deltaY || e.deltaX) };
        const zb = touchRef.current ? { min: 0.25, max: 3 } : { min: .05, max: 4 };
        const zoom = Math.min(zb.max, Math.max(Math.min(zb.min, c.zoom), c.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? .008 : .0014))));
        const ratio = zoom / c.zoom;
        return { zoom, x: x - (x - c.x) * ratio, y: y - (y - c.y) * ratio };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    if (!editingId || !map.nodes[editingId]) return;
    const text = map.nodes[editingId].text;
    setEditDraft(text);
    editSession.current = { id: editingId, done: false };
    const frame = requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      if (['Новая ветка', 'Ветка 1', 'Ветка 2'].includes(text)) el.select();
      else el.setSelectionRange(text.length, text.length);
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  const finishEdit = (cancel = false) => {
    const s = editSession.current;
    if (s.done || !s.id) return;
    s.done = true;
    if (cancel) propsRef.current.onCancelEdit(s.id);
    else propsRef.current.onCommitEdit(s.id, inputRef.current?.value ?? editDraft);
  };

  const startPan = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    // 8.08: HTML-подпись узла на касании — нативное выделение, холст не тянется.
    if ((e.target as Element).closest?.('[data-node-label]')) return;
    // 8.08: двойной тап по пустому месту → масштаб 1× (на касании, где dblclick ненадёжен).
    if (e.pointerType === 'touch' && e.button === 0 && !(e.target as Element).closest('[data-node-id]')) {
      const now = performance.now();
      if (lastCanvasTap.current && now - lastCanvasTap.current.t < 320 && Math.hypot(e.clientX - lastCanvasTap.current.x, e.clientY - lastCanvasTap.current.y) < 30) {
        lastCanvasTap.current = null;
        e.preventDefault();
        resetZoom(e.clientX, e.clientY);
        return;
      }
      lastCanvasTap.current = { t: now, x: e.clientX, y: e.clientY };
    }
    if (editingId) finishEdit();
    setActiveLink(null);
    if (e.pointerType === 'touch') {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // Two fingers on the canvas → pinch zoom. `cleanupRef` only detaches the
      // previous gesture listeners, it must NOT drop the already tracked fingers,
      // otherwise only one point survives and the pinch can never start.
      if (touchPointsRef.current.size >= 2) {
        cleanupRef.current();
        beginPinch();
        return;
      }
    }
    cleanupRef.current();
    const start = { x: e.clientX, y: e.clientY };
    const initial = { ...propsRef.current.camera };
    let moved = false;
    setPanning(true);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId || touchPointsRef.current.size >= 2) return;
      if (e.pointerType === 'touch') touchPointsRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      if (Math.hypot(dx, dy) > 3) moved = true;
      propsRef.current.onCameraChange({ ...initial, x: initial.x + dx, y: initial.y + dy });
    };
    // Listener teardown only — the finger stays in touchPointsRef so a second
    // finger arriving right now can turn this pan into a pinch.
    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setPanning(false);
    };
    const release = () => {
      if (e.pointerType === 'touch') touchPointsRef.current.delete(e.pointerId);
      cleanup();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      release();
      if (!moved && e.button === 0) propsRef.current.onSelect(null);
    };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) release(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    cleanupRef.current = cleanup;
  };

  /**
   * Two-finger pinch zoom. Both fingers are already recorded in touchPointsRef.
   * Works from the canvas and from a task card (the second finger may land anywhere).
   */
  const beginPinch = () => {
    // 8.10: второй палец отменяет перетаскивание узла у всех его слушателей. Иначе превью узла остаётся у друзей,
    // а поднятие первого пальца «бросает» узел в точку пальца.
    window.dispatchEvent(new Event('tentacles:cancel-drag'));
    const rect = containerRef.current?.getBoundingClientRect();
    const pts = [...touchPointsRef.current.values()];
    if (!rect || pts.length < 2) return;
    let pinchRaf = 0;
    pinchStateRef.current = {
      dist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
      midX: (pts[0].x + pts[1].x) / 2 - rect.left,
      midY: (pts[0].y + pts[1].y) / 2 - rect.top,
      camera: { ...propsRef.current.camera },
    };
    // 8.10: пересчёт щипка один раз на кадр: события касания приходят чаще кадров, и каждое обновление
    // перерисовывало бы всю карту — отсюда тормоза.
    const applyPinch = () => {
      pinchRaf = 0;
      const ps = pinchStateRef.current;
      const nowPts = [...touchPointsRef.current.values()];
      if (!ps || nowPts.length < 2) return;
      const rectNow = containerRef.current?.getBoundingClientRect();
      if (!rectNow) return;
      const dist = Math.max(10, Math.hypot(nowPts[1].x - nowPts[0].x, nowPts[1].y - nowPts[0].y));
      const midX = (nowPts[0].x + nowPts[1].x) / 2 - rectNow.left;
      const midY = (nowPts[0].y + nowPts[1].y) / 2 - rectNow.top;
      const zb = zoomBounds();
      const zoom = Math.min(zb.max, Math.max(zb.min, ps.camera.zoom * (dist / ps.dist)));
      const ratio = zoom / ps.camera.zoom;
      propsRef.current.onCameraChange({
        zoom,
        x: midX - (ps.midX - ps.camera.x) * ratio,
        y: midY - (ps.midY - ps.camera.y) * ratio,
      });
    };
    const pinchMove = (ev: PointerEvent) => {
      if (!touchPointsRef.current.has(ev.pointerId)) return;
      touchPointsRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (!pinchRaf) pinchRaf = requestAnimationFrame(applyPinch);
    };
    const stop = () => {
      cancelAnimationFrame(pinchRaf);
      window.removeEventListener('pointermove', pinchMove);
      window.removeEventListener('pointerup', pinchEnd);
      window.removeEventListener('pointercancel', pinchEnd);
    };
    const pinchEnd = (ev: PointerEvent) => {
      touchPointsRef.current.delete(ev.pointerId);
      if (touchPointsRef.current.size < 2) {
        pinchStateRef.current = null;
        touchPointsRef.current.clear();
        setPanning(false);
        stop();
      }
    };
    setPanning(true);
    window.addEventListener('pointermove', pinchMove, { passive: true });
    window.addEventListener('pointerup', pinchEnd);
    window.addEventListener('pointercancel', pinchEnd);
    cleanupRef.current = stop;
  };

  const startNodeDrag = (e: ReactPointerEvent<SVGGElement>, node: LayoutNode) => {
    if (e.button === 1) return;
    // A second finger while another is already down is a pinch gesture, not a drag.
    // Let the event bubble to the canvas so it can start the zoom.
    if (e.pointerType === 'touch' && touchPointsRef.current.size >= 1) return;
    e.stopPropagation();
    if (e.button !== 0 || editingId === node.id) return;
    // 8.08: касание подписи узла — нативное выделение текста, узел не тянется.
    if (e.pointerType === 'touch' && (e.target as Element).closest?.('[data-node-label]')) return;
    // 8.08: двойной тап по узлу → редактор узла.
    if (e.pointerType === 'touch') {
      const now = performance.now(), prev = lastNodeTap.current;
      if (prev && prev.id === node.id && now - prev.t < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 30) {
        lastNodeTap.current = null;
        e.preventDefault();
        props.onSelect(node.id);
        props.onStartEdit(node.id);
        return;
      }
      lastNodeTap.current = { id: node.id, t: now, x: e.clientX, y: e.clientY };
    }
    e.preventDefault();
    if (editingId) finishEdit();
    setActiveLink(null);
    if (linkFromId) { props.onCompleteLink(node.id); return; }
    // 8.10: Ctrl/⌘-клик добавляет узел в набор выделения.
    props.onSelect(node.id, e.ctrlKey || e.metaKey);
    const foreign = propsRef.current.nodeLocks?.find((l) => {
      if (l.nodeId !== node.id || Date.parse(l.expiresAt) <= Date.now()) return false;
      const id = propsRef.current.lockIdentity;
      if (!id?.profileId) return true;
      return l.profileId !== id.profileId || Boolean(id.clientId && l.clientId && l.clientId !== id.clientId);
    });
    if (foreign) {
      propsRef.current.onBlockedByLock?.(foreign);
      return;
    }
    cleanupRef.current();
    if (e.pointerType === 'touch') touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const start = world(e.clientX, e.clientY);
    const startClient = { x: e.clientX, y: e.clientY };
    let dragging = false, dropped = false;
    let dragLockGranted = false;
    let lockAborted = false;
    // 8.10: перетаскивание отменено вторым пальцем (щипок): без броска узла и без превью у друзей.
    let aborted = false;
    let current: LiveDrag | null = null;
    let last = start;
    let queued = 0;
    // 8.08: long press 500 мс на касании → контекстное меню узла + вибрация.
    let longPressTimer = 0, longPressed = false;
    if (e.pointerType === 'touch' && !linkFromId) {
      const lpX = e.clientX, lpY = e.clientY;
      longPressTimer = window.setTimeout(() => {
        longPressed = true;
        longPressClickBlockUntil = performance.now() + 700; // после отпускания Chrome шлёт dblclick по узлу — не открываем редактор
        swallowSyntheticClick = true;
        vibrate(45);
        cleanup();
        if (propsRef.current.onLongPress) propsRef.current.onLongPress(node.id, lpX, lpY);
        else propsRef.current.onOpenContextMenu(node.id, lpX, lpY);
      }, 500);
    }
    // 8.10: Shift — узел движется только по одной оси: та, по которой начали тянуть, остаётся до отпускания.
    let axis: 'x' | 'y' | null = null;
    const update = (ev: PointerEvent) => {
      if (lockAborted || longPressed) return;
      let pos = world(ev.clientX, ev.clientY);
      if (ev.shiftKey && !axis) {
        const ddx = Math.abs(pos.x - start.x), ddy = Math.abs(pos.y - start.y);
        if (Math.max(ddx, ddy) * propsRef.current.camera.zoom > 6) axis = ddx >= ddy ? 'x' : 'y';
      }
      if (!ev.shiftKey) axis = null;
      if (axis === 'x') pos = { x: pos.x, y: start.y };
      else if (axis === 'y') pos = { x: start.x, y: pos.y };
      const movedPx = Math.hypot(ev.clientX - startClient.x, ev.clientY - startClient.y);
      if (movedPx > 8 && longPressTimer) { window.clearTimeout(longPressTimer); longPressTimer = 0; }
      if (!dragging && movedPx < (e.pointerType === 'touch' ? 8 : 6)) return;
      if (!dragging) {
        dragging = true;
        propsRef.current.onDraggingChange(true);
        if (propsRef.current.onStartDragLock) {
          dragLockGranted = true;
          void propsRef.current.onStartDragLock(node.id).then((ok) => {
            if (!ok) {
              lockAborted = true;
              dragLockGranted = false;
              cleanup();
            }
          });
        }
      }
      const p = propsRef.current;
      // 8.08: магнит смотрит на геометрию перетаскиваемого узла (его центр), а не на курсор: при захвате за край цель не «уезжает».
      const grabbed = { x: pos.x - start.x, y: pos.y - start.y };
      const dragCenter = { x: node.x + grabbed.x + node.width / 2, y: node.y + grabbed.y + node.height / 2 };
      const targetId = node.depth > 0 && getAppearance(p.map).magnetic ? findMagnetTarget(p.map, p.layout, node.id, dragCenter, p.camera.zoom, current?.targetId ?? null, e.pointerType === 'touch') : null;
      const travel = { x: pos.x - last.x, y: pos.y - last.y };
      const motion = Math.hypot(travel.x, travel.y) > 1 ? travel : current?.motion;
      last = pos;
      current = { id: node.id, dx: pos.x - start.x, dy: pos.y - start.y, targetId, motion };
      if (!queued) queued = requestAnimationFrame(() => { queued = 0; setDrag(current); if (current) shareDrag({ id: current.id, dx: current.dx, dy: current.dy, to: current.targetId }); });
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) {
        // Second finger down = pinch gesture: cancel the node drag so the canvas can zoom.
        if (ev.pointerType === 'touch' && touchPointsRef.current.size >= 2) { release(); cleanup(); return; }
        ev.preventDefault(); update(ev);
      }
    };
    // Listener teardown only: the finger stays tracked so a second finger can turn
    // this drag into a pinch (the transition must see both touch points).
    const cleanup = () => {
      cancelAnimationFrame(queued);
      if (longPressTimer) { window.clearTimeout(longPressTimer); longPressTimer = 0; }
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('tentacles:cancel-drag', abortDrag);
      setDrag(null);
      if (dragging && !dropped) shareDrag(null);
      propsRef.current.onDraggingChange(false);
      if (dragLockGranted) {
        dragLockGranted = false;
        propsRef.current.onEndDragLock?.(node.id);
      }
    };
    const release = () => { touchPointsRef.current.delete(e.pointerId); };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (dragging && !lockAborted && !aborted) update(ev);
      const result = aborted || lockAborted || longPressed ? null : current;
      // «Отпустил» уходит вместо «отменил»: иначе у остальных узел мигнул бы на старом месте.
      if (result) { dropped = true; shareDrag({ id: result.id, dx: result.dx, dy: result.dy, to: result.targetId, end: true }); }
      release();
      cleanup();
      if (!result) return;
      const parent = propsRef.current.layout.nodes[result.targetId ?? propsRef.current.map.rootId];
      let x = node.x + result.dx, y = node.y + result.dy;
      // 8.08: snap-to-grid при отпускании (опционально, настройка «Привязка к сетке»).
      if (!result.targetId && isSnapEnabled()) ({ x, y } = snapPoint(x, y));
      const side = parent && x + node.width / 2 < parent.x + parent.width / 2 ? 'left' : 'right';
      propsRef.current.onPlaceNode(node.id, { x, y }, result.targetId, side, result.motion ?? { x: result.dx, y: result.dy });
    };
    const onPointerCancel = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) { release(); cleanup(); } };
    const cancel = () => { release(); cleanup(); };
    const abortDrag = () => { aborted = true; cleanup(); };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); cleanup(); } };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', cancel);
    window.addEventListener('tentacles:cancel-drag', abortDrag);
    cleanupRef.current = cleanup;
  };

  const [snapOn] = useSnapGrid();
  const vb = { x: -camera.x / camera.zoom, y: -camera.y / camera.zoom, w: size.width / camera.zoom, h: size.height / camera.zoom };
  const editNode = editingId ? liveLayout.nodes[editingId] : null;
  const pad = editNode?.depth === 0 ? 58 : 6 + (editNode?.node.status !== 'none' ? 20 : 0) + (editNode?.node.icon || editNode?.node.customIcon ? 20 : 0);
  const canvasTheme = getCanvasTheme(theme, appearance);
  const rootPaint = getRootPaint(canvasTheme, appearance.style);

  const gradientCss = appearance.gradient
    ? `linear-gradient(${appearance.gradient.angle}deg, ${appearance.gradient.from} 0%, ${appearance.gradient.to} 100%)`
    : null;
  // 8.08: сброс масштаба к 1× вокруг точки тапа.
  const resetZoom = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = clientX - rect.left, y = clientY - rect.top;
    propsRef.current.onCameraChange((c) => ({ zoom: 1, x: x - (x - c.x) / c.zoom, y: y - (y - c.y) / c.zoom }));
  };
  const zoomAtPoint = (clientX: number, clientY: number, factor: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = clientX - rect.left, y = clientY - rect.top;
    propsRef.current.onCameraChange((c) => {
      const zb = zoomBounds();
      const zoom = Math.min(zb.max, Math.max(zb.min, c.zoom * factor));
      const ratio = zoom / c.zoom;
      return { zoom, x: x - (x - c.x) * ratio, y: y - (y - c.y) * ratio };
    });
  };

  return <div ref={containerRef} data-testid="mind-canvas" data-touch={touch ? 'true' : 'false'} className="mind-canvas relative h-full w-full touch-none overflow-hidden select-none" style={{ backgroundColor: gradientCss ? appearance.gradient!.from : theme.canvasBg, backgroundImage: gradientCss ?? theme.canvasGlow, cursor: drag ? 'grabbing' : linkFromId ? 'crosshair' : panning ? 'grabbing' : 'grab' }} onPointerDown={startPan} onDoubleClick={(e) => { if (touchRef.current) return; /* 8.08: на касании двойной тап разбирает startPan, а не нативный dblclick (он давал лишний ×1.5) */ if (!(e.target as Element).closest('[data-node-id]')) zoomAtPoint(e.clientX, e.clientY, 1.5); }} onPointerMove={(e) => { const w = world(e.clientX, e.clientY); propsRef.current.onPointerWorld?.(w); if (linkFromId) setLinkCursor(w); }} onContextMenu={(e) => { e.preventDefault(); if ((e.target as Element).closest('[data-node-id]')) return; propsRef.current.onCanvasContextMenu(e.clientX, e.clientY, world(e.clientX, e.clientY)); }}>
    {/* viewBox performs native vector zoom. No transformed bitmap/compositor layer. */}
    <svg data-testid="map-svg" data-renderer="svg-viewbox" data-folding={foldAnimation ? 'true' : 'false'} width="100%" height="100%" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMinYMin meet" shapeRendering="geometricPrecision" textRendering="geometricPrecision" className="absolute inset-0" role="tree" aria-label={map.title}>
      <MapBackdrop background={appearance.background} theme={canvasTheme} id="map-background" x={vb.x} y={vb.y} w={vb.w} h={vb.h} />
      {snapOn && <g data-testid="snap-grid" pointerEvents="none">
        <defs>
          <pattern id="snap-grid-dots" width={SNAP_GRID} height={SNAP_GRID} patternUnits="userSpaceOnUse">
            <circle cx={0} cy={0} r={1.1 / camera.zoom} fill={canvasTheme.isDark ? '#7dd3fc' : '#0369a1'} fillOpacity={0.35} />
          </pattern>
        </defs>
        <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="url(#snap-grid-dots)" />
      </g>}
      <MapArtwork map={map} layout={liveLayout} stats={stats} theme={canvasTheme} appearance={props.reduceMotion ? { ...appearance, animate: false } : appearance} ui={{ zoom: props.camera.zoom, multiIds: props.multiIds, commentCounts: props.commentCounts, selectedId, editingId, hoveredId, hoveredLinkId: props.hoveredLinkId, linkFromId, filterInfo, drag, folding: Boolean(foldAnimation), collaborators: props.collaborators, nodeLocks: props.nodeLocks, lockIdentity: props.lockIdentity, cursorScale: props.cursorScale ?? 1, textLayer: touch }} events={foldAnimation ? undefined : {
        onNodeDown: startNodeDrag,
        onEdit: props.onStartEdit,
        onContext: props.onOpenContextMenu,
        onHover: setHoveredId,
        onStatus: props.onCycleStatus,
        onCollapse: props.onToggleCollapse,
        onAdd: props.onAddChild,
        onNote: props.onOpenNote,
        onLinkHover: props.onHoverLink,
        onLinkClick: (link, x, y) => { setLinkLabel(link.label ?? ''); setActiveLink({ link, x, y }); },
      }} />
      {linkFromId && linkCursor && liveLayout.nodes[linkFromId] && (() => {
        const src = liveLayout.nodes[linkFromId];
        const x = src.x + src.width / 2, y = src.lineY;
        return <path d={`M${x} ${y} Q${(x + linkCursor.x) / 2} ${(y + linkCursor.y) / 2 - 40} ${linkCursor.x} ${linkCursor.y}`} fill="none" stroke={theme.accent} strokeWidth="1.5" strokeDasharray="5 4" pointerEvents="none" />;
      })()}
    </svg>

    {/* Native-size editor is positioned in screen pixels, never CSS-scaled. */}
    {editNode && <textarea ref={inputRef} data-testid="node-editor" value={editDraft} rows={Math.max(1, editNode.lines.length)} onChange={(e) => { setEditDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }} onBlur={() => finishEdit()} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => {
      e.stopPropagation();
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); finishEdit(); }
      if (e.key === 'Escape') { e.preventDefault(); finishEdit(true); }
    }} className="absolute z-10 resize-none overflow-hidden rounded-md border p-1 outline-none" style={{
      left: (editNode.x + pad) * camera.zoom + camera.x - 4,
      top: (editNode.y + editNode.thumbHeight + (editNode.depth === 0 ? 6 : 2)) * camera.zoom + camera.y,
      width: Math.max(190, (editNode.width - pad) * camera.zoom),
      fontSize: Math.max(12, editNode.fontSize * camera.zoom),
      lineHeight: `${Math.max(18, editNode.lineHeight * camera.zoom)}px`,
      fontWeight: editNode.fontWeight,
      fontFamily: appearance.style === 'blueprint' ? MONO_MAP_FONT : MAP_FONT,
      color: editNode.depth === 0 ? rootPaint.text : theme.text,
      background: editNode.depth === 0 ? rootPaint.fill : theme.surface,
      borderColor: theme.accent,
    }} />}

    {drag && <div data-testid="drag-preview" data-parent={drag.targetId ?? map.nodes[drag.id].parentId} className="pointer-events-none fixed bottom-[64px] left-1/2 z-40 flex max-w-[85vw] -translate-x-1/2 items-center gap-2 rounded-full border px-3.5 py-2 text-[11px]" style={{ background: theme.surface, borderColor: drag.targetId ? theme.accent : theme.borderStrong, color: theme.text }}>
      {drag.targetId && drag.targetId !== map.nodes[drag.id].parentId ? <><Magnet size={13} style={{ color: theme.accent }} /><span className="truncate">Вложить в «{map.nodes[drag.targetId].text}»</span></> : <><Link2 size={13} style={{ color: theme.textMuted }} /><span>Связь с исходной веткой · свободное положение</span></>}
      <span className="hidden sm:inline" style={{ color: theme.textMuted }}>Esc — отмена</span>
    </div>}

    {activeLink && <div className="animate-pop-in fixed z-40 flex items-center gap-2 rounded-full border px-3 py-2" style={{ left: Math.max(8, Math.min(size.width - 250, activeLink.x - 110)), top: Math.max(60, activeLink.y - 46), background: theme.surface, borderColor: theme.borderStrong }} onPointerDown={(e) => e.stopPropagation()}>
      <input autoFocus value={linkLabel} onChange={(e) => { setLinkLabel(e.target.value); props.onUpdateLinkLabel(activeLink.link.id, e.target.value); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') setActiveLink(null); }} placeholder="Подпись связи…" className="w-40 bg-transparent text-xs outline-none" style={{ color: theme.text }} />
      <button title="Удалить связь" onClick={() => { props.onDeleteLink(activeLink.link.id); setActiveLink(null); }} className="text-rose-400"><Trash2 size={13} /></button>
    </div>}
  </div>;
}