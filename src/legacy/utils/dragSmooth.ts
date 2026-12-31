/**
 * 8.2.6 §4 (приёмка, §1 пункт 2–3): плавное раздвигание ОСТАЛЬНЫХ соседей при перетаскивании.
 * Цель раскладки сглаживается по кадрам экспоненциально: соседи не телепортируются за кадр и не качаются.
 * Закреплённые узлы — перетаскиваемый узел со всем поддеревом и корень/центры — идут за указателем 1:1, без задержки.
 * Визуальные смещения живут только в памяти вида: в документ они не пишутся.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MindLayoutResult, LayoutNode } from './mindLayout';
import { getLayoutBounds } from './mindLayout';

/** Постоянная времени сглаживания, мс. ~90 мс: соседи доходят до цели за ~0.3 с, без рывка. */
export const SMOOTH_TAU_MS = 90;
const SETTLE_PX = 0.25;

export type Pos = { x: number; y: number };

/**
 * Закреплённые узлы: перетаскиваемый узел, всё его поддерево, корень и центры. Они не сглаживаются:
 * поддерево едет за указателем вместе с узлом, относительная геометрия внутри него не меняется.
 */
export function pinnedSet(nodes: Record<string, { children: string[] }>, draggedId: string | null, roots: string[]): Set<string> | null {
  if (!draggedId || !nodes[draggedId]) return null;
  const pinned = new Set<string>(roots);
  const walk = (id: string) => {
    if (pinned.has(id) && id !== draggedId) return;
    pinned.add(id);
    for (const c of nodes[id]?.children ?? []) if (nodes[c]) walk(c);
  };
  walk(draggedId);
  return pinned;
}

/** Один шаг сглаживания: current → target по экспоненте. Новые узлы появляются сразу в цели, исчезнувшие удаляются. */
export function smoothStep(current: Record<string, Pos>, target: Record<string, Pos>, dtMs: number, exact: ReadonlySet<string>, tauMs = SMOOTH_TAU_MS): { next: Record<string, Pos>; settled: boolean } {
  const k = 1 - Math.exp(-Math.max(0, dtMs) / tauMs);
  const next: Record<string, Pos> = {};
  let settled = true;
  for (const [id, t] of Object.entries(target)) {
    const c = current[id];
    if (!c || exact.has(id)) { next[id] = { x: t.x, y: t.y }; continue; }
    const x = c.x + (t.x - c.x) * k, y = c.y + (t.y - c.y) * k;
    if (Math.abs(t.x - x) > SETTLE_PX || Math.abs(t.y - y) > SETTLE_PX) settled = false;
    next[id] = Math.abs(t.x - x) <= SETTLE_PX && Math.abs(t.y - y) <= SETTLE_PX ? { x: t.x, y: t.y } : { x, y };
  }
  return { next, settled };
}

/** Раскладка, в которой каждый узел сдвинут на своё смещение (рёбра следуют за концами). */
export function shiftLayout(target: MindLayoutResult, displaced: Record<string, Pos>): MindLayoutResult {
  const shiftOf = (id: string) => {
    const n = target.nodes[id], d = displaced[id];
    if (!n || !d) return { dx: 0, dy: 0 };
    return { dx: d.x - n.x, dy: d.y - n.y };
  };
  const nodes: Record<string, LayoutNode> = {};
  for (const n of target.list) {
    const { dx, dy } = shiftOf(n.id);
    nodes[n.id] = dx || dy ? { ...n, x: n.x + dx, y: n.y + dy, lineY: n.lineY + dy, inX: n.inX + dx, outX: n.outX + dx } : n;
  }
  const list = target.list.map((n) => nodes[n.id]);
  const edges = target.edges.map((e) => {
    const p = shiftOf(e.parentId), c = shiftOf(e.childId);
    if (!p.dx && !p.dy && !c.dx && !c.dy) return e;
    return { ...e, x0: e.x0 + p.dx, y0: e.y0 + p.dy, x1: e.x1 + c.dx, y1: e.y1 + c.dy };
  });
  return { nodes, list, edges, bounds: getLayoutBounds(list) };
}

/**
 * Хук для canvas: отдаёт раскладку, которую нужно рисовать. Соседи идут от последней устоявшейся позиции к новой цели
 * по кадрам; первый кадр после смены цели рисуется от старой позиции, а не сразу в новой (нет телепорта).
 * reduceMotion — без анимации: сразу цель.
 */
export function useSmoothLayout(target: MindLayoutResult, pinned: ReadonlySet<string> | null, reduceMotion: boolean): MindLayoutResult {
  // Сглаживание — только пока узел тянут. Отпускание, отмена и внешние изменения — сразу в цель (как раньше).
  const active = !reduceMotion && pinned !== null && pinned.size > 0;
  const current = useRef<Record<string, Pos> | null>(null); // сглаживание в процессе
  const base = useRef<Record<string, Pos> | null>(null);    // последняя устоявшаяся цель (по ссылке — тот же объект)
  const [, setFrame] = useState(0);
  const targetPos = useMemo(() => Object.fromEntries(target.list.map((n) => [n.id, { x: n.x, y: n.y }])), [target]);
  const exact = useMemo(() => pinned ?? new Set<string>(), [pinned]);
  const latest = useRef({ targetPos, exact });
  latest.current = { targetPos, exact };

  useEffect(() => {
    if (!active) { current.current = null; base.current = targetPos; return; }
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const { targetPos: t, exact: ex } = latest.current;
      const prev = current.current ?? base.current ?? t;
      const { next, settled } = smoothStep(prev, t, now - last, ex);
      last = now;
      if (settled) {
        current.current = null;
        base.current = t;
        setFrame((f) => f + 1);
        return;
      }
      current.current = next;
      setFrame((f) => f + 1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf); // прерванное сглаживание продолжится от current при новой цели
  }, [targetPos, active]);

  if (!active) return target;
  if (!current.current && base.current === targetPos) return target;
  // Закреплённые узлы (поддерево, корень, центры) — из текущей цели в этом же рендере: без задержки кадра.
  const positions = { ...(current.current ?? base.current ?? targetPos) };
  for (const id of exact) { const t = targetPos[id]; if (t) positions[id] = t; }
  return shiftLayout(target, positions);
}
