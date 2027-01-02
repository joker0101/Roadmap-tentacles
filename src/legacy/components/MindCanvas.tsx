import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Link2, Magnet, Trash2 } from 'lucide-react';
import { MapAppearance, MindLink, MindMapDoc, NodeSide, ThemeDef } from '../types/mindmap';
import { LayoutNode, MindLayoutResult, TaskRollup } from '../utils/mindLayout';
import { getAppearance, getCanvasTheme, getRootPaint, MAP_FONT, MONO_MAP_FONT } from '../utils/mapAppearance';
import { LiveDrag, MagnetModes, blendMagnetLayouts, findReleaseTarget, magnetModes, placeDraggedNode, previewDragLayout } from '../utils/dragLayout';
import { computeWorkspaceLayout, computeWorkspaceStats } from '../utils/mindLayout';
import { pinnedSet, useSmoothLayout } from '../utils/dragSmooth';
import { MapArtwork } from './MapArtwork';
import { MapBackdrop } from './MapBackgrounds';
import { buildFoldTransitionLayout, createFoldTransitionPlan, FoldTransitionPlan } from '../utils/foldTransition';
import { resolveCollisions } from '../utils/collisionLayout';
import { pushStackSiblings } from '../utils/siblingPush';
import type { Collaborator, NodeLock, PeerDrag } from '@/collab/protocol';
import { usePeerDrags } from '../utils/usePeerDrags';
import { isCoarsePointer, isSnapEnabled, SNAP_GRID, snapPoint, vibrate } from '../utils/device';
import { useSnapGrid } from '../utils/snapGrid';
import { playSound } from '../utils/sound';

export interface Camera { x: number; y: number; zoom: number }

