import { useEffect, useRef, useState } from 'react';
import type { Collaborator, PeerDrag } from '@/collab/protocol';
import type { MindMapDoc } from '../types/mindmap';
import type { LiveDrag } from './dragLayout';

interface Track { target: PeerDrag; x: number; y: number; mark: string; endedAt: number; motion: { x: number; y: number } }
const markOf = (map: MindMapDoc, id: string) => { const n = map.nodes[id]; return n ? JSON.stringify([n.parentId, n.side, n.offset, n.layoutOffsets]) : ''; };

/**
 * Узлы, которые сейчас тянут другие участники. В документ ничего не пишется: это только показ.
 * После отпускания узел остаётся на месте, пока не придёт сохранённая правка, поэтому назад он не прыгает.
 */
export function usePeerDrags(map: MindMapDoc, still: boolean): LiveDrag[] {
  const [drags, setDrags] = useState<LiveDrag[]>([]);
  const mapRef = useRef(map);
  mapRef.current = map;
  const tracks = useRef(new Map<string, Track>());
  const wake = useRef(() => {});

  useEffect(() => {
    const all = tracks.current;
    let frame = 0, last = 0;
    const tick = (time: number) => {
      frame = 0;
      const k = still ? 1 : 1 - Math.exp(-Math.min(80, last ? time - last : 16) / 45);
      last = time;
      let moving = false;
      for (const [who, t] of all) {
        const current = markOf(mapRef.current, t.target.id);
        if (!current || (t.endedAt && (current !== t.mark || time - t.endedAt > 6000))) { all.delete(who); continue; }
        const dx = t.target.dx - t.x, dy = t.target.dy - t.y;
        if (Math.hypot(dx, dy) > 1) t.motion = { x: dx, y: dy };
        if (Math.hypot(dx, dy) < .3) { t.x = t.target.dx; t.y = t.target.dy; } else { t.x += dx * k; t.y += dy * k; moving = true; }
        if (t.endedAt) moving = true;
      }
      setDrags([...all.values()].map((t) => ({ id: t.target.id, dx: t.x, dy: t.y, targetId: t.target.to && mapRef.current.nodes[t.target.to] ? t.target.to : null, motion: t.motion })));
      if (moving) frame = requestAnimationFrame(tick); else last = 0;
    };
    wake.current = () => { if (!frame && all.size) frame = requestAnimationFrame(tick); };
    const onPresence = (event: Event) => {
      const peers = (event as CustomEvent<{ peers?: Collaborator[] }>).detail?.peers ?? [], seen = new Set<string>();
      let changed = false;
      for (const p of peers) {
        if (!p.drag) continue;
        const who = p.connection ?? p.id, old = all.get(who);
        seen.add(who);
        // Чужое «отпустил» без начала: карта уже содержит итог, сдвигать второй раз нельзя.
        if (p.drag.end && (!old || old.target.id !== p.drag.id)) continue;
        if (old && old.target.id === p.drag.id && !(old.endedAt && !p.drag.end)) {
          if (old.target.dx !== p.drag.dx || old.target.dy !== p.drag.dy || old.target.to !== p.drag.to || (p.drag.end && !old.endedAt)) changed = true;
          old.target = p.drag;
          if (p.drag.end) old.endedAt ||= performance.now();
        } else { all.set(who, { target: p.drag, x: 0, y: 0, mark: markOf(mapRef.current, p.drag.id), endedAt: 0, motion: { x: 0, y: 0 } }); changed = true; }
      }
      for (const [who, t] of all) if (!seen.has(who) && !t.endedAt) { all.delete(who); changed = true; }
      if (!changed) return;
      if (all.size) wake.current(); else setDrags((d) => (d.length ? [] : d));
    };
    window.addEventListener('tentacles:presence', onPresence);
    return () => { window.removeEventListener('tentacles:presence', onPresence); cancelAnimationFrame(frame); all.clear(); setDrags((d) => (d.length ? [] : d)); };
  }, [map.id, still]);
  // Сохранённое положение пришло: сдвиг снимаем в том же кадре, что и новую раскладку.
  const mark = [...tracks.current.values()].map((t) => markOf(map, t.target.id)).join();
  useEffect(() => { wake.current(); }, [mark]);
  return drags.filter((d) => { const t = [...tracks.current.values()].find((x) => x.target.id === d.id); return !t || !t.endedAt || markOf(map, d.id) === t.mark; });
}
