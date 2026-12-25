import { useEffect, useRef, useState } from 'react';
import { Brain, CornerDownLeft, ListPlus, Plus, Square, X } from 'lucide-react';
import { CHAT_PROMPT, mapContext, SUMMARY_PROMPT } from '@/collab/ai-text';
import { askAi, isStopped, useAiStatus, useConsent, type AiScope } from '@/collab/client/ai';
import type { MindMapDoc } from '../types/mindmap';
import { AiState, ConsentSwitch, ForeignText } from './AiParts';

interface Turn { id: number; role: 'user' | 'assistant'; content: string; /** Ответ построен по тексту карты. */ secret: boolean }
/** Диалоги живут в памяти вкладки: закрыли панель — разговор остался, перезагрузили страницу — исчез. */
const talks = new Map<string, Turn[]>();
let next = 1;

/** Строки списка из ответа становятся отдельными задачами, обычный текст — одной. */
export function replyTasks(text: string) {
  const plain = (s: string) => s.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const rows = text.split('\n').map((r) => /^\s*(?:[-*•–]|\d+[.)])\s+(.+)$/.exec(r)?.[1]).filter((r): r is string => Boolean(r)).map(plain).filter(Boolean);
  return rows.length > 1 ? rows.slice(0, 20) : [plain(text)].filter(Boolean);
}

