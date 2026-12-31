import { useEffect, useRef, useState } from 'react';
import { Brain, Plus, Square, X } from 'lucide-react';
import { AI_ACTION_LIMIT, isDeleteCommand, parseActions, type AiAction } from '@/collab/ai-actions';
import { CREATOR_ANSWER, CREATOR_LINKS, isCreatorQuestion } from '@/collab/ai-text';

/** Логотипы контактов — inline SVG, без внешних картинок. */
function CreatorIcon({ id }: { id: 'mail' | 'youtube' | 'rutube' | 'vk' }) {
  if (id === 'mail') return <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>;
  if (id === 'youtube') return <svg aria-hidden width="14" height="14" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="4" fill="#ff0033" /><path d="M10 9l5 3-5 3z" fill="#fff" /></svg>;
  if (id === 'rutube') return <svg aria-hidden width="14" height="14" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" fill="#00b2ff" /><text x="12" y="16" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff" fontFamily="Arial">R</text></svg>;
  return <svg aria-hidden width="14" height="14" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" fill="#0077ff" /><text x="12" y="16" textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff" fontFamily="Arial">VK</text></svg>;
}
import { ACTIONS_ONLY_PROMPT, CHAT_PROMPT, CREATE_INTENT, type Graph, mapContext, nodeContext, PROJECT_PROMPT, parseProject, replyTasks, SUMMARY_PROMPT } from '@/collab/ai-text';
import { askAi, isStopped, useAiStatus, useConsent, type AiScope } from '@/collab/client/ai';
import { api } from '@/collab/client/api';
import { rawApi } from '@/collab/client/raw-api';
import type { MindMapDoc } from '../types/mindmap';
import { AiState, ConsentSwitch, ForeignText } from './AiParts';

/** 8.09 П4: предложение списком ждёт решения. open — ждёт; done — добавлено; replaced — заменено «Ещё подумай»; dismissed — «Нет». */
type OfferState = 'open' | 'done' | 'replaced' | 'dismissed';
interface Turn { id: number; role: 'user' | 'assistant'; content: string; /** 8.2.6 §3: ответ о создателе — с кнопками контактов. */ contacts?: boolean; /** Ответ построен по тексту карты. */ secret: boolean; /** Что ушло модели, если отличается от показанного текста. */ prompt?: string; offer?: { items: string[]; state: OfferState }; /** 8.2.4: что сделано по тегам действий в этом ответе. */ done?: string[] }
/** Диалоги живут в памяти вкладки: закрыли панель — разговор остался, перезагрузили страницу — исчез. */
const talks = new Map<string, Turn[]>();
let next = 1;
const POS_KEY = 'tentacles_ai_chat_pos';
const DOCK_MIN_WIDTH = 768;


/** 8.2.4: по умолчанию панель плавающая, у правого верхнего края — не прижата к низу экрана. */
function loadPos(): { x: number; y: number } {
  const fallback = { x: typeof window === 'undefined' ? 16 : Math.max(16, window.innerWidth - 420), y: 96 };
  try {
    const v = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null') as { x?: unknown; y?: unknown } | null;
    return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: Number(v.x), y: Number(v.y) } : fallback;
  } catch { return fallback; }
}

