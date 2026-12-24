import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { dueItems, longDate, monthGrid, monthTitle, shiftMonth, WEEKDAYS, type DueItem, type DueNode } from '@/collab/calendar';
import { today } from '@/collab/deadlines';
import { DUE_COLOR } from './NodeTasks';

export interface CalendarSource { id: string; title: string; nodes: Record<string, DueNode> }

/** Сроки по дням. Дат и статусов достаточно: карту для этого расшифровывать не нужно, имена появляются, только если карта уже открыта на устройстве. */
export function CalendarView({ maps, onOpen, onClose, names, embedded = false }: { embedded?: boolean; maps: CalendarSource[]; onOpen: (mapId: string, nodeId: string) => void; onClose: () => void; names?: (mapId: string) => Promise<CalendarSource | null> }) {
  const day = today();
  const [month, setMonth] = useState(day.slice(0, 7));
  const [picked, setPicked] = useState(day);
  const [known, setKnown] = useState<Record<string, CalendarSource>>({});
  const items = useMemo(() => maps.flatMap((m) => dueItems(known[m.id] ?? m, day)), [maps, known, day]);
  const byDay = useMemo(() => { const m = new Map<string, DueItem[]>(); for (const i of items) m.set(i.dueAt, [...(m.get(i.dueAt) ?? []), i]); return m; }, [items]);
  const list = byDay.get(picked) ?? [];
  const overdue = items.filter((i) => i.state === 'overdue');
  const many = maps.length > 1;
  useEffect(() => { const key = (e: KeyboardEvent) => { if (embedded) return; if (e.key === 'Escape') onClose(); e.stopImmediatePropagation(); }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, [onClose, embedded]);
  // Имена выбранного дня: только эти карты и только если ключ есть на устройстве.
  const missing = [...new Set(list.filter((i) => i.text === null).map((i) => i.mapId))].join();
  useEffect(() => { let on = true; if (names) for (const id of missing.split(',').filter(Boolean)) void names(id).then((m) => { if (on && m) setKnown((k) => ({ ...k, [id]: m })); }).catch(() => {}); return () => { on = false; }; }, [missing, names]);

  const row = (i: DueItem) => <li key={`${i.mapId}:${i.nodeId}:${i.taskId ?? ''}`}><button type="button" data-testid="calendar-item" onClick={() => onOpen(i.mapId, i.nodeId)} className="flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-indigo-400/15">
    <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: DUE_COLOR[i.state] }} />
    <span className="min-w-0 flex-1"><span className={`block break-words text-[13px] ${i.state === 'done' ? 'line-through opacity-60' : ''}`}>{i.text || (i.taskId ? 'Задача' : 'Узел')}</span>
      <span className="block text-[11px]" style={{ color: i.state === 'overdue' ? DUE_COLOR.overdue : '#94a3b8' }}>{i.state === 'overdue' ? 'просрочено · ' : i.state === 'done' ? 'готово · ' : ''}{i.taskId ? 'задача' : 'узел'}{many ? ` · ${i.mapTitle}` : ''}</span></span></button></li>;

  // В карте это окно на весь экран, на начальном экране — раздел страницы.
  const view = <div role={embedded ? 'tabpanel' : 'dialog'} aria-modal={embedded ? undefined : true} aria-label="Календарь сроков" data-testid="calendar-view" onPointerDown={(e) => e.stopPropagation()} className={embedded ? 'flex min-h-[600px] flex-col overflow-hidden rounded-3xl border border-indigo-400/25 bg-[#0a1322]/95 text-slate-100 shadow-2xl' : 'fixed inset-0 z-[72] flex flex-col bg-[#0a1322] text-slate-100'}>
    <header className="flex items-center gap-2 border-b border-indigo-400/20 px-3 py-2.5 sm:px-5">
      <CalendarDays size={18} className="hidden text-cyan-300 sm:block" /><b className="hidden text-[14px] sm:block">Календарь</b>
      <div className="flex items-center gap-1 sm:ml-3"><button type="button" aria-label="Предыдущий месяц" onClick={() => setMonth(shiftMonth(month, -1))} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-indigo-400/20"><ChevronLeft size={17} /></button>
        <b className="w-32 text-center text-[13px]" data-testid="calendar-month" aria-live="polite">{monthTitle(month)}</b>
        <button type="button" aria-label="Следующий месяц" onClick={() => setMonth(shiftMonth(month, 1))} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-indigo-400/20"><ChevronRight size={17} /></button></div>
      <button type="button" onClick={() => { setMonth(day.slice(0, 7)); setPicked(day); }} className="rounded-lg bg-indigo-400/20 px-3 py-2 text-[12px] font-semibold text-indigo-100 hover:bg-indigo-400/30">Сегодня</button>
      {!embedded && <button type="button" aria-label="Закрыть календарь" onClick={onClose} className="ml-auto grid h-9 w-9 place-items-center rounded-lg hover:bg-white/10"><X size={18} /></button>}
    </header>
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="flex min-h-0 flex-[3] flex-col p-2 sm:p-4">
        <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-indigo-300/80">{WEEKDAYS.map((d) => <span key={d} className="pb-1.5">{d}</span>)}</div>
        <div className="grid min-h-[360px] flex-1 grid-cols-7 grid-rows-6 gap-1">{monthGrid(month).map((d) => {
          const all = byDay.get(d) ?? [], late = all.some((i) => i.state === 'overdue'), other = d.slice(0, 7) !== month;
          return <button key={d} type="button" data-day={d} data-count={all.length} data-overdue={late || undefined} aria-pressed={d === picked} aria-label={`${longDate(d)}, сроков: ${all.length}`} onClick={() => setPicked(d)}
            className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border p-1 text-left transition-colors ${d === picked ? 'border-cyan-300 bg-indigo-400/20' : late ? 'border-rose-400/45 bg-rose-500/10' : 'border-indigo-400/15 bg-[#0f1b30] hover:border-indigo-400/50'} ${other ? 'opacity-45' : ''}`}>
            <span className={`mb-0.5 text-[11px] tabular-nums ${d === day ? 'w-fit rounded-md bg-cyan-300 px-1 font-bold text-slate-950' : 'text-slate-300'}`}>{Number(d.slice(8))}</span>
            <span className="hidden min-h-0 space-y-0.5 overflow-hidden md:block">{all.slice(0, 3).map((i) => <span key={`${i.mapId}${i.nodeId}${i.taskId ?? ''}`} className="block truncate rounded px-1 text-[10.5px] leading-4" style={{ background: `${DUE_COLOR[i.state]}26`, color: DUE_COLOR[i.state] }}>{i.text || (i.taskId ? 'Задача' : 'Узел')}</span>)}{all.length > 3 && <span className="block px-1 text-[10px] text-slate-400">ещё {all.length - 3}</span>}</span>
            <span className="flex flex-wrap gap-0.5 md:hidden">{all.slice(0, 4).map((i) => <span key={`${i.mapId}${i.nodeId}${i.taskId ?? ''}`} className="h-1.5 w-1.5 rounded-full" style={{ background: DUE_COLOR[i.state] }} />)}</span>
          </button>;
        })}</div>
      </div>
      <aside className="thin-scroll min-h-0 flex-[2] overflow-y-auto border-t border-indigo-400/20 p-3 md:max-w-[340px] md:flex-1 md:border-l md:border-t-0">
        <h2 className="px-2.5 pb-1 text-[13px] font-bold">{picked === day ? `Сегодня, ${longDate(picked)}` : longDate(picked)}</h2>
        <ul data-testid="calendar-day">{list.map(row)}{!list.length && <li className="px-2.5 py-2 text-[12px] text-slate-400">{items.length ? 'На этот день сроков нет.' : 'Сроков пока нет. Поставьте дату в карточке узла или у задачи.'}</li>}</ul>
        {overdue.length > 0 && <><h2 className="mt-4 px-2.5 pb-1 text-[12px] font-bold text-rose-300">Просрочено: {overdue.length}</h2><ul>{overdue.filter((i) => i.dueAt !== picked).slice(0, 50).map((i) => <li key={`${i.mapId}:${i.nodeId}:${i.taskId ?? ''}`}><button type="button" onClick={() => { setPicked(i.dueAt); setMonth(i.dueAt.slice(0, 7)); }} className="flex w-full gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-rose-200 hover:bg-rose-500/10"><span className="min-w-0 flex-1 truncate">{i.text || (i.taskId ? 'Задача' : 'Узел')}</span><span className="tabular-nums">{i.dueAt.slice(8)}.{i.dueAt.slice(5, 7)}</span></button></li>)}</ul></>}
      </aside>
    </div>
  </div>;
  return embedded ? view : createPortal(view, document.body);
}
