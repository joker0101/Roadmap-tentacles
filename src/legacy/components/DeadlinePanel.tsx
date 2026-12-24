import { CalendarClock, X } from 'lucide-react';
import type { Member } from '@/collab/protocol';
import { byDeadline, daysBetween, dueState, dueText, ownTasks, today } from '@/collab/deadlines';
import type { MindMapDoc, QuickFilter, ThemeDef } from '../types/mindmap';
import { DUE_COLOR } from './NodeTasks';

/** Список сроков карты: просроченные сверху, полосы показывают, сколько дней до срока. */
export function DeadlinePanel({ map, theme, members, filter, onFilter, onSelect, onClose }: { map: MindMapDoc; theme: ThemeDef; members: Member[]; filter: QuickFilter; onFilter: (f: QuickFilter) => void; onSelect: (id: string) => void; onClose: () => void }) {
  const day = today();
  const items = byDeadline(Object.values(map.nodes), day);
  const count = (s: string) => items.filter((n) => dueState(n, day) === s).length;
  const span = Math.max(7, ...items.map((n) => Math.abs(daysBetween(day, n.dueAt!))));
  const chip = (id: QuickFilter, label: string, color: string) => <button type="button" onClick={() => onFilter(filter === id ? 'all' : id)} aria-pressed={filter === id} className="rounded-full border px-2.5 py-1 text-[11px] font-semibold" style={{ borderColor: filter === id ? color : theme.border, background: filter === id ? `${color}22` : 'transparent', color: filter === id ? color : theme.text }}>{label}</button>;
  return <aside data-testid="deadline-panel" aria-label="Сроки карты" onPointerDown={(e) => e.stopPropagation()} className="animate-pop-in fixed left-4 top-[104px] z-30 flex max-h-[calc(100vh-10rem)] w-[min(340px,calc(100vw-32px))] flex-col rounded-2xl border backdrop-blur-md" style={{ backgroundColor: theme.surface, borderColor: theme.borderStrong, boxShadow: theme.shadow, color: theme.text }}>
    <div className="flex items-center gap-2 border-b px-3.5 py-2.5 text-xs font-semibold" style={{ borderColor: theme.border }}><CalendarClock size={14} style={{ color: theme.accent }} />Сроки<button type="button" aria-label="Закрыть сроки" onClick={onClose} className="ml-auto rounded p-1 hover:bg-sky-500/15"><X size={14} /></button></div>
    <div className="flex flex-wrap gap-1.5 px-3.5 py-2.5">{chip('overdue', `Просрочено ${count('overdue')}`, DUE_COLOR.overdue)}{chip('soon', `Скоро ${count('soon')}`, DUE_COLOR.soon)}</div>
    <ul className="thin-scroll min-h-0 space-y-1 overflow-y-auto px-2 pb-2">
      {items.map((n) => {
        const state = dueState(n, day)!, left = daysBetween(day, n.dueAt!), { done, total } = ownTasks(n), color = DUE_COLOR[state];
        const who = members.find((m) => m.id === n.assigneeId)?.name;
        return <li key={n.id}><button type="button" onClick={() => onSelect(n.id)} className="w-full rounded-xl px-2 py-1.5 text-left hover:bg-sky-500/10">
          <span className="flex items-baseline gap-2 text-[12px]"><span className={`min-w-0 flex-1 truncate ${state === 'done' ? 'line-through opacity-60' : ''}`}>{n.text || 'Без названия'}</span><b className="shrink-0 text-[11px]" style={{ color }}>{dueText(n.dueAt!, day)}</b></span>
          <span className="mt-1 block h-1 overflow-hidden rounded-full" style={{ background: theme.border }}><span className="block h-full rounded-full" style={{ width: `${Math.max(4, Math.abs(left) / span * 100)}%`, background: color }} /></span>
          <span className="mt-0.5 block text-[10px]" style={{ color: theme.textMuted }}>{state === 'done' ? 'готово' : left < 0 ? `просрочено на ${-left} дн.` : left === 0 ? 'сегодня последний день' : `осталось ${left} дн.`}{total ? ` · задачи ${done}/${total}` : ''}{who ? ` · ${who}` : ''}</span>
        </button></li>;
      })}
      {!items.length && <li className="px-2 py-3 text-[11.5px]" style={{ color: theme.textMuted }}>Сроков пока нет. Откройте заметку узла и укажите дату в поле «Срок».</li>}
    </ul>
  </aside>;
}
