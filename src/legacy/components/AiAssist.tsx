import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, X } from 'lucide-react';

const ACTIONS = [['split', 'Разбить на подзадачи'], ['dates', 'Предложить сроки'], ['risks', 'Найти риски'], ['options', 'Альтернативные варианты']] as const;

/** Заготовка ИИ-помощника. Ничего не отправляет: запросов в сеть здесь нет и содержимое карты никуда не передаётся. */
export function AiAssist({ title, onClose }: { title: string; onClose: () => void }) {
  const [prompt, setPrompt] = useState('');
  const [action, setAction] = useState<string>('split');
  const [allow, setAllow] = useState(false);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { onClose(); } e.stopImmediatePropagation(); }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, [onClose]);
  return createPortal(<div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px]" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label="Развить с ИИ" data-testid="ai-dialog" className="thin-scroll max-h-[92vh] w-full max-w-[460px] space-y-3.5 overflow-y-auto rounded-2xl border border-indigo-400/45 bg-[#101a30] p-5 text-slate-100 shadow-2xl">
      <div className="flex items-start gap-2"><Brain size={18} className="mt-0.5 shrink-0 text-cyan-300" /><div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold">Развить с ИИ</h2><p className="truncate text-[12px] text-slate-400">{title}</p></div><button type="button" aria-label="Закрыть" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-white"><X size={16} /></button></div>
      <label className="block text-[12px] text-slate-300">Промпт или направление
        <textarea autoFocus rows={3} maxLength={2000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Например: сделай упор на печать без поддержек" className="mt-1 w-full resize-y rounded-xl border border-indigo-400/30 bg-slate-950/50 p-2.5 text-[13px] outline-none focus:border-cyan-300" /></label>
      <fieldset><legend className="mb-1.5 text-[12px] text-slate-300">Что сделать</legend><div className="grid gap-1.5 sm:grid-cols-2">{ACTIONS.map(([id, text]) => <label key={id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-[12.5px] ${action === id ? 'border-cyan-300/70 bg-indigo-400/20' : 'border-indigo-400/20 hover:border-indigo-400/50'}`}><input type="radio" name="ai-action" value={id} checked={action === id} onChange={() => setAction(id)} className="accent-cyan-300" />{text}</label>)}</div></fieldset>
      <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-white/[0.04] p-3 text-[12px] leading-snug"><input type="checkbox" role="switch" data-testid="ai-allow" checked={allow} onChange={(e) => setAllow(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-cyan-300" /><span>Разрешить расшифровать содержимое этой карты для ИИ-запроса</span></label>
      <div><button type="button" disabled data-testid="ai-generate" className="w-full cursor-not-allowed rounded-xl bg-indigo-400/25 py-2.5 text-[13px] font-bold text-indigo-100/70">Сгенерировать</button>
        <p role="note" className="mt-2 rounded-lg bg-amber-400/10 px-3 py-2 text-[12px] text-amber-100">ИИ будет подключён на следующем этапе. Сейчас ничего никуда не отправляется.</p></div>
    </div>
  </div>, document.body);
}
