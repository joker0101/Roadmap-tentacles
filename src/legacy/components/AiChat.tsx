import { useEffect, useRef, useState } from 'react';
import { Brain, CornerDownLeft, ListPlus, Plus, Square, X } from 'lucide-react';
import { ALT_PROMPT, CHAT_PROMPT, mapContext, nodeContext, SUMMARY_PROMPT } from '@/collab/ai-text';
import { askAi, isStopped, useAiStatus, useConsent, type AiScope } from '@/collab/client/ai';
import { api } from '@/collab/client/api';
import { rawApi } from '@/collab/client/raw-api';
import type { MindMapDoc } from '../types/mindmap';
import { AiState, ConsentSwitch, ForeignText } from './AiParts';

/** 8.09 П4: предложение списком ждёт решения. open — ждёт; done — добавлено; replaced — заменено «Ещё подумай»; dismissed — «Нет». */
type OfferState = 'open' | 'done' | 'replaced' | 'dismissed';
interface Turn { id: number; role: 'user' | 'assistant'; content: string; /** Ответ построен по тексту карты. */ secret: boolean; /** Что ушло модели, если отличается от показанного текста. */ prompt?: string; offer?: { items: string[]; state: OfferState } }
/** Диалоги живут в памяти вкладки: закрыли панель — разговор остался, перезагрузили страницу — исчез. */
const talks = new Map<string, Turn[]>();
let next = 1;
const POS_KEY = 'tentacles_ai_chat_pos';
const DOCK_MIN_WIDTH = 768;

/** Строки списка из ответа становятся отдельными задачами, обычный текст — одной. */
export function replyTasks(text: string) {
  const plain = (s: string) => s.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const rows = text.split('\n').map((r) => /^\s*(?:[-*•–]|\d+[.)])\s+(.+)$/.exec(r)?.[1]).filter((r): r is string => Boolean(r)).map(plain).filter(Boolean);
  return rows.length > 1 ? rows.slice(0, 20) : [plain(text)].filter(Boolean);
}

function loadPos(): { x: number; y: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null') as { x?: unknown; y?: unknown } | null;
    return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: Number(v.x), y: Number(v.y) } : null;
  } catch { return null; }
}