export function AiChat({ map, scope, target, onNode, onTasks, onClose }: { map: MindMapDoc; scope: AiScope; target: string; onNode: (text: string, placement?: 'inside' | 'beside') => void; onTasks: (tasks: string[]) => void; onClose: () => void }) {
  const { status, check } = useAiStatus();
  const consent = useConsent(scope);
  const [turns, setTurns] = useState<Turn[]>(() => talks.get(scope.id) ?? []);
  const [draft, setDraft] = useState('');
  const [live, setLive] = useState<string | null>(null);
  const [error, setError] = useState('');
  const stop = useRef<AbortController | null>(null), end = useRef<HTMLDivElement>(null);
  useEffect(() => { talks.set(scope.id, turns); }, [scope.id, turns]);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns, live]);
  const send = async (text: string, summary = false) => {
    if (!text.trim() || live !== null) return;
    // Разрешение отозвали: ответы, построенные по тексту карты, модели больше не показываем.
    const past = turns.filter((t) => consent || !t.secret).slice(-30), ask: Turn = { id: next++, role: 'user', content: text.trim(), secret: false };
    const ctl = new AbortController(); stop.current = ctl; setTurns((t) => [...t, ask]); setDraft(''); setError(''); setLive('');
    let got = '';
    const keep = () => { if (got.trim()) setTurns((t) => [...t, { id: next++, role: 'assistant', content: got.trim(), secret: consent }]); };
    try {
      const context = mapContext(map, consent, new Date().toLocaleDateString('ru-RU'));
      await askAi({ kind: 'chat', purpose: summary ? 'summary' : 'chat', scope, content: consent, signal: ctl.signal, onText: (all) => { got = all; setLive(all); },
        messages: [{ role: 'system', content: `${CHAT_PROMPT}\n\n${context}` }, ...past.map(({ role, content }) => ({ role, content })), { role: 'user', content: summary ? SUMMARY_PROMPT : ask.content }] });
      if (!got.trim()) throw new Error('ИИ вернул пустой ответ. Повторите вопрос.');
      keep();
    } catch (e) { keep(); if (!isStopped(e)) { setError(e instanceof Error ? e.message : 'ИИ не ответил.'); void check(); } }
    finally { setLive(null); }
  };
  const mini = 'flex items-center gap-1 rounded-md border border-white/15 px-1.5 py-1 text-[10.5px] text-slate-300 hover:bg-white/10';
  // 8.08: на телефоне с открытой клавиатурой видимая высота меньше экрана — панель и поле ввода держим в ней.
  const [viewH, setViewH] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => setViewH(Math.round(vv.height));
    fit(); vv.addEventListener('resize', fit);
    return () => vv.removeEventListener('resize', fit);
  }, []);
  return <aside aria-label="ИИ-ассистент" data-testid="ai-chat" data-view-h={viewH ?? undefined} style={viewH ? { height: viewH } : undefined} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
    className="fixed bottom-0 right-0 top-0 z-[45] flex w-full max-w-[380px] flex-col border-l border-indigo-400/40 bg-[#0d162a] text-slate-100 shadow-2xl">
    <header className="flex items-center gap-2 border-b border-white/10 px-4 py-3"><Brain size={17} className="text-cyan-300" /><div className="min-w-0 flex-1"><h2 className="text-[14px] font-bold">ИИ-ассистент</h2><p className="truncate text-[10.5px] text-slate-400">{status?.ready ? `${status.model}, работает на вашем сервере` : 'Ollama на вашем сервере'}</p></div>
      <button type="button" data-testid="ai-new" onClick={() => { stop.current?.abort(); setTurns([]); setError(''); }} className={mini}><Plus size={11} />Новый диалог</button><button type="button" aria-label="Закрыть ассистента" onClick={onClose} className="p-1 text-slate-400 hover:text-white"><X size={16} /></button></header>
    <div className="space-y-2 px-4 pt-3"><ConsentSwitch scope={scope} /><AiState status={status} onCheck={() => { void check(); }} /></div>
    <div className="thin-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
      {!turns.length && live === null && <div className="space-y-2 pt-2 text-[12.5px] leading-relaxed text-slate-400"><p>Спросите о проекте. {consent ? 'Ассистент видит узлы, задачи и сроки этой карты.' : 'Ассистент видит структуру, статусы и сроки, но не тексты.'} Разговор хранится только в этой вкладке.</p>
        <button type="button" data-testid="ai-summary" disabled={!status?.ready} onClick={() => { void send('Резюме карты', true); }} className="rounded-lg border border-indigo-400/40 px-3 py-1.5 text-[12px] font-semibold text-slate-100 hover:bg-indigo-400/15 disabled:opacity-40">Резюме карты</button></div>}
      {turns.map((t) => <div key={t.id} data-testid={`ai-${t.role}`} className={t.role === 'user' ? 'ml-8 rounded-2xl bg-indigo-400/20 px-3 py-2 text-[12.5px]' : 'text-[12.5px] leading-relaxed'}>
        <p className="whitespace-pre-wrap break-words">{t.role === 'user' ? t.content : <ForeignText id={`ai:${t.id}`} text={t.content} />}</p>
        {t.role === 'assistant' && <div className="mt-1.5 flex flex-wrap gap-1.5"><button type="button" title={`В узел «${target}»`} onClick={() => onNode(t.content)} className={mini}><CornerDownLeft size={11} />Вставить как узел</button><button type="button" title={`Рядом с веткой «${target}»`} data-testid="ai-chat-beside" onClick={() => onNode(t.content, 'beside')} className={mini}>Рядом с веткой</button><button type="button" title={`В узел «${target}»`} onClick={() => onTasks(replyTasks(t.content))} className={mini}><ListPlus size={11} />Добавить задачу</button></div>}
      </div>)}
      {live !== null && <p data-testid="ai-live" className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed">{live || <span className="animate-pulse text-slate-400">ИИ думает…</span>}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-500/15 px-3 py-2 text-[12px] text-rose-100">{error}</p>}
      <div ref={end} />
    </div>
    <form onSubmit={(e) => { e.preventDefault(); void send(draft); }} className="border-t border-white/10 p-3">
      <p className="mb-1.5 truncate text-[10.5px] text-slate-500">Вставка пойдёт в узел «{target}»</p>
      <div className="flex items-end gap-2"><textarea rows={2} aria-label="Вопрос ассистенту" onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })} value={draft} maxLength={8000} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }} placeholder="Вопрос. Enter — отправить" className="min-w-0 flex-1 resize-none rounded-xl border border-indigo-400/30 bg-slate-950/50 p-2 text-[12.5px] outline-none focus:border-cyan-300" />
        {live !== null ? <button type="button" aria-label="Остановить ответ" onClick={() => stop.current?.abort()} className="rounded-xl border border-white/20 p-2.5"><Square size={14} /></button> : <button aria-label="Спросить" disabled={!draft.trim() || !status?.ready} className="rounded-xl bg-indigo-400 p-2.5 text-slate-950 disabled:opacity-40"><CornerDownLeft size={14} /></button>}</div>
    </form>
  </aside>;
}
