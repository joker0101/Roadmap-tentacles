import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChartGantt, X } from 'lucide-react';
import { addDays, ganttGroups, longDate, MONTHS, monthTitle } from '@/collab/calendar';
import { daysBetween, today } from '@/collab/deadlines';
import { NODE_STATUS_META, type MindMapDoc } from '../types/mindmap';
import { DUE_COLOR } from './NodeTasks';

const SCALES = [['Дни', 30], ['Недели', 11], ['Месяцы', 4]] as const;
const ROW = 34, HEAD = 46;

/** Диаграмма сроков карты. Строится только по статусам и датам. */
export function GanttView({ map, onOpen, onClose }: { map: MindMapDoc; onOpen: (nodeId: string) => void; onClose: () => void }) {
  const day = today(), groups = useMemo(() => ganttGroups(map, day), [map, day]);
  const [px, setPx] = useState<number>(11);
  const scroll = useRef<HTMLDivElement>(null);
  const all = groups.flatMap((g) => g.bars);
  const from = addDays([day, ...all.map((b) => b.start)].sort()[0], -4), to = addDays([day, ...all.map((b) => b.end)].sort().at(-1)!, 10);
  const count = daysBetween(from, to) + 1, x = (d: string) => daysBetween(from, d) * px;
  const days = Array.from({ length: count }, (_, i) => addDays(from, i));
  const months = [...new Set(days.map((d) => d.slice(0, 7)))].map((m) => { const own = days.filter((d) => d.startsWith(m)); return { m, left: x(own[0]), width: own.length * px }; });
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); e.stopImmediatePropagation(); }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, [onClose]);
  useEffect(() => { const el = scroll.current; if (el) el.scrollLeft = Math.max(0, x(day) - el.clientWidth / 3); }, [px]); // eslint-disable-line react-hooks/exhaustive-deps
  const short = (v: string) => `${v.slice(8)}.${v.slice(5, 7)}`, wide = (b: { start: string; end: string }) => (daysBetween(b.start, b.end) + 1) * px > 46;
  const side = 'sticky left-0 z-10 w-[130px] shrink-0 truncate border-r border-indigo-400/20 bg-[#0c1628] px-2.5 sm:w-[230px]';

  return createPortal(<div role="dialog" aria-modal="true" aria-label="Диаграмма сроков" data-testid="gantt-view" onPointerDown={(e) => e.stopPropagation()} className="fixed inset-0 z-[72] flex flex-col bg-[#0a1322] text-slate-100">
    <header className="flex items-center gap-2 border-b border-indigo-400/20 px-3 py-2.5 sm:px-5"><ChartGantt size={18} className="text-cyan-300" /><b className="hidden text-[14px] sm:block">Диаграмма</b><span className="hidden min-w-0 truncate text-[12px] text-slate-400 md:block">{map.title}</span>
      <div className="ml-auto flex rounded-lg bg-indigo-400/10 p-0.5" role="group" aria-label="Шкала времени">{SCALES.map(([label, v]) => <button key={v} type="button" aria-pressed={px === v} onClick={() => setPx(v)} className={`rounded-md px-2.5 py-1.5 text-[12px] ${px === v ? 'bg-indigo-400/35 font-semibold' : 'text-slate-300 hover:text-white'}`}>{label}</button>)}</div>
      <button type="button" aria-label="Закрыть диаграмму" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/10"><X size={18} /></button></header>
    {!all.length ? <p className="m-auto max-w-sm p-6 text-center text-[13px] leading-relaxed text-slate-300">Полос пока нет. Поставьте срок в карточке узла, и он появится на диаграмме.</p>
      : <div ref={scroll} className="thin-scroll min-h-0 flex-1 overflow-auto"><div className="relative w-max min-w-full">
        <div className="sticky top-0 z-20 flex border-b border-indigo-400/20 bg-[#0c1628]" style={{ height: HEAD }}><div className={`${side} z-30 flex items-center text-[11px] text-slate-400`}>Ветка и узел</div>
          <div className="relative" style={{ width: count * px }}>{months.map((m) => <span key={m.m} className="absolute top-1 truncate border-l border-indigo-400/25 pl-1.5 text-[11px] font-semibold text-indigo-200" style={{ left: m.left, width: m.width }}>{m.width > 90 ? monthTitle(m.m) : MONTHS[Number(m.m.slice(5)) - 1].slice(0, 3)}</span>)}
            {days.map((d) => (px >= 30 || (px >= 11 && new Date(d).getUTCDay() === 1)) && <span key={d} className={`absolute bottom-1 text-[10px] tabular-nums ${d === day ? 'font-bold text-cyan-300' : 'text-slate-400'}`} style={{ left: x(d) + 3 }}>{Number(d.slice(8))}</span>)}</div></div>
        <div className="pointer-events-none absolute inset-y-0 left-[130px] sm:left-[230px]"><span data-testid="gantt-today" className="absolute inset-y-0 border-l-2 border-cyan-300/60" style={{ left: x(day) + px / 2 }} /></div>
        {groups.map((g) => <section key={g.id} data-testid="gantt-group" aria-label={g.text}>
          <div className="flex border-b border-indigo-400/10 bg-indigo-400/[0.07]" style={{ height: 28 }}><b className={`${side} !bg-[#121f38] text-[12px] leading-7`} title={g.text}>{g.text}</b></div>
          {g.bars.map((b) => <div key={b.nodeId} className="flex border-b border-white/[0.04]" style={{ height: ROW }}>
            <button type="button" onClick={() => onOpen(b.nodeId)} title={b.text} className={`${side} text-left text-[12px] text-slate-300 hover:text-cyan-200`}>{b.text}</button>
            <div className="relative" style={{ width: count * px }}><button type="button" data-testid="gantt-bar" data-node={b.nodeId} data-start={b.start} data-end={b.end} data-state={b.state} onClick={() => onOpen(b.nodeId)} title={`${b.text}\n${longDate(b.end)} · ${NODE_STATUS_META[b.status as keyof typeof NODE_STATUS_META]?.label ?? ''}`}
              className="absolute top-1.5 h-[22px] overflow-hidden rounded-md px-1.5 text-left text-[10.5px] font-semibold leading-[22px] text-slate-950 hover:brightness-110" style={{ left: x(b.start), width: Math.max(8, (daysBetween(b.start, b.end) + 1) * px - 2), background: b.state === 'later' && b.status === 'in_progress' ? '#818cf8' : DUE_COLOR[b.state] }}>{wide(b) && short(b.end)}</button>{!wide(b) && <span className="pointer-events-none absolute top-1.5 text-[10.5px] leading-[22px] text-slate-300" style={{ left: x(b.end) + px + 5 }}>{short(b.end)}</span>}</div>
          </div>)}
        </section>)}
      </div></div>}
    {all.length > 0 && <footer className="flex flex-wrap gap-x-4 gap-y-1 border-t border-indigo-400/20 px-3 py-2 text-[11px] text-slate-400 sm:px-5">{([['просрочено', DUE_COLOR.overdue], ['до 3 дней', DUE_COLOR.soon], ['в работе', '#818cf8'], ['позже', DUE_COLOR.later], ['готово', DUE_COLOR.done]] as const).map(([t, c]) => <span key={t} className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{t}</span>)}<span>Правый край — срок. Начало условное: после предыдущего срока ветки.</span></footer>}
  </div>, document.body);
}