export function AiChat({ map, scope, target, selectedId, onTasks, onActions, onProject, onClose }: { map: MindMapDoc; scope: AiScope; target: string; selectedId: string | null; onNode?: (text: string, placement?: 'inside' | 'beside') => void; onTasks: (tasks: string[]) => void; /** 8.2.4: теги действий; возвращает строки отчёта. */ onActions: (actions: AiAction[], ctx: { allowDelete: boolean }) => string[]; /** 8.2.4: проект «с нуля». */ onProject: (name: string, graph: Graph) => void; onClose: () => void }) {
  const { status, check } = useAiStatus();
  const consent = useConsent(scope);
  const [turns, setTurns] = useState<Turn[]>(() => talks.get(scope.id) ?? []);
  const [draft, setDraft] = useState('');
  const [live, setLive] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [aboutSelected, setAboutSelected] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(loadPos);
  // 8.09 П4: прогрев модели при открытии чата; индикатор «загружаю модель…» не блокирует ввод.
  const [warming, setWarming] = useState(true); // прогрев стартует при монтировании панели
  const stop = useRef<AbortController | null>(null), end = useRef<HTMLDivElement>(null), frame = useRef<HTMLElement | null>(null);
  // Ответ приходит потоком: обработчики берём актуальные, а не из момента отправки.
  const handlers = useRef({ onActions, onProject });
  handlers.current = { onActions, onProject };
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

  const pending = turns.filter((t) => t.offer?.state === 'open');
  // 8.2.4: «из всего» — пункты всех ответов без повторов (одинаковые формулировки в разных ответах — одна задача).
  const pendingItems = [...new Set(pending.flatMap((t) => t.offer?.items ?? []))];

  const send = async (text: string, opts: { summary?: boolean; prompt?: string } = {}) => {
    if (!text.trim() || live !== null) return;
    // 8.2.6 §3: вопрос о создателе — детерминированный ответ без обращения к модели.
    if (!opts.summary && !opts.prompt && isCreatorQuestion(text)) {
      setTurns((t) => [...t, { id: next++, role: 'user', content: text.trim(), secret: false }, { id: next++, role: 'assistant', content: CREATOR_ANSWER, secret: false, contacts: true }]);
      setDraft(''); setError('');
      return;
    }
    // Разрешение отозвали: ответы, построенные по тексту карты, модели больше не показываем.
    const past = turns.filter((t) => consent || !t.secret).slice(-30);
    const ask: Turn = { id: next++, role: 'user', content: text.trim(), secret: false, prompt: opts.prompt };
    const ctl = new AbortController(); stop.current = ctl; setTurns((t) => [...t, ask]); setDraft(''); setError(''); setLive('');
    // 8.2.6 приёмка §1: запрос на создание без блока действий — один повтор только за блоком; без результата — честное сообщение.
    const creating = !opts.summary && !opts.prompt && CREATE_INTENT.test(ask.content);
    let got = '';
    // 8.2.4: строка без вопроса — отчёт в ленту (только для ответов, не для сводки).
    const note = (line: string) => setTurns((t) => [...t, { id: next++, role: 'assistant', content: line, secret: false }]);
    const keep = (answer: string, failedCreate: boolean, lostBlocks = 0) => {
      const parsed = opts.summary ? { text: answer, actions: [] as AiAction[], dropped: 0, broken: 0 } : parseActions(answer);
      // Теги действий применяем сразу; создание проекта — отдельным запросом, после ответа.
      // 8.2.6 §2: удаление — только если пользователь в этом сообщении прямо его попросил.
      const done = parsed.actions.length ? handlers.current.onActions(parsed.actions.filter((a) => a.type !== 'create_project'), { allowDelete: isDeleteCommand(ask.content) }) : [];
      if (parsed.dropped) done.push(`Не применено: ${parsed.dropped} (неизвестное действие или сверх лимита ${AI_ACTION_LIMIT} действий)`);
      const broken = parsed.broken + lostBlocks;
      if (broken) done.push(`Не распознано блоков действий: ${broken} — отброшены, карта не изменена этими блоками`);
      const projects = parsed.actions.filter((a): a is Extract<AiAction, { type: 'create_project' }> => a.type === 'create_project');
      // Кнопка из прозы — только для явного списка и без применённых действий.
      const items = !opts.summary && !failedCreate && !parsed.actions.length ? replyTasks(parsed.text) : [];
      const shown = failedCreate ? 'Не получилось создать задачи: ИИ не вернул действия. Попробуйте ещё раз.' : parsed.text;
      if (shown || done.length) setTurns((t) => [...t, { id: next++, role: 'assistant', content: shown, secret: consent, offer: items.length ? { items, state: 'open' } : undefined, done: done.length ? done : undefined }]);
      for (const p of projects) void makeProject(p, ctl.signal, note);
    };
    try {
      const today = new Date().toLocaleDateString('ru-RU');
      // 8.2.4: ассистент всегда видит всю карту; «О выбранном» добавляет подробности выбранного узла сверху.
      const context = (about && selectedId ? `Вопрос о выбранном узле:\n${nodeContext(map, selectedId, consent)}\n\n` : '') + mapContext(map, consent, today, undefined, selectedId);
      const system = { role: 'system' as const, content: `${CHAT_PROMPT}\n\n${context}` };
      const history = past.map((t) => ({ role: t.role, content: t.prompt ?? t.content }));
      const userTurn = { role: 'user' as const, content: opts.prompt ?? (opts.summary ? SUMMARY_PROMPT : ask.content) };
      const call = async (extra: Array<{ role: 'assistant' | 'user'; content: string }> = []) => {
        got = '';
        await askAi({ kind: 'chat', purpose: opts.summary ? 'summary' : 'chat', scope, content: consent, signal: ctl.signal, onText: (all) => { got = all; setLive(all); },
          messages: [system, ...history, userTurn, ...extra] });
        return got.trim();
      };
      let answer = await call();
      if (!answer) throw new Error('ИИ вернул пустой ответ. Повторите вопрос.');
      let failedCreate = false;
      // Битый блок первого ответа не теряем: он попадает в отчёт, даже если повтор прошёл.
      const firstBroken = opts.summary ? 0 : parseActions(answer).broken;
      // Уточняющий вопрос (есть «?») — не повторяем и не подменяем его сообщением об ошибке.
      if (creating && !parseActions(answer).actions.length && !answer.includes('?')) {
        // Один повтор: только блок действий, без прозы.
        const retry = await call([{ role: 'assistant', content: answer }, { role: 'user', content: ACTIONS_ONLY_PROMPT }]);
        if (retry && parseActions(retry).actions.length) answer = retry;
        else failedCreate = true;
      }
      keep(answer, failedCreate, firstBroken);
    } catch (e) { if (!isStopped(e)) { setError(e instanceof Error ? e.message : 'ИИ не ответил.'); void check(); } }
    finally { setLive(null); }
  };

  /** 8.2.4: проект «с нуля»: название и описание из запроса; структура с задачами и подзадачами. */
  const makeProject = async (p: { name: string; description: string }, signal: AbortSignal, note: (line: string) => void) => {
    note(`Создаю проект «${p.name}»…`);
    try {
      const args = { kind: 'generate' as const, scope, content: false, signal, purpose: 'project' as const, system: PROJECT_PROMPT, prompt: `Название проекта: ${p.name}\nКраткое описание: ${p.description || 'не задано'}`, json: true };
      const graph = parseProject(await askAi(args)) ?? parseProject(await askAi(args));
      if (!graph) throw new Error('ИИ ответил не по форме. Повторите запрос.');
      handlers.current.onProject(p.name, graph);
      note(`Проект «${p.name}» создан. Отменить — Ctrl+Z.`);
    } catch (e) { if (!isStopped(e)) note(`Проект не создан: ${e instanceof Error ? e.message : 'ИИ не ответил.'}`); }
  };

  // 8.2.4: одна кнопка — «Создать задачи из всего»: все пункты всех ответов ассистента, которые ещё не созданы.
  const createAll = () => {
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
  const floatStyle = floating ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto', height: Math.min(680, Math.max(240, window.innerHeight - pos.y - 16)) } : undefined;

  return <aside ref={frame} aria-label="ИИ-ассистент" data-testid="ai-chat" data-view-h={viewH ?? undefined} data-pos={floating ? `${pos.x},${pos.y}` : undefined} style={floatStyle ?? (viewH ? { height: viewH } : undefined)} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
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
        {t.contacts && <div className="mt-2 flex flex-wrap gap-1.5" data-testid="ai-creator-links">{CREATOR_LINKS.map((c) => (
          <a key={c.id} href={c.href} target="_blank" rel="noopener noreferrer" data-testid={`ai-creator-${c.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-2 py-1 text-[11.5px] text-slate-100 hover:border-indigo-300/60"><CreatorIcon id={c.id} />{c.label}</a>
        ))}</div>}
        {t.role === 'assistant' && t.offer?.state === 'done' && <p className="mt-1 text-[11px] text-emerald-300" data-testid="ai-offer-done">Добавлено задач: {t.offer.items.length}</p>}
        {t.done?.map((line) => <p key={line} className="mt-1 text-[11px] text-emerald-300" data-testid="ai-action-done">✓ {line}</p>)}
      </div>)}
      {live !== null && <p data-testid="ai-live" className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed">{live || <span className="animate-pulse text-slate-400">ИИ думает…</span>}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-500/15 px-3 py-2 text-[12px] text-rose-100">{error}</p>}
      <div ref={end} />
    </div>
    {pendingItems.length > 0 && <div className="border-t border-white/10 px-3 pt-2"><button type="button" data-testid="ai-do-all" onClick={createAll} className="w-full rounded-lg bg-indigo-400 py-2 text-[12.5px] font-bold text-slate-950 hover:bg-indigo-300">Создать задачи из всего ({pendingItems.length})</button></div>}
    <form onSubmit={(e) => { e.preventDefault(); void send(draft); }} className="border-t border-white/10 p-3">
      <p className="mb-1.5 truncate text-[10.5px] text-slate-500">Вставка пойдёт в узел «{target}»</p>
      <div className="flex items-end gap-2"><textarea rows={2} aria-label="Вопрос ассистенту" onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })} value={draft} maxLength={8000} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }} placeholder="Спросите о проекте…" className="thin-scroll min-h-[44px] flex-1 resize-none rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-[12.5px] outline-none focus:border-cyan-300/60" />
        {live !== null ? <button type="button" aria-label="Остановить ответ" onClick={() => stop.current?.abort()} className="rounded-xl border border-white/20 p-2.5"><Square size={14} /></button> : <button aria-label="Спросить" disabled={!draft.trim() || !status?.ready} type="submit" className="rounded-xl bg-cyan-300 px-3 py-2.5 text-[12.5px] font-bold text-slate-950 disabled:opacity-40">→</button>}
      </div>
    </form>
  </aside>;
}
