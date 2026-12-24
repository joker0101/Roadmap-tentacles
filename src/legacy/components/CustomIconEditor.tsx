import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, MousePointer2, Paintbrush, Trash2, Undo2, X } from 'lucide-react';
import { CustomIcon, CustomIconStroke, ThemeDef } from '../types/mindmap';
import { cloneCustomStrokes, customStrokePath } from '../utils/customIcon';

const COLORS = [
  '#4b4b4b', '#111827', '#8b5e3c', '#be6672', '#d59a2b', '#a8a338',
  '#4a9d61', '#20a37a', '#11a7c4', '#3582c8', '#665bd1', '#9a56bd',
  '#db5688', '#e4773d', '#f2f2f2', '#ffffff',
];

type Tool = 'select' | 'draw';

export function CustomIconEditor({
  theme,
  initialIcon,
  onSave,
  onClose,
}: {
  theme: ThemeDef;
  initialIcon?: CustomIcon;
  onSave: (icon: CustomIcon | undefined) => void;
  onClose: () => void;
}) {
  const [strokes, setStrokes] = useState<CustomIconStroke[]>(() => cloneCustomStrokes(initialIcon?.strokes ?? []));
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const [tool, setTool] = useState<Tool>('draw');
  const [selected, setSelected] = useState<number | null>(null);
  const [color, setColor] = useState('#4b4b4b');
  const [brushWidth, setBrushWidth] = useState(7);
  const [past, setPast] = useState<CustomIconStroke[][]>([]);
  const [, setFuture] = useState<CustomIconStroke[][]>([]);
  const activePointer = useRef<number | null>(null);
  // History lives in a ref so a fast Ctrl+Z / Ctrl+Y pair cannot hit a stale
  // passive-effect closure before React re-registers the keyboard listener.
  const historyRef = useRef<{ past: CustomIconStroke[][]; future: CustomIconStroke[][] }>({ past: [], future: [] });
  const syncHistory = () => {
    setPast([...historyRef.current.past]);
    setFuture([...historyRef.current.future]);
  };
  const commitSnapshot = () => {
    const h = historyRef.current;
    h.past = [...h.past.slice(-39), cloneCustomStrokes(strokesRef.current)];
    h.future = [];
    syncHistory();
  };
  const replaceStrokes = (next: CustomIconStroke[]) => {
    strokesRef.current = next;
    setStrokes(next);
  };
  const undo = () => {
    const h = historyRef.current;
    if (!h.past.length) return;
    const snapshot = h.past[h.past.length - 1];
    h.future = [cloneCustomStrokes(strokesRef.current), ...h.future.slice(0, 39)];
    h.past = h.past.slice(0, -1);
    replaceStrokes(cloneCustomStrokes(snapshot));
    setSelected(null);
    syncHistory();
  };
  const redo = () => {
    const h = historyRef.current;
    if (!h.future.length) return;
    const snapshot = h.future[0];
    h.past = [...h.past.slice(-39), cloneCustomStrokes(strokesRef.current)];
    h.future = h.future.slice(1);
    replaceStrokes(cloneCustomStrokes(snapshot));
    setSelected(null);
    syncHistory();
  };
  const removeSelected = () => {
    if (selected === null || !strokesRef.current[selected]) return;
    commitSnapshot();
    replaceStrokes(strokesRef.current.filter((_, i) => i !== selected));
    setSelected(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected !== null) {
        e.preventDefault();
        removeSelected();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const pointAt = (e: ReactPointerEvent<SVGSVGElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)), Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100))];
  };

  const beginStroke = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (tool !== 'draw' || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointer.current = e.pointerId;
    commitSnapshot();
    const width = brushWidth;
    replaceStrokes([...strokesRef.current, { points: [pointAt(e)], color, width }]);
    setSelected(strokesRef.current.length - 1);
  };

  const continueStroke = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (tool !== 'draw' || activePointer.current !== e.pointerId) return;
    e.preventDefault();
    const point = pointAt(e);
    const next = cloneCustomStrokes(strokesRef.current);
    const active = next[next.length - 1];
    if (!active) return;
    const prev = active.points[active.points.length - 1];
    if (Math.hypot(point[0] - prev[0], point[1] - prev[1]) > .25) active.points.push(point);
    replaceStrokes(next);
  };

  const finishStroke = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (activePointer.current !== e.pointerId) return;
    activePointer.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* Pointer may already be released. */ }
  };

  const updateSelectedStyle = (patch: Partial<CustomIconStroke>) => {
    if (selected === null || !strokesRef.current[selected]) return;
    commitSnapshot();
    replaceStrokes(strokesRef.current.map((s, i) => i === selected ? { ...s, ...patch } : s));
  };

  return (
    <div data-testid="custom-icon-editor" className="fixed inset-2 z-[80] flex flex-col overflow-hidden rounded-2xl border border-slate-400/25 bg-[#111a24] shadow-2xl sm:inset-5" style={{ borderColor: theme.borderStrong }} role="dialog" aria-modal="true" aria-label="Редактор рисованной иконки" onPointerDown={(e) => e.stopPropagation()}>
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#111a24] px-3 py-2 sm:px-4">
        <div className="flex items-center gap-1.5">
          <button title="Сохранить иконку" aria-label="Сохранить иконку" onClick={() => onSave(strokes.length ? { strokes: cloneCustomStrokes(strokes) } : undefined)} className="flex h-9 w-10 items-center justify-center rounded-lg bg-emerald-500 text-white transition hover:bg-emerald-400"><Check size={21} strokeWidth={3} /></button>
          <span className="mx-1 h-6 w-px bg-white/10" />
          <button title="Выбирать и удалять линии" aria-label="Инструмент выбора" aria-pressed={tool === 'select'} onClick={() => setTool('select')} className={`flex h-9 w-10 items-center justify-center rounded-lg transition ${tool === 'select' ? 'bg-sky-500/25 text-sky-200' : 'text-slate-300 hover:bg-white/10'}`}><MousePointer2 size={19} /></button>
          <button title="Рисовать" aria-label="Инструмент рисования" aria-pressed={tool === 'draw'} onClick={() => { setTool('draw'); setSelected(null); }} className={`flex h-9 w-10 items-center justify-center rounded-lg transition ${tool === 'draw' ? 'bg-orange-500/20 text-orange-300' : 'text-slate-300 hover:bg-white/10'}`}><Paintbrush size={19} /></button>
          <span className="mx-1 h-6 w-px bg-white/10" />
          <button title="Отменить штрих (Ctrl+Z)" aria-label="Отменить штрих" onClick={undo} disabled={!past.length} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 disabled:opacity-30"><Undo2 size={17} /></button>
          <label className="hidden items-center gap-2 px-1 sm:flex" title="Толщина кисти">
            <span className="h-px w-7 bg-slate-500" />
            <input aria-label="Толщина кисти" type="range" min="2" max="20" step="1" value={brushWidth} onChange={(e) => { const n = Number(e.target.value); setBrushWidth(n); updateSelectedStyle({ width: n / 4 }); }} className="w-20 accent-sky-400" />
            <span className="h-px w-7 bg-slate-500" />
          </label>
        </div>
        <div className="flex items-center gap-1">
          <div className="grid grid-cols-8 gap-1 sm:grid-cols-8">
            {COLORS.map((c) => <button key={c} type="button" aria-label={`Цвет ${c}`} title={c} onClick={() => { setColor(c); updateSelectedStyle({ color: c }); }} className={`h-[17px] w-[17px] rounded-full border-2 transition-transform hover:scale-125 ${color === c ? 'scale-110 border-white' : 'border-white/25'}`} style={{ backgroundColor: c }} />)}
          </div>
          <label title="Свой цвет" className="relative ml-1 h-7 w-7 overflow-hidden rounded-full border border-white/35">
            <span className="absolute inset-0 flex items-center justify-center text-white">+</span>
            <input aria-label="Выбрать свой цвет" type="color" value={color} onChange={(e) => { setColor(e.target.value); updateSelectedStyle({ color: e.target.value }); }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          </label>
          <button title="Удалить выбранную линию" aria-label="Удалить выбранную линию" disabled={selected === null} onClick={removeSelected} className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/15 disabled:opacity-30"><Trash2 size={16} /></button>
          <button title="Очистить рисунок" aria-label="Очистить рисунок" onClick={() => { if (!strokes.length) return; commitSnapshot(); replaceStrokes([]); setSelected(null); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10"><span className="font-mono text-xs">CLR</span></button>
          <button title="Закрыть без сохранения" aria-label="Закрыть без сохранения" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10"><X size={19} /></button>
        </div>
      </header>
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-[#eef1f4] p-3 sm:p-8">
        <div className="relative h-full max-h-[min(72vh,700px)] aspect-square w-auto max-w-full overflow-hidden rounded-lg bg-white shadow-xl">
          <svg data-testid="drawing-canvas" viewBox="0 0 100 100" preserveAspectRatio="none" className={`h-full w-full touch-none ${tool === 'draw' ? 'cursor-crosshair' : 'cursor-default'}`} onPointerDown={beginStroke} onPointerMove={continueStroke} onPointerUp={finishStroke} onPointerCancel={finishStroke}>
            {strokes.map((stroke, index) => {
              const d = customStrokePath(stroke.points);
              const isSelected = index === selected;
              return <g key={index}>
                {isSelected && <path d={d} fill="none" stroke="#38a5e8" strokeWidth={stroke.width + 3} strokeOpacity=".32" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />}
                <path data-testid="custom-icon-stroke" data-stroke-index={index} d={d} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: tool === 'select' ? 'stroke' : 'none', cursor: tool === 'select' ? 'pointer' : undefined }} onPointerDown={tool === 'select' ? (e) => { e.stopPropagation(); setSelected(index); setColor(stroke.color); setBrushWidth(Math.max(2, Math.min(20, Math.round(stroke.width * 4)))); } : undefined} />
              </g>;
            })}
          </svg>
          {strokes.length === 0 && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center text-slate-300"><Paintbrush size={30} strokeWidth={1.2} /><span className="mt-2 text-xs">Нарисуйте значок мышью или тачпадом</span><span className="mt-1 text-[10px]">Фон иконки останется прозрачным</span></div>}
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#111a24] px-4 py-2 text-[10px] text-slate-400">
        <span>Кисть — рисовать · Курсор — выбрать линию и удалить · Ctrl+Z — отменить</span>
        <span>{strokes.length} штрих{strokes.length === 1 ? '' : strokes.length < 5 ? 'а' : 'ов'} · прозрачный фон · SVG</span>
      </footer>
    </div>
  );
}