import { useEffect, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { MAP_TEMPLATES, type TemplateId } from '../data/mapTemplates';

export function TemplateDialog({ onCreate, onClose }: { onCreate: (id: TemplateId, title: string, dates: boolean) => void; onClose: () => void }) {
  const [id, setId] = useState<TemplateId>('print3d'), [title, setTitle] = useState(''), [dates, setDates] = useState(false);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onClose]);
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px]" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <form role="dialog" aria-modal="true" aria-label="Новая карта из шаблона" data-testid="template-dialog" onSubmit={(e) => { e.preventDefault(); onCreate(id, title, dates); }} className="thin-scroll max-h-[92vh] w-full max-w-[640px] space-y-3.5 overflow-y-auto rounded-2xl border border-indigo-400/45 bg-[#101a30] p-5 text-slate-100 shadow-2xl">
      <div className="flex items-center"><h2 className="flex-1 text-[15px] font-bold">Новая карта из шаблона</h2><button type="button" aria-label="Закрыть" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-white"><X size={16} /></button></div>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Шаблон">{MAP_TEMPLATES.map((t) => <button key={t.id} type="button" role="radio" aria-checked={id === t.id} data-testid={`template-${t.id}`} onClick={() => setId(t.id)} className={`rounded-xl border p-3 text-left ${id === t.id ? 'bg-indigo-400/15' : 'border-indigo-400/20 hover:border-indigo-400/50'}`} style={id === t.id ? { borderColor: t.accent } : undefined}>
        <b className="block text-[13.5px]">{t.title}</b><span className="mt-1 block text-[11.5px] leading-snug text-slate-400">{t.about}</span><span className="mt-1.5 block text-[11px]" style={{ color: t.accent }}>{t.stages.length} этапов, {t.stages.reduce((n, s) => n + s[3].reduce((k, x) => k + x[1].length, 0), 0)} задач</span></button>)}</div>
      <label className="block text-[12px] text-slate-300">Название<input type="text" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={MAP_TEMPLATES.find((t) => t.id === id)!.title} className="mt-1 w-full rounded-xl border border-indigo-400/30 bg-slate-950/50 px-3 py-2.5 text-[13px] outline-none focus:border-cyan-300" /></label>
      <label className="flex cursor-pointer items-center gap-2 text-[12.5px]"><input type="checkbox" data-testid="template-dates" checked={dates} onChange={(e) => setDates(e.target.checked)} className="h-4 w-4 accent-cyan-300" />Расставить примерные сроки, начиная с сегодня</label>
      <button type="submit" data-testid="template-create" className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-400 py-2.5 text-[13px] font-bold text-slate-950 hover:bg-indigo-300">Создать карту<ArrowRight size={14} /></button>
    </form>
  </div>;
}