type PanOptions = { tappable: boolean; button: number; touch: boolean };
interface GestureApi {
  beginPinch: () => void;
  endPinch: () => void;
  beginPan: (pointerId: number, x: number, y: number, options: PanOptions) => void;
  startNodeDrag: (e: ReactPointerEvent<SVGGElement>, node: LayoutNode) => void;
}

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
  // 8.2.0 · 4C-1: пальцы, которые держат карту (ведёт окно в фазе захвата). Щипок видит все пальцы,
  // в том числе начатые на подписи узла или на карточке задачи.
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ ids: [number, number]; stop: () => void } | null>(null);
  const multiTouchRef = useRef(false);
  // Живая камера жеста. Панорама меняет viewBox прямо в DOM, без перерисовки React; App получает итог при отпускании.
  // Щипок дополнительно перерисовывает карту на кадре, потому что экранные кольца и зоны захвата зависят от масштаба.
  const liveRef = useRef<Camera | null>(null);
  const liveRafRef = useRef(0);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const svgRef = useRef<SVGSVGElement>(null);
  const renderedZoomRef = useRef(1);
  const gestureRef = useRef<GestureApi | null>(null);
  // Положение курсора для друзей: отдаётся не чаще кадра (на каждом движении пальца — лишняя работа).
  const worldRafRef = useRef(0);
  const pendingWorldRef = useRef<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const sizeRef = useRef(size);
  sizeRef.current = size;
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
  const appearance = useMemo(() => props.appearanceOverride ?? getAppearance(map), [props.appearanceOverride, map]);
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
  const liveTarget = useMemo(() => {
    const base = foldAnimation ? buildFoldTransitionLayout(foldAnimation.plan, foldAnimation.progress) : layout;
    if ((!drag && !peerDrags.length) || foldAnimation) return base;
    // Свой узел последним: его положение главнее чужого.
    return [...peerDrags.filter((d) => d.id !== drag?.id && base.nodes[d.id]), ...(drag ? [drag] : [])]
      .reduce((next, own) => {
        // 8.2.6 ТЗ-fixes пункт 1: перепривязка (ветка «перескакивает» на узел) — только у своего драга и только
        // при видимой рамке слияния (magnet-ring рисуется на узле цели своего драга). У чужих драгов цель не применяется.
        const d = own.id === drag?.id ? own : { ...own, targetId: null };
        // 8.2.7 · единое правило цели: вставка и прикрепление — общий путь превью; у границы коридора — непрерывная смесь весов.
        const previewWith = (tid: string | null): MindLayoutResult => {
          const dd = { ...d, targetId: tid };
          const parentNow = map.nodes[dd.id]?.parentId ?? null;
          const from = next.nodes[dd.id];
          if (dd.targetId && dd.targetId !== parentNow && dd.targetId !== map.rootId && parentNow !== null && from) {
            const doc = placeDraggedNode(map, dd.id, { x: from.x + dd.dx, y: from.y + dd.dy }, dd.targetId, undefined, undefined);
            if (doc !== map) return computeWorkspaceLayout(doc, computeWorkspaceStats(doc), undefined, doc.appearance);
          }
          // 8.2.6 пакет 2 · п.2: братья в превью вставки раздвигаются направленно по оси стека.
          // Для них resolveCollisions не запускается: он выбирает ось по направлению указателя.
          const pushed = pushStackSiblings(previewDragLayout(map, next, dd), map, dd);
          // 8.2.6 ТЗ-fixes R3: направление указателя не применяется к братьям при прикреплении (рывки по X).
          return pushed.pushed ? pushed.layout : resolveCollisions(pushed.layout, map, dd.id, undefined, next);
        };
        const m = d.modes;
        // Любой частичный вес (0<w<1) — смесь базы, вставки и прикрепления; полный вес — одна цель.
        if (m && ((m.wIns > 0 && m.wIns < 1) || (m.wAtt > 0 && m.wAtt < 1) || (m.wIns > 0 && m.wAtt > 0))) {
          const L0 = previewWith(null);
          const Li = m.ins && m.wIns > 0 ? previewWith(m.ins) : L0;
          const La = m.att && m.wAtt > 0 ? previewWith(m.att) : L0;
          return blendMagnetLayouts(map, L0, Li, La, m.wIns, m.wAtt, d.id);
        }
        return previewWith(d.targetId);
      }, base);
  }, [map, layout, drag, foldAnimation, peerDrags]);
  // 8.2.6 §4: соседи раздвигаются по кадрам к цели; при анимации складывания — без сглаживания (там свой прогресс).
  // 8.2.6 §1 (приёмка): перетаскиваемое поддерево, корень и центры — без сглаживания (1:1 за указателем).
  const pinned = useMemo(() => pinnedSet(map.nodes, drag?.id ?? null, [map.rootId, ...(map.centers ?? [])]), [map.nodes, map.rootId, map.centers, drag?.id]);
  const liveLayout = useSmoothLayout(liveTarget, pinned, Boolean(props.reduceMotion) || Boolean(foldAnimation));

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => () => { cleanupRef.current(); pinchRef.current?.stop(); cancelAnimationFrame(worldRafRef.current); }, []);

  // Касания карты: окно видит каждый палец раньше обработчиков элементов.
  useEffect(() => {
    const isControl = (t: EventTarget | null) => Boolean((t as Element | null)?.closest?.('button,input,textarea,select,a,[role="menuitem"],[role="slider"]'));
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || e.button !== 0) return;
      const el = e.target as Element | null;
      // Пальцы на холсте, подписи узла и карточке задачи учитываются; кнопки и поля ввода — нет.
      const onMap = Boolean(containerRef.current?.contains(el)) || Boolean(el?.closest?.('[data-testid="note-popover"]'));
      if (!onMap || isControl(el)) return;
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointsRef.current.size === 2) { multiTouchRef.current = true; gestureRef.current?.beginPinch(); }
    };
    const move = (e: PointerEvent) => {
      const p = touchPointsRef.current.get(e.pointerId);
      if (p) { p.x = e.clientX; p.y = e.clientY; }
    };
    const up = (e: PointerEvent) => {
      if (!touchPointsRef.current.has(e.pointerId)) return;
      touchPointsRef.current.delete(e.pointerId);
      const pinch = pinchRef.current;
      if (pinch && pinch.ids.includes(e.pointerId)) {
        gestureRef.current?.endPinch();
        const rest = [...touchPointsRef.current.entries()];
        // Щипок с тремя пальцами продолжается парой оставшихся; один палец — живая панорама с его текущей точки, без скачка.
        if (rest.length >= 2) gestureRef.current?.beginPinch();
        else if (rest.length === 1) gestureRef.current?.beginPan(rest[0][0], rest[0][1].x, rest[0][1].y, { tappable: false, button: 0, touch: true });
      }
      if (touchPointsRef.current.size === 0) { multiTouchRef.current = false; commitLive(); }
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);
  useEffect(() => { setActiveLink(null); }, [map.id]);

  // Камера, которую видит жест: живая (во время панорамы или щипка) или та, что пришла из App.
  const currentCamera = (): Camera => liveRef.current ?? propsRef.current.camera;
  // Кадр жеста: viewBox пишется в DOM; перерисовка React — только если сменился масштаб.
  const applyViewBox = (c: Camera) => {
    const svg = svgRef.current;
    if (!svg) return;
    // Размер берём из ResizeObserver (sizeRef), а не из clientWidth: чтение размеров на каждом кадре форсировало раскладку.
    const { width, height } = sizeRef.current;
    svg.setAttribute('viewBox', `${-c.x / c.zoom} ${-c.y / c.zoom} ${width / c.zoom} ${height / c.zoom}`);
  };
  const setLive = (cam: Camera) => {
    liveRef.current = cam;
    if (liveRafRef.current) return;
    liveRafRef.current = requestAnimationFrame(() => {
      liveRafRef.current = 0;
      const c = liveRef.current;
      if (!c) return;
      applyViewBox(c);
      if (c.zoom !== renderedZoomRef.current) rerender();
    });
  };
  const commitLive = () => {
    cancelAnimationFrame(liveRafRef.current); liveRafRef.current = 0;
    const cam = liveRef.current;
    liveRef.current = null;
    if (cam) propsRef.current.onCameraChange(cam);
  };
  // Камера для отрисовки: во время жеста — живая (иначе случайная перерисовка вернула бы вид к началу жеста).
  const cam = liveRef.current ?? props.camera;
  renderedZoomRef.current = cam.zoom;

  const world = (clientX: number, clientY: number) => {
    const rect = containerRef.current!.getBoundingClientRect();
    const c = currentCamera();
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

  /**
   * Панорама одним пальцем или мышью. Касание кадра складывается в живую камеру; App получает итог при отпускании.
   * tappable: одиночный тап по пустому месту (снимает выделение; два тапа подряд — сброс к 1×).
   */
  const beginPan = (pointerId: number, sx: number, sy: number, options: PanOptions) => {
    cleanupRef.current();
    const start = { x: sx, y: sy };
    const initial = { ...currentCamera() };
    let moved = false;
    setPanning(true);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || touchPointsRef.current.size >= 2) return;
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      if (Math.hypot(dx, dy) > 3) moved = true;
      setLive({ ...initial, x: initial.x + dx, y: initial.y + dy });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setPanning(false);
      if (!pinchRef.current && touchPointsRef.current.size === 0) commitLive();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      const tap = options.tappable && !moved && options.button === 0 && !multiTouchRef.current;
      if (!tap) { lastCanvasTap.current = null; return; }
      propsRef.current.onSelect(null);
      if (!options.touch) return;
      // Двойной тап сбрасывает масштаб, только если второй тап — один палец без движения. Первый палец щипка сюда не попадает.
      const now = performance.now(), prev = lastCanvasTap.current;
      if (prev && now - prev.t < 320 && Math.hypot(ev.clientX - prev.x, ev.clientY - prev.y) < 30) {
        lastCanvasTap.current = null;
        resetZoom(ev.clientX, ev.clientY);
      } else lastCanvasTap.current = { t: now, x: ev.clientX, y: ev.clientY };
    };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === pointerId) cleanup(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    cleanupRef.current = cleanup;
  };

  const startPan = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    // 8.08: HTML-подпись узла на касании — нативное выделение, холст не тянется.
    if ((e.target as Element).closest?.('[data-node-label]')) return;
    if (e.pointerType === 'touch' && (!touchPointsRef.current.has(e.pointerId) || touchPointsRef.current.size >= 2)) return;
    if (editingId) finishEdit();
    setActiveLink(null);
    beginPan(e.pointerId, e.clientX, e.clientY, { tappable: e.button === 0, button: e.button, touch: e.pointerType === 'touch' });
  };

  /**
   * Щипок двумя пальцами: стартует с любого места (холст, узел, подпись, карточка задачи).
   * Второй палец отменяет перетаскивание узла и панораму; щипок ведёт окно (см. effect выше).
   */
  const beginPinch = () => {
    const pts = [...touchPointsRef.current.entries()];
    const rect = containerRef.current?.getBoundingClientRect();
    if (pts.length < 2 || !rect) return;
    // 8.10: второй палец отменяет перетаскивание узла у всех его слушателей. Иначе превью узла остаётся у друзей,
    // а поднятие первого пальца «бросает» узел в точку пальца.
    cleanupRef.current();
    window.dispatchEvent(new Event('tentacles:cancel-drag'));
    lastCanvasTap.current = null;
    lastNodeTap.current = null;
    pinchRef.current?.stop();
    const [[idA, a], [idB, b]] = pts;
    const ids: [number, number] = [idA, idB];
    const base = { dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), midX: (a.x + b.x) / 2 - rect.left, midY: (a.y + b.y) / 2 - rect.top, camera: { ...currentCamera() } };
    let raf = 0;
    // Пересчёт один раз на кадр: события касания приходят чаще кадров.
    const apply = () => {
      raf = 0;
      const pa = touchPointsRef.current.get(ids[0]), pb = touchPointsRef.current.get(ids[1]);
      const r = containerRef.current?.getBoundingClientRect();
      if (!pa || !pb || !r) return;
      const dist = Math.max(10, Math.hypot(pb.x - pa.x, pb.y - pa.y));
      const midX = (pa.x + pb.x) / 2 - r.left, midY = (pa.y + pb.y) / 2 - r.top;
      const zb = zoomBounds();
      const zoom = Math.min(zb.max, Math.max(zb.min, base.camera.zoom * (dist / base.dist)));
      const ratio = zoom / base.camera.zoom;
      setLive({ zoom, x: midX - (base.midX - base.camera.x) * ratio, y: midY - (base.midY - base.camera.y) * ratio });
    };
    const onMove = (ev: PointerEvent) => { if (ids.includes(ev.pointerId) && !raf) raf = requestAnimationFrame(apply); };
    const stop = () => {
      cancelAnimationFrame(raf); raf = 0;
      window.removeEventListener('pointermove', onMove);
    };
    pinchRef.current = { ids, stop };
    window.addEventListener('pointermove', onMove, { passive: true });
    setPanning(true);
    cleanupRef.current = () => {};
  };
  const endPinch = () => {
    const p = pinchRef.current;
    if (!p) return;
    p.stop();
    pinchRef.current = null;
    setPanning(false);
  };

  const startNodeDrag = (e: ReactPointerEvent<SVGGElement>, node: LayoutNode) => {
    if (e.button === 1) return;
    // A second finger while another is already down is a pinch gesture, not a drag.
    // Let the event bubble to the canvas so it can start the zoom.
    if (e.pointerType === 'touch' && touchPointsRef.current.size >= 2) return;
    e.stopPropagation();
    if (e.button !== 0 || editingId === node.id) return;
    // 8.08: касание подписи узла — нативное выделение текста, узел не тянется.
    if (e.pointerType === 'touch' && (e.target as Element).closest?.('[data-node-label]')) return;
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
    const start = world(e.clientX, e.clientY);
    const startClient = { x: e.clientX, y: e.clientY };
    let dragging = false, dropped = false;
    let dragLockGranted = false;
    let lockAborted = false;
    // 8.10: перетаскивание отменено вторым пальцем (щипок): без броска узла и без превью у друзей.
    let aborted = false;
    let current: LiveDrag | null = null;
    // 8.2.0 · 4D: сетка включена — превью и отпускание ходят по одним и тем же точкам (шаг 50).
    const snapOn = isSnapEnabled();
    let last = start;
    // 8.2.6 пакет 2 · п.3: последняя позиция указателя — та же точка, что у превью, идёт в цель на отпускании.
    let lastPointer = start;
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
        if (Math.max(ddx, ddy) * currentCamera().zoom > 6) axis = ddx >= ddy ? 'x' : 'y';
      }
      if (!ev.shiftKey) axis = null;
      if (axis === 'x') pos = { x: pos.x, y: start.y };
      else if (axis === 'y') pos = { x: start.x, y: pos.y };
      const movedPx = Math.hypot(ev.clientX - startClient.x, ev.clientY - startClient.y);
      if (movedPx > 8 && longPressTimer) { window.clearTimeout(longPressTimer); longPressTimer = 0; }
      if (!dragging && movedPx < (e.pointerType === 'touch' ? 8 : 6)) return;
      if (!dragging) {
        dragging = true;
        playSound('grab');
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
      let dxw = pos.x - start.x, dyw = pos.y - start.y;
      lastPointer = pos;
      if (snapOn) { const landed = snapPoint(node.x + dxw, node.y + dyw); dxw = landed.x - node.x; dyw = landed.y - node.y; }
      const modes: MagnetModes | undefined = node.depth > 0 && getAppearance(p.map).magnetic ? magnetModes(p.map, p.layout, node.id, pos, currentCamera().zoom, current?.modes?.att ?? current?.targetId ?? null, e.pointerType === 'touch') : undefined;
      const targetId = modes?.targetId ?? null;
      // 8.2.7 §2: звук только в момент прилипания к новой цели, не на каждом кадре.
      if (targetId && targetId !== (current?.targetId ?? null)) playSound('magnet');
      const travel = { x: pos.x - last.x, y: pos.y - last.y };
      const motion = Math.hypot(travel.x, travel.y) > 1 ? travel : current?.motion;
      last = pos;
      current = { id: node.id, dx: dxw, dy: dyw, targetId, motion, modes };
      if (!queued) queued = requestAnimationFrame(() => { queued = 0; setDrag(current); if (current) shareDrag({ id: current.id, dx: current.dx, dy: current.dy, to: current.targetId }); });
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) {
        // Second finger down = pinch gesture: cancel the node drag so the canvas can zoom.
        if (ev.pointerType === 'touch' && touchPointsRef.current.size >= 2) { cleanup(); return; }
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
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (dragging && !lockAborted && !aborted) update(ev);
      const dragged = aborted || lockAborted || longPressed ? null : current;
      // 8.2.0 · 4D: цель на отпускании пересчитывается без гистерезиса по прямоугольнику тела узла.
      const result = dragged && {
        ...dragged,
        targetId: node.depth > 0 && getAppearance(propsRef.current.map).magnetic
          ? findReleaseTarget(propsRef.current.map, propsRef.current.layout, node.id, lastPointer, currentCamera().zoom, e.pointerType === 'touch')
          : null,
      };
      // «Отпустил» уходит вместо «отменил»: иначе у остальных узел мигнул бы на старом месте.
      if (result) { dropped = true; shareDrag({ id: result.id, dx: result.dx, dy: result.dy, to: result.targetId, end: true }); }
      cleanup();
      if (!result) {
        // 8.2.0 · 4C-1: двойной тап по узлу → редактор; открывается на отпускании второго касания, без движения.
        if (ev.pointerType === 'touch' && !dragging && !longPressed && !aborted && !lockAborted && !multiTouchRef.current) {
          const now = performance.now(), prev = lastNodeTap.current;
          if (prev && prev.id === node.id && now - prev.t < 320 && Math.hypot(ev.clientX - prev.x, ev.clientY - prev.y) < 30) {
            lastNodeTap.current = null;
            propsRef.current.onStartEdit(node.id);
          } else lastNodeTap.current = { id: node.id, t: now, x: ev.clientX, y: ev.clientY };
        } else lastNodeTap.current = null;
        return;
      }
      const parent = propsRef.current.layout.nodes[result.targetId ?? propsRef.current.map.rootId];
      let x = node.x + result.dx, y = node.y + result.dy;
      // 8.08: snap-to-grid при отпускании (опционально, настройка «Привязка к сетке»).
      if (snapOn) ({ x, y } = snapPoint(x, y));
      const side = parent && x + node.width / 2 < parent.x + parent.width / 2 ? 'left' : 'right';
      propsRef.current.onPlaceNode(node.id, { x, y }, result.targetId, side, result.motion ?? { x: result.dx, y: result.dy });
    };
    const onPointerCancel = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) cleanup(); };
    const cancel = () => cleanup();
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

  gestureRef.current = { beginPinch, endPinch, beginPan, startNodeDrag };
  const [snapOn] = useSnapGrid();
  const vb = { x: -cam.x / cam.zoom, y: -cam.y / cam.zoom, w: size.width / cam.zoom, h: size.height / cam.zoom };
  // Подложка и сетка — постоянный прямоугольник в мировых координатах: при панораме они не пересчитываются.
  const WORLD = 100000;
  const editNode = editingId ? liveLayout.nodes[editingId] : null;
  const pad = editNode?.depth === 0 ? 58 : 6 + (editNode?.node.status !== 'none' ? 20 : 0) + (editNode?.node.icon || editNode?.node.customIcon || editNode?.node.customSvg ? 20 : 0);
  const canvasTheme = useMemo(() => getCanvasTheme(theme, appearance), [theme, appearance]);
  const rootPaint = useMemo(() => getRootPaint(canvasTheme, appearance.style), [canvasTheme, appearance.style]);
  // Стабильные пропсы карты: без новых объектов на каждый кадр жеста MapArtwork не перерисовывается.
  const artworkAppearance = useMemo(() => (props.reduceMotion ? { ...appearance, animate: false } : appearance), [appearance, props.reduceMotion]);
  const artworkUi = useMemo(() => ({
    zoom: cam.zoom, multiIds: props.multiIds, commentCounts: props.commentCounts, selectedId, editingId, hoveredId,
    hoveredLinkId: props.hoveredLinkId, linkFromId, filterInfo, drag, folding: Boolean(foldAnimation),
    collaborators: props.collaborators, nodeLocks: props.nodeLocks, lockIdentity: props.lockIdentity,
    cursorScale: props.cursorScale ?? 1, textLayer: touch,
  }), [cam.zoom, props.multiIds, props.commentCounts, selectedId, editingId, hoveredId, props.hoveredLinkId, linkFromId, filterInfo, drag, foldAnimation, props.collaborators, props.nodeLocks, props.lockIdentity, props.cursorScale, touch]);
  const artworkEvents = useMemo(() => ({
    onNodeDown: (event: ReactPointerEvent<SVGGElement>, node: LayoutNode) => gestureRef.current?.startNodeDrag(event, node),
    onEdit: (id: string) => propsRef.current.onStartEdit(id),
    onContext: (id: string, x: number, y: number) => propsRef.current.onOpenContextMenu(id, x, y),
    onStatus: (id: string) => propsRef.current.onCycleStatus(id),
    onCollapse: (id: string) => propsRef.current.onToggleCollapse(id),
    onAdd: (id: string, side?: NodeSide) => propsRef.current.onAddChild(id, side),
    onNote: (id: string) => propsRef.current.onOpenNote(id),
    onHover: setHoveredId,
    onLinkHover: (id: string | null) => propsRef.current.onHoverLink(id),
    onLinkClick: (link: MindLink, x: number, y: number) => { setLinkLabel(link.label ?? ''); setActiveLink({ link, x, y }); },
  }), []);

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

  return <div ref={containerRef} data-testid="mind-canvas" data-touch={touch ? 'true' : 'false'} className="mind-canvas relative h-full w-full touch-none overflow-hidden select-none" style={{ backgroundColor: gradientCss ? appearance.gradient!.from : theme.canvasBg, backgroundImage: gradientCss ?? theme.canvasGlow, cursor: drag ? 'grabbing' : linkFromId ? 'crosshair' : panning ? 'grabbing' : 'grab' }} onPointerDown={startPan} onDoubleClick={(e) => { if (touchRef.current) return; /* 8.08: на касании двойной тап разбирает startPan, а не нативный dblclick (он давал лишний ×1.5) */ if (!(e.target as Element).closest('[data-node-id]')) zoomAtPoint(e.clientX, e.clientY, 1.5); }} onPointerMove={(e) => { const w = world(e.clientX, e.clientY); pendingWorldRef.current = w; if (!worldRafRef.current) worldRafRef.current = requestAnimationFrame(() => { worldRafRef.current = 0; if (pendingWorldRef.current) propsRef.current.onPointerWorld?.(pendingWorldRef.current); }); if (linkFromId) setLinkCursor(w); }} onContextMenu={(e) => { e.preventDefault(); if ((e.target as Element).closest('[data-node-id]')) return; propsRef.current.onCanvasContextMenu(e.clientX, e.clientY, world(e.clientX, e.clientY)); }}>
    {/* viewBox performs native vector zoom. No transformed bitmap/compositor layer. */}
    <svg ref={svgRef} data-testid="map-svg" data-renderer="svg-viewbox" data-folding={foldAnimation ? 'true' : 'false'} width="100%" height="100%" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMinYMin meet" shapeRendering="geometricPrecision" textRendering="geometricPrecision" className="absolute inset-0" role="tree" aria-label={map.title}>
      <MapBackdrop background={appearance.background} theme={canvasTheme} id="map-background" x={-WORLD} y={-WORLD} w={2 * WORLD} h={2 * WORLD} />
      {snapOn && <g data-testid="snap-grid" pointerEvents="none">
        <defs>
          <pattern id="snap-grid-dots" width={SNAP_GRID} height={SNAP_GRID} patternUnits="userSpaceOnUse">
            <circle cx={0} cy={0} r={1.1 / cam.zoom} fill={canvasTheme.isDark ? '#7dd3fc' : '#0369a1'} fillOpacity={0.35} />
          </pattern>
        </defs>
        <rect x={-WORLD} y={-WORLD} width={2 * WORLD} height={2 * WORLD} fill="url(#snap-grid-dots)" />
      </g>}
      <MapArtwork map={map} layout={liveLayout} stats={stats} theme={canvasTheme} appearance={artworkAppearance} ui={artworkUi} events={foldAnimation ? undefined : artworkEvents} />
      {linkFromId && linkCursor && liveLayout.nodes[linkFromId] && (() => {
        const src = liveLayout.nodes[linkFromId];
        const x = src.x + src.width / 2, y = src.lineY;
        return <path d={`M${x} ${y} Q${(x + linkCursor.x) / 2} ${(y + linkCursor.y) / 2 - 40} ${linkCursor.x} ${linkCursor.y}`} fill="none" stroke={theme.accent} strokeWidth="1.5" strokeDasharray="5 4" pointerEvents="none" />;
      })()}
    </svg>

    {/* Native-size editor is positioned in screen pixels, never CSS-scaled. */}
    {editNode && <textarea ref={inputRef} data-testid="node-editor" maxLength={600} value={editDraft} rows={Math.max(1, editNode.lines.length)} onChange={(e) => { setEditDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }} onBlur={() => finishEdit()} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => {
      e.stopPropagation();
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); finishEdit(); }
      if (e.key === 'Escape') { e.preventDefault(); finishEdit(true); }
    }} className="absolute z-10 resize-none overflow-hidden rounded-md border p-1 outline-none" style={{
      left: (editNode.x + pad) * cam.zoom + cam.x - 4,
      top: (editNode.y + editNode.thumbHeight + (editNode.depth === 0 ? 6 : 2)) * cam.zoom + cam.y,
      width: Math.max(190, (editNode.width - pad) * cam.zoom),
      fontSize: Math.max(12, editNode.fontSize * cam.zoom),
      lineHeight: `${Math.max(18, editNode.lineHeight * cam.zoom)}px`,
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