import { useEffect, useRef, useState } from 'react';
import { Box, Download, Grid3x3, LoaderCircle, Palette, RotateCcw, X } from 'lucide-react';
import { attachmentBytes } from '@/collab/client/files';
import type { Viewer } from '@/collab/client/three/scene';
import type { NodeAttachment } from '../types/mindmap';
import { downloadAttachment, formatBytes } from '../utils/attachments';

const BACKGROUNDS = ['#101a2b', '#eef2f8', '#000000'];

/** Просмотр 3D-модели. Файл расшифровывается на устройстве и передаётся в сцену из памяти. */
export function ModelViewer({ item, onClose }: { item: NodeAttachment; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [wire, setWire] = useState(false);
  const [grid, setGrid] = useState(true);
  const [back, setBack] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [{ createViewer }, bytes] = await Promise.all([import('@/collab/client/three/scene'), attachmentBytes(item)]);
      if (!alive || !host.current) return;
      const v = await createViewer(host.current, item.name, bytes);
      if (!alive) { v.dispose(); return; }
      viewer.current = v; setState('ready');
    })().catch((e) => { if (alive) { setState('error'); setError(e instanceof Error ? e.message : 'Не удалось открыть модель.'); } });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => { alive = false; window.removeEventListener('keydown', onKey, true); viewer.current?.dispose(); viewer.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);
  const button = 'flex items-center gap-1.5 rounded-lg border border-white/20 px-2.5 py-1.5 hover:bg-white/10 disabled:opacity-40 aria-pressed:bg-white/15';
  const off = state !== 'ready';
  return <div data-testid="model-viewer" data-state={state} role="dialog" aria-modal="true" aria-label={`3D-модель ${item.name}`} className="fixed inset-0 z-[80] flex flex-col bg-[#0b1420] text-xs text-slate-200" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
    <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2">
      <Box size={15} className="text-sky-300" /><b className="min-w-0 max-w-[40vw] truncate">{item.name}</b>
      <span className="text-slate-400">{formatBytes(item.size)}{viewer.current ? ` · ${viewer.current.triangles.toLocaleString('ru-RU')} треугольников` : ''}</span>
      <div className="ml-auto flex flex-wrap gap-1.5">
        <button type="button" className={button} disabled={off} onClick={() => viewer.current?.reset()}><RotateCcw size={13} />Сбросить вид</button>
        <button type="button" className={button} disabled={off} aria-pressed={wire} onClick={() => { viewer.current?.wireframe(!wire); setWire(!wire); }}><Box size={13} />Каркас</button>
        <button type="button" className={button} disabled={off} aria-pressed={grid} onClick={() => { viewer.current?.grid(!grid); setGrid(!grid); }}><Grid3x3 size={13} />Сетка</button>
        <button type="button" className={button} disabled={off} onClick={() => { const next = (back + 1) % BACKGROUNDS.length; viewer.current?.background(BACKGROUNDS[next]); setBack(next); }}><Palette size={13} />Фон</button>
        <button type="button" className={button} onClick={() => { void downloadAttachment(item).catch((e: Error) => { setState('error'); setError(e.message); }); }}><Download size={13} />Скачать</button>
        <button type="button" className={button} onClick={onClose} aria-label="Закрыть 3D"><X size={13} />Закрыть</button>
      </div>
    </div>
    <div className="relative min-h-0 flex-1"><div ref={host} className="absolute inset-0" />
      {state === 'loading' && <div className="absolute inset-0 grid place-items-center"><span className="flex items-center gap-2 text-slate-300"><LoaderCircle size={16} className="animate-spin" />Расшифровываем и открываем модель…</span></div>}
      {state === 'error' && <div role="alert" className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-rose-300">{error}</div>}
    </div>
    <div className="border-t border-white/10 px-3 py-1.5 text-[10.5px] text-slate-400">Крутить — левой кнопкой или пальцем · двигать — правой кнопкой или двумя пальцами · масштаб — колесом или щипком</div>
  </div>;
}