export function AiChat({ map, scope, target, selectedId, onNode, onTasks, onClose }: { map: MindMapDoc; scope: AiScope; target: string; selectedId: string | null; onNode: (text: string, placement?: 'inside' | 'beside') => void; onTasks: (tasks: string[]) => void; onClose: () => void }) {
  const { status, check } = useAiStatus();
  const consent = useConsent(scope);
  const [turns, setTurns] = useState<Turn[]>(() => talks.get(scope.id) ?? []);
  const [draft, setDraft] = useState('');
  const [live, setLive] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [aboutSelected, setAboutSelected] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(loadPos);
  // 8.09 П4: прогрев модели при открытии чата; индикатор «загружаю модель…» не блокирует ввод.
  const [warming, setWarming] = useState(true); // прогрев стартует при монтировании панели
  const stop = useRef<AbortController | null>(null), end = useRef<HTMLDivElement>(null), frame = useRef<HTMLElement | null>(null);
  const selectedValid = Boolean(selectedId && map.nodes[selectedId]);
  const about = aboutSelected && selectedValid;

  useEffect(() => { talks.set(scope.id, turns); }, [scope.id, turns]);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns, live]);
  useEffect(() => {
    let alive = true;
    rawApi<{ ready: boolean; warmed: boolean }>('ai/warm', { method: 'POST' }).catch(() => null).finally(() => { if (alive) setWarming(false); });
    return () => { alive = false; };
  }, []);
  // Приветствие по имени: имя из профиля; если профиля нет — просто «Привет!».
  useEffect(() => {
    let alive = true;
    api<{ profile?: { name?: string } | null }>('directory').then((dir) => { if (alive && dir?.profile?.name) setName(dir.profile.name); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const decide = (id: number, state: OfferState) => setTurns((ts) => ts.map((t) => (t.id === id && t.offer ? { ...t, offer: { ...t.offer, state } } : t)));
  const pending = turns.filter((t) => t.offer?.state === 'open');
  const pendingItems = pending.flatMap((t) => t.offer?.items ?? []);

  const send = async (text: string, opts: { summary?: boolean; prompt?: string } = {}) => {
    if (!text.trim() || live !== null) return;
    // Разрешение отозвали: ответы, построенные по тексту карты, модели больше не показываем.
    const past = turns.filter((t) => consent || !t.secret).slice(-30);
    const ask: Turn = { id: next++, role: 'user', content: text.trim(), secret: false, prompt: opts.prompt };
    const ctl = new AbortController(); stop.current = ctl; setTurns((t) => [...t, ask]); setDraft(''); setError(''); setLive('');
    let got = '';
    const keep = () => {
      if (!got.trim()) return;
      const items = !opts.summary ? replyTasks(got.trim()) : [];
      setTurns((t) => [...t, { id: next++, role: 'assistant', content: got.trim(), secret: consent, offer: items.length > 1 ? { items, state: 'open' } : undefined }]);
    };
    try {
      const today = new Date().toLocaleDateString('ru-RU');
      // «О выбранном» сужает контекст до узла (с детьми, задачами, родителем и связями), иначе — вся карта.
      const context = about && selectedId ? `Сегодня ${today}. Вопрос о выбранном узле.\n${nodeContext(map, selectedId, consent)}` : mapContext(map, consent, today);
      await askAi({ kind: 'chat', purpose: opts.summary ? 'summary' : 'chat', scope, content: consent, signal: ctl.signal, onText: (all) => { got = all; setLive(all); },
        messages: [{ role: 'system', content: `${CHAT_PROMPT}\n\n${context}` }, ...past.map((t) => ({ role: t.role, content: t.prompt ?? t.content })), { role: 'user', content: opts.prompt ?? (opts.summary ? SUMMARY_PROMPT : ask.content) }] });
      if (!got.trim()) throw new Error('ИИ вернул пустой ответ. Повторите вопрос.');
      keep();
    } catch (e) { keep(); if (!isStopped(e)) { setError(e instanceof Error ? e.message : 'ИИ не ответил.'); void check(); } }
    finally { setLive(null); }
  };

  // Агентный цикл: «Добавить» — пункты предложения становятся задачами; «Ещё подумай» — новый запрос с просьбой альтернатив; «Нет» — ничего не меняем.
  const addOffer = (t: Turn) => { if (!t.offer) return; onTasks(t.offer.items); decide(t.id, 'done'); };
  const moreOffer = (t: Turn) => {
    if (!t.offer) return;
    const before = t.offer.items;
    decide(t.id, 'replaced');
    void send('Ещё подумай', { prompt: `${ALT_PROMPT}\nНе повторяй прежние варианты: ${before.join('; ')}.` });
  };
  const dismissOffer = (t: Turn) => decide(t.id, 'dismissed');
  // «Делай!» — применить все открытые предложения разом.
  const doAll = () => {
    if (!pendingItems.length) return;
    onTasks(pendingItems);
    setTurns((ts) => ts.map((t) => (t.offer?.state === 'open' ? { ...t, offer: { ...t.offer, state: 'done' } } : t)));
  };

  // Перетаскивание за шапку (только на широком экране; на телефоне панель остаётся на месте).
  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as Element).closest('button, input, textarea, a') || window.innerWidth < DOCK_MIN_WIDTH) return;
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    const dx = e.clientX - box.left, dy = e.clientY - box.top;
    const move = (ev: PointerEvent) => {
      const w = frame.current?.offsetWidth ?? 380;
      const x = Math.min(Math.max(0, ev.clientX - dx), Math.max(0, window.innerWidth - w));
      const y = Math.min(Math.max(0, ev.clientY - dy), Math.max(0, window.innerHeight - 120));
      setPos({ x: Math.round(x), y: Math.round(y) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const box2 = frame.current?.getBoundingClientRect();
      if (box2) { try { localStorage.setItem(POS_KEY, JSON.stringify({ x: Math.round(box2.left), y: Math.round(box2.top) })); } catch { /* хранилище полно: позиция не сохранится */ } }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const mini = 'flex items-center gap-1 rounded-md border border-white/15 px-1.5 py-1 text-[10.5px] text-slate-300 hover:bg-white/10';
  const cycle = 'rounded-md border border-indigo-400/40 px-2 py-1 text-[11px] font-semibold text-slate-100 hover:bg-indigo-400/15 disabled:opacity-40';
  // 8.08: на телефоне с открытой клавиатурой видимая высота меньше экрана — панель и поле ввода держим в ней.
  const [viewH, setViewH] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => setViewH(Math.round(vv.height));
    fit(); vv.addEventListener('resize', fit);
    return () => vv.removeEventListener('resize', fit);
  }, []);
  const floating = Boolean(pos) && typeof window !== 'undefined' && window.innerWidth >= DOCK_MIN_WIDTH;
  const floatStyle = floating && pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto', height: Math.max(240, window.innerHeight - pos.y - 8) } : undefined;

  return <aside ref={frame} aria-label="ИИ-ассистент" data-testid="ai-chat" data-view-h={viewH ?? undefined} data-pos={floating && pos ? `${pos.x},${pos.y}` : undefined} style={floatStyle ?? (viewH ? { height: viewH } : undefined)} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
    className={`fixed z-[45] flex w-full max-w-[380px] flex-col border border-indigo-400/40 bg-[#0d162a] text-slate-100 shadow-2xl ${floating ? 'rounded-2xl' : 'bottom-0 right-0 top-0 border-l'}`}>
    <header onPointerDown={startDrag} className={`flex items-center gap-2 border-b border-white/10 px-4 py-3 ${floating ? 'cursor-move select-none' : ''}`} data-testid="ai-chat-handle">
      <Brain size={17} className="text-cyan-300" />
      <div className="min-w-0 flex-1"><h2 className="text-[14px] font-bold">ИИ-ассистент</h2><p className="truncate text-[10.5px] text-slate-400">{about ? `О выбранном: ${target}` : `Узел: ${target}`}</p>{warming && <p data-testid="ai-warming" className="text-[10.5px] text-cyan-200 animate-pulse">загружаю модель…</p>}</div>
      {selectedValid && <button type="button" data-testid="ai-about-selected" aria-pressed={about} title="Отвечать только о выбранном узле" onClick={() => setAboutSelected((v) => !v)} className={`${mini} ${about ? 'border-cyan-300/60 text-cyan-100' : ''}`}>О выбранном</button>}
      <button type="button" data-testid="ai-new" onClick={() => { stop.current?.abort(); setTurns([]); setError(''); }} className={mini}><Plus size={11} />Новый диалог</button>
      <button type="button" aria-label="Закрыть ассистента" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-white/10"><X size={15} /></button>
    </header>
    <div className="space-y-2 px-4 pt-3"><ConsentSwitch scope={scope} /><AiState status={status} onCheck={() => { void check(); }} /></div>
    <div className="thin-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
      {!turns.length && live === null && <div className="space-y-2 pt-2 text-[12.5px] leading-relaxed text-slate-400">
        <p data-testid="ai-greeting" className="text-slate-100">{name ? `Привет, ${name}! Чем помочь?` : 'Привет! Чем помочь?'}</p>
        <p>Спросите о проекте. {consent ? (about ? 'Ассистент видит выбранный узел: его задачи, детей, родителя и связи.' : 'Ассистент видит узлы, задачи и сроки этой карты.') : 'Ассистент видит структуру, статусы и сроки, но не тексты.'} Разговор хранится только в этой вкладке.</p>
        <button type="button" data-testid="ai-summary" disabled={!status?.ready} onClick={() => { void send('Резюме карты', { summary: true }); }} className="rounded-lg border border-indigo-400/40 px-3 py-1.5 text-[12px] font-semibold text-slate-100 hover:bg-indigo-400/15 disabled:opacity-40">Резюме карты</button>
      </div>}
      {turns.map((t) => <div key={t.id} data-testid={`ai-${t.role}`} className={t.role === 'user' ? 'ml-8 rounded-2xl bg-indigo-400/20 px-3 py-2 text-[12.5px]' : 'text-[12.5px] leading-relaxed'}>
        <p className="whitespace-pre-wrap break-words">{t.role === 'user' ? t.content : <ForeignText id={`ai:${t.id}`} text={t.content} />}</p>
        {t.role === 'assistant' && t.offer?.state === 'open' && <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="ai-offer">
          <button type="button" data-testid="ai-cycle-add" onClick={() => addOffer(t)} className={cycle}>Добавить</button>
          <button type="button" data-testid="ai-cycle-more" disabled={live !== null} onClick={() => moreOffer(t)} className={cycle}>Ещё подумай</button>
          <button type="button" data-testid="ai-cycle-no" onClick={() => dismissOffer(t)} className={cycle}>Нет</button>
        </div>}
        {t.role === 'assistant' && t.offer?.state === 'done' && <p className="mt-1 text-[11px] text-emerald-300" data-testid="ai-offer-done">Добавлено задач: {t.offer.items.length}</p>}
        {t.role === 'assistant' && t.offer?.state === 'dismissed' && <p className="mt-1 text-[11px] text-slate-500">Пропущено</p>}
        {t.role === 'assistant' && <div className="mt-1.5 flex flex-wrap gap-1.5"><button type="button" title={`В узел «${target}»`} onClick={() => onNode(t.content)} className={mini}><CornerDownLeft size={11} />Вставить как узел</button><button type="button" title={`Рядом с веткой «${target}»`} data-testid="ai-chat-beside" onClick={() => onNode(t.content, 'beside')} className={mini}>Рядом с веткой</button><button type="button" title={`В узел «${target}»`} onClick={() => onTasks(replyTasks(t.content))} className={mini}><ListPlus size={11} />Добавить задачу</button></div>}
      </div>)}
      {live !== null && <p data-testid="ai-live" className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed">{live || <span className="animate-pulse text-slate-400">ИИ думает…</span>}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-500/15 px-3 py-2 text-[12px] text-rose-100">{error}</p>}
      <div ref={end} />
    </div>
    {pendingItems.length > 1 && <div className="border-t border-white/10 px-3 pt-2"><button type="button" data-testid="ai-do-all" onClick={doAll} className="w-full rounded-lg bg-indigo-400 py-2 text-[12.5px] font-bold text-slate-950 hover:bg-indigo-300">Делай! Добавить все предложения ({pendingItems.length})</button></div>}
    <form onSubmit={(e) => { e.preventDefault(); void send(draft); }} className="border-t border-white/10 p-3">
      <p className="mb-1.5 truncate text-[10.5px] text-slate-500">Вставка пойдёт в узел «{target}»</p>
      <div className="flex items-end gap-2"><textarea rows={2} aria-label="Вопрос ассистенту" onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })} value={draft} maxLength={8000} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }} placeholder="Спросите о проекте…" className="thin-scroll min-h-[44px] flex-1 resize-none rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-[12.5px] outline-none focus:border-cyan-300/60" />
        {live !== null ? <button type="button" aria-label="Остановить ответ" onClick={() => stop.current?.abort()} className="rounded-xl border border-white/20 p-2.5"><Square size={14} /></button> : <button aria-label="Спросить" disabled={!draft.trim() || !status?.ready} type="submit" className="rounded-xl bg-cyan-300 px-3 py-2.5 text-[12.5px] font-bold text-slate-950 disabled:opacity-40">→</button>}
      </div>
    </form>
  </aside>;
}
