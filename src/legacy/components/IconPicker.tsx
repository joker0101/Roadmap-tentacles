import { useState } from 'react';
import { Paintbrush, Search, X } from 'lucide-react';
import { ThemeDef } from '../types/mindmap';
import { ICON_CATALOG, ICON_CATEGORIES, TaskIcon } from './TaskIcon';

export function IconPicker({ value, theme, onSelect, onDrawCustom }: { value?: string; theme: ThemeDef; onSelect: (icon: string | undefined) => void; onDrawCustom: () => void }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Все');
  const filtered = ICON_CATALOG.filter((i) => (category === 'Все' || i.category === category) && (!query.trim() || `${i.label} ${i.id} ${i.category}`.toLowerCase().includes(query.trim().toLowerCase())));
  return (
    <div className="w-[296px]" style={{ color: theme.text }}>
      <div className="flex items-center justify-between px-1 pb-2 text-xs font-semibold">
        <span>Иконки для задач</span><span className="font-mono text-[10px] font-normal" style={{ color: theme.textMuted }}>{ICON_CATALOG.length}</span>
      </div>
      <button type="button" aria-label="Нарисовать свою иконку…" onClick={onDrawCustom} className="mb-2 flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] font-medium transition-colors hover:bg-sky-500/10" style={{ borderColor: theme.accent, color: theme.accent }}><Paintbrush size={14} /><span>Нарисовать свою иконку…</span><span className="ml-auto font-mono text-[9px] opacity-60">SVG</span></button>
      <label className="mb-2 flex items-center gap-2 rounded-lg border px-2.5 py-2" style={{ borderColor: theme.border }}>
        <Search size={13} style={{ color: theme.textMuted }} />
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Реактор, UV, космос…" className="w-full bg-transparent text-xs outline-none" />
        {query && <button title="Очистить поиск иконок" onClick={() => setQuery('')}><X size={12} /></button>}
      </label>
      <div className="thin-scroll mb-2 flex max-h-20 flex-wrap gap-1 overflow-y-auto">
        {ICON_CATEGORIES.map((c) => <button key={c} onClick={() => setCategory(c)} className="rounded-md px-2 py-1 text-[10px] transition-colors" style={{ color: category === c ? theme.accent : theme.textMuted, background: category === c ? `${theme.accent}1d` : 'transparent' }}>{c}</button>)}
      </div>
      <div className="thin-scroll grid max-h-[230px] grid-cols-8 gap-1 overflow-y-auto py-1" role="list" aria-label="Каталог иконок">
        {filtered.map((i) => <button key={i.id} onClick={() => onSelect(i.id === value ? undefined : i.id)} title={i.label} aria-label={i.label} className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-sky-500/15" style={{ background: value === i.id ? `${theme.accent}22` : undefined, color: theme.text }}><TaskIcon value={i.id} size={18} /></button>)}
      </div>
      {filtered.length === 0 && <p className="py-6 text-center text-xs" style={{ color: theme.textMuted }}>Иконок не найдено</p>}
      {value && <button onClick={() => onSelect(undefined)} className="mt-2 w-full rounded-lg border-t py-2 text-[11px] text-rose-400 hover:bg-rose-500/10" style={{ borderColor: theme.border }}>Убрать иконку</button>}
    </div>
  );
}