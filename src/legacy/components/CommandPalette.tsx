import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Search } from 'lucide-react';

export interface PaletteItem { id: string; group: 'Команды' | 'Карты' | 'Узлы'; title: string; hint?: string; keys?: string; words?: string; icon: ReactNode; run: () => void }
const fold = (v: string) => v.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ');
const LIMIT = { Команды: 30, Карты: 12, Узлы: 30 };

/** Поиск по словам запроса. Совпадение с началом названия стоит выше. */
export function filterItems(items: PaletteItem[], query: string) {
  const words = fold(query).trim().split(' ').filter(Boolean);
  const hits = items.map((item) => {
    const title = fold(item.title), all = `${title} ${fold(item.words ?? '')} ${fold(item.hint ?? '')}`;
    if (!words.every((w) => all.includes(w))) return null;
    return { item, score: !words.length ? 0 : title.startsWith(words[0]) ? 3 : words.every((w) => title.includes(w)) ? 2 : 1 };
  }).filter((x) => x !== null).sort((a, b) => b.score - a.score);
  const groups = (['Команды', 'Карты', 'Узлы'] as const).map((group) => ({ group, best: 0, list: hits.filter((h) => h.item.group === group && (words.length || group !== 'Узлы')) }));
  for (const g of groups) g.best = g.list[0]?.score ?? 0;
  return groups.filter((g) => g.list.length).sort((a, b) => b.best - a.best).map((g) => ({ group: g.group, items: g.list.slice(0, LIMIT[g.group]).map((h) => h.item) }));
}

/** Палитра Ctrl+K: команды, карты и узлы. Ищет на устройстве по уже открытым картам. */
export function CommandPalette({ items, onClose }: { items: PaletteItem[]; onClose: () => void }) {
  const [query, setQuery] = useState(''), [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => filterItems(items, query), [items, query]), flat = groups.flatMap((g) => g.items);
  const current = flat[Math.min(at, flat.length - 1)];
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [current?.id]);
  const go = (item?: PaletteItem) => { if (!item) return; onClose(); item.run(); };
  return createPortal(<div className="fixed inset-0 z-[82] flex justify-center bg-black/55 px-3 pt-[10vh] backdrop-blur-[2px]" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label="Команды и поиск" data-testid="command-palette" className="flex h-fit max-h-[70vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-indigo-400/45 bg-[#101a30] text-slate-100 shadow-2xl"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); onClose(); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (flat.length) setAt((Math.min(at, flat.length - 1) + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length); }
        else if (e.key === 'Enter') { e.preventDefault(); go(current); }
        else if (e.key === 'Tab') e.preventDefault();
        else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); onClose(); }
      }}>
      <label className="flex items-center gap-2.5 border-b border-indigo-400/20 px-4 py-3"><Search size={16} className="shrink-0 text-cyan-300" /><input autoFocus type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={current ? `palette-${current.id}` : undefined} aria-label="Команда, карта или узел" value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }} placeholder="Команда, карта или узел" className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-slate-500" /></label>
      <div ref={list} id="palette-list" role="listbox" aria-label="Результаты" className="thin-scroll min-h-0 overflow-y-auto p-1.5">
        {groups.map((g) => <div key={g.group} role="group" aria-label={g.group}><div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold text-slate-400">{g.group}</div>
          {g.items.map((item) => <button key={item.id} id={`palette-${item.id}`} type="button" role="option" tabIndex={-1} aria-selected={item === current} data-testid="palette-item" onPointerMove={() => { const i = flat.indexOf(item); if (i !== at) setAt(i); }} onClick={() => go(item)} className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] ${item === current ? 'bg-indigo-400/25' : ''}`}>
            <span className="shrink-0 text-indigo-300">{item.icon}</span><span className="min-w-0 flex-1 truncate">{item.title}</span>{item.hint && <span className="max-w-[40%] truncate text-[11.5px] text-slate-400">{item.hint}</span>}{item.keys && <kbd className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-300">{item.keys}</kbd>}{item === current && <CornerDownLeft size={13} className="shrink-0 text-cyan-300" />}</button>)}</div>)}
        {!flat.length && <p className="p-4 text-center text-[12.5px] text-slate-400">Ничего не нашлось.</p>}
      </div>
    </div>
  </div>, document.body);
}
