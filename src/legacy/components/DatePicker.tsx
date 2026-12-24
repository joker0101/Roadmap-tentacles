import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { addDays, longDate, monthGrid, monthTitle, shiftMonth, WEEKDAYS } from '@/collab/calendar';
import { today } from '@/collab/deadlines';

const W = 276, H = 336;
const nav = 'grid h-8 w-8 place-items-center rounded-lg text-indigo-200 hover:bg-indigo-400/20 focus-visible:outline-2 focus-visible:outline-cyan-300';

/** Свой календарь вместо системного: одинаковый во всех браузерах. */
export function DatePicker({ value, onChange, label, compact = false, disabled = false, className = '' }: { value?: string; onChange: (day: string | undefined) => void; label: string; compact?: boolean; disabled?: boolean; className?: string }) {
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ left: 0, top: 0 });
  const [focus, setFocus] = useState(value ?? today());
  const day = today(), month = focus.slice(0, 7);

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(r.left, innerWidth - W - 8)), top: r.bottom + 6 + H <= innerHeight ? r.bottom + 6 : Math.max(8, r.top - H - 6) });
  }, [open]);
  useEffect(() => { if (open) panel.current?.querySelector<HTMLElement>(`[data-day="${focus}"]`)?.focus({ preventScroll: true }); }, [open, focus, at]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    // Стрелки, Enter и Escape относятся к календарю, а не к карте под ним.
    const key = (e: KeyboardEvent) => {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (step) { e.preventDefault(); setFocus((f) => addDays(f, step)); }
      else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); setFocus((f) => `${shiftMonth(f.slice(0, 7), e.key === 'PageUp' ? -1 : 1)}-01`); }
      else if (e.key === 'Escape') { setOpen(false); button.current?.focus(); }
      e.stopImmediatePropagation();
    };
    window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', key, true);
    const gone = () => setOpen(false); window.addEventListener('resize', gone);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', key, true); window.removeEventListener('resize', gone); };
  }, [open]);
  const pick = (d: string | undefined) => { onChange(d); setOpen(false); button.current?.focus(); };

  return <>
    <button ref={button} type="button" disabled={disabled} aria-label={label} aria-haspopup="dialog" aria-expanded={open} data-value={value ?? ''} title={value ? longDate(value) : label}
      onClick={() => { setFocus(value ?? today()); setOpen((v) => !v); }}
      className={compact ? `grid h-6 shrink-0 place-items-center rounded px-1 text-[10px] ${value ? 'text-cyan-300' : 'opacity-60 hover:opacity-100'} ${className}` : `flex w-full items-center gap-1.5 rounded-lg border border-indigo-400/40 bg-[#101b2c] px-2 py-1.5 text-left text-[11px] text-slate-100 hover:border-cyan-300/70 ${className}`}>
      {compact ? <CalendarDays size={13} /> : <><CalendarDays size={13} className="shrink-0 text-cyan-300" /><span className={value ? '' : 'text-slate-400'}>{value ? value.split('-').reverse().join('.') : 'Выбрать'}</span></>}
    </button>
    {open && createPortal(<div ref={panel} role="dialog" aria-label={label} data-testid="date-picker" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
      className="animate-pop-in fixed z-[90] select-none rounded-2xl border border-indigo-400/45 bg-[#0f1930] p-3 text-slate-100 shadow-[0_20px_50px_rgba(2,8,20,.75)]" style={{ width: W, left: at.left, top: at.top }}>
      <div className="mb-2 flex items-center"><button type="button" aria-label="Предыдущий месяц" className={nav} onClick={() => setFocus(`${shiftMonth(month, -1)}-01`)}><ChevronLeft size={16} /></button>
        <b aria-live="polite" className="flex-1 text-center text-[13px]" data-testid="picker-month">{monthTitle(month)}</b>
        <button type="button" aria-label="Следующий месяц" className={nav} onClick={() => setFocus(`${shiftMonth(month, 1)}-01`)}><ChevronRight size={16} /></button></div>
      <div className="grid grid-cols-7 text-center text-[10px] font-semibold text-indigo-300/80">{WEEKDAYS.map((d) => <span key={d} className="py-1">{d}</span>)}</div>
      <div className="grid grid-cols-7 gap-0.5">{monthGrid(month).map((d) => {
        const on = d === value, now = d === day, other = d.slice(0, 7) !== month;
        return <button key={d} type="button" data-day={d} aria-label={longDate(d)} aria-pressed={on} tabIndex={d === focus ? 0 : -1} onClick={() => pick(d)}
          className={`h-8 rounded-lg text-[12px] tabular-nums focus:outline-2 focus:outline-cyan-300 ${on ? 'bg-gradient-to-br from-indigo-400 to-cyan-300 font-bold text-slate-950' : now ? 'font-bold text-cyan-300 ring-1 ring-cyan-300/60' : other ? 'text-slate-500' : 'hover:bg-indigo-400/20'}`}>{Number(d.slice(8))}</button>;
      })}</div>
      <div className="mt-2 flex gap-2 border-t border-indigo-400/20 pt-2">
        <button type="button" onClick={() => pick(day)} className="flex-1 rounded-lg bg-indigo-400/20 py-1.5 text-[12px] font-semibold text-indigo-100 hover:bg-indigo-400/30">Сегодня</button>
        <button type="button" disabled={!value} onClick={() => pick(undefined)} className="flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[12px] text-slate-300 hover:bg-white/5 disabled:opacity-40"><X size={12} />Сбросить</button></div>
    </div>, document.body)}
  </>;
}
