import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { LANGS, type AiStatus, type Lang } from '@/collab/ai-text';
import { setConsent, showTranslation, useConsent, useShown, type AiScope } from '@/collab/client/ai';

/** Разрешение читать текст: своё у каждого человека и каждой карты. */
export function ConsentSwitch({ scope, label }: { scope: AiScope; label?: string }) {
  const on = useConsent(scope);
  return <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-white/[0.05] p-3 text-[12px] leading-snug text-slate-100">
    <input type="checkbox" role="switch" data-testid="ai-allow" checked={on} onChange={(e) => setConsent(scope, e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-cyan-300" />
    <span>{label ?? (scope.chat ? 'Разрешить ИИ читать переписку' : 'Разрешить ИИ читать содержимое этой карты')}
      <span className="mt-0.5 block text-[11px] text-slate-400">{on ? 'Текст расшифровывается на этом устройстве и уходит только в Ollama на вашем сервере. Обращение попадёт в журнал безопасности, сам текст в журнал не пишется.' : scope.chat ? 'Пока выключено, ИИ не видит сообщений.' : 'Пока выключено, ИИ видит только структуру, статусы и сроки.'}</span></span>
  </label>;
}

export function AiState({ status, onCheck }: { status: AiStatus | null; onCheck: () => void }) {
  if (!status || status.ready) return null;
  return <div role="alert" data-testid="ai-offline" className="rounded-xl bg-amber-400/10 px-3 py-2.5 text-[12px] leading-snug text-amber-100"><b>{status.message}</b>{status.hint && <span className="mt-1 block text-amber-100/80">{status.hint}</span>}
    <button type="button" onClick={onCheck} className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-amber-200/30 px-2 py-1 text-[11px] hover:bg-amber-200/10"><RefreshCw size={11} />Проверить снова</button></div>;
}

/** Флаги рисуем сами: Windows показывает эмодзи-флаги буквами. */
function Flag({ id }: { id: Lang }) {
  const art: Record<Lang, ReactNode> = {
    ru: <><path fill="#fff" d="M0 0h21v5H0z" /><path fill="#1c57b5" d="M0 5h21v5H0z" /><path fill="#d52b1e" d="M0 10h21v5H0z" /></>,
    en: <><path fill="#1f3a7a" d="M0 0h21v15H0z" /><path stroke="#fff" strokeWidth="3" d="m0 0 21 15M21 0 0 15" /><path stroke="#cf142b" strokeWidth="1.2" d="m0 0 21 15M21 0 0 15" /><path stroke="#fff" strokeWidth="5" d="M10.5 0v15M0 7.5h21" /><path stroke="#cf142b" strokeWidth="3" d="M10.5 0v15M0 7.5h21" /></>,
    zh: <><path fill="#de2910" d="M0 0h21v15H0z" /><path fill="#ffde00" d="m4 2 .7 2.1h2.2L5.1 5.4l.7 2.1L4 6.2 2.2 7.5l.7-2.1L1.1 4.1h2.2zM8.5 1.5h1v1h-1zM10.3 3.3h1v1h-1zM10.3 5.7h1v1h-1zM8.5 7.5h1v1h-1z" /></>,
    be: <><path fill="#c8313e" d="M0 0h21v10H0z" /><path fill="#4aa657" d="M0 10h21v5H0z" /><path fill="#fff" d="M0 0h3v15H0z" /><path stroke="#c8313e" strokeDasharray="1.5 1" d="M1.5 0v15" /></>,
  };
  return <svg viewBox="0 0 21 15" width="21" height="15" className="shrink-0 rounded-[2px]" aria-hidden="true">{art[id]}</svg>;
}
export function LangButtons({ disabled, value, onPick }: { disabled?: boolean; value?: Lang; onPick: (lang: Lang) => void }) {
  return <div className="flex gap-1" role="group" aria-label="Язык перевода">{LANGS.map((l) => <button key={l.id} type="button" disabled={disabled} data-testid={`lang-${l.id}`} title={l.name} aria-label={`Перевести: ${l.name}`} aria-pressed={value === l.id} onClick={() => onPick(l.id)}
    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold text-slate-100 disabled:opacity-40 ${value === l.id ? 'border-cyan-300 bg-cyan-300/15' : 'border-white/15 hover:bg-white/10'}`}><Flag id={l.id} />{l.label}</button>)}</div>;
}

/** Текст, который написал другой человек. Перевод виден только здесь, исходник у остальных не меняется. */
export function ForeignText({ id, text }: { id: string; text: string }) {
  const shown = useShown(id, text);
  return <><span className="select-text" data-tr-key={id} data-tr-original={text}>{shown ?? text}</span>{shown !== null && <button type="button" data-testid="show-original" onClick={() => showTranslation(id, text, null)} className="ml-1.5 whitespace-nowrap text-[10px] underline opacity-60 hover:opacity-100">перевод · показать оригинал</button>}</>;
}
