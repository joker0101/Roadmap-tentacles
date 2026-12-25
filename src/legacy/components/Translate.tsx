import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Globe, LoaderCircle, X } from 'lucide-react';
import { LANGS, nothingToTranslate, type Lang } from '@/collab/ai-text';
import { aiScope, CHAT_SCOPE, forgetShownUndo, isStopped, showTranslation, shownText, translate, undoShown, useAiStatus, useConsent, type AiScope } from '@/collab/client/ai';
import { api } from '@/collab/client/api';
import { readComments } from '@/collab/client/comments';
import { newId } from '@/collab/protocol';
import type { MindMapDoc, MindNode } from '../types/mindmap';
import { AiState, ConsentSwitch, LangButtons } from './AiParts';

type Field = HTMLTextAreaElement | HTMLInputElement;
type Picked = { text: string; x: number; y: number; scope: AiScope } & ({ field: Field; from: number; to: number } | { key: string; original: string });

function isField(el: Element | null): el is Field {
  return (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'text')) && !el.readOnly && !el.disabled && !el.autocomplete && !el.closest('[data-no-translate], fieldset:disabled');
}
const scopeOf = (el: Element) => (el.closest('[data-ai-scope="chat"]') ? CHAT_SCOPE : aiScope());
function pick(pointer: { x: number; y: number }): Picked | null {
  const el = document.activeElement;
  if (isField(el)) {
    const from = el.selectionStart ?? 0, to = el.selectionEnd ?? 0, text = el.value.slice(from, to), r = el.getBoundingClientRect();
    if (from === to || nothingToTranslate(text)) return null;
    const inside = pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top - 4 && pointer.y <= r.bottom + 4;
    return { field: el, from, to, text, x: inside ? pointer.x : r.left + 20, y: Math.max(r.top, 0), scope: scopeOf(el) };
  }
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const node = sel.anchorNode, host = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-tr-key]'), text = sel.toString().trim();
  if (!host || !sel.focusNode || !host.contains(sel.focusNode) || nothingToTranslate(text)) return null;
  const r = sel.getRangeAt(0).getBoundingClientRect();
  return { key: host.dataset.trKey!, original: host.dataset.trOriginal ?? '', text, x: r.left + r.width / 2, y: r.top, scope: scopeOf(host) };
}

/** Замена через команду браузера: у поля остаётся своя история, и Ctrl+Z возвращает прежний текст. */
function replaceInField(p: Extract<Picked, { field: Field }>, next: string) {
  const { field, from, to, text } = p;
  if (!field.isConnected || field.value.slice(from, to) !== text) return false;
  field.focus({ preventScroll: true }); field.setSelectionRange(from, to);
  if (!document.execCommand('insertText', false, next)) {
    const set = Object.getOwnPropertyDescriptor(field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!;
    set.call(field, field.value.slice(0, from) + next + field.value.slice(to)); field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return true;
}

/** Выделили текст — рядом появляется 🌐: язык, перевод, замена. На телефоне и планшете её заменяет плашка SelectionToolbar (8.08). */
export function SelectionTranslator() {
  const touchUi = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768);
  return touchUi ? null : <SelectionTranslatorDesktop />;
}
function SelectionTranslatorDesktop() {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [stage, setStage] = useState<'icon' | 'langs' | 'busy' | 'done'>('icon');
  const [message, setMessage] = useState('');
  const [result, setResult] = useState('');
  const { status, check } = useAiStatus(Boolean(picked));
  const consent = useConsent(picked?.scope ?? CHAT_SCOPE);
  const box = useRef<HTMLDivElement>(null), stop = useRef<AbortController | null>(null), stageRef = useRef(stage);
  useEffect(() => { stageRef.current = stage; }, [stage]);
  const close = useCallback(() => { stop.current?.abort(); stop.current = null; setPicked(null); setStage('icon'); setMessage(''); setResult(''); }, []);

  useEffect(() => {
    let timer = 0, held = false, by = 0;
    const pointer = { x: -1, y: -1 };
    const look = () => { if (held || stageRef.current !== 'icon') return; const p = Date.now() - by < 1500 ? pick(pointer) : null; setPicked((old) => p ?? (old && 'field' in old && old.field === document.activeElement && old.field.selectionStart !== old.field.selectionEnd ? old : null)); };
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(look, 160); };
    const down = (e: PointerEvent) => { if (box.current?.contains(e.target as Node)) return; held = true; forgetShownUndo(); if (stageRef.current !== 'busy') close(); };
    const up = (e: PointerEvent) => { held = false; if (box.current?.contains(e.target as Node)) return; pointer.x = e.clientX; pointer.y = e.clientY; by = Date.now(); later(); };
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.code === 'KeyZ' || e.key.toLowerCase() === 'z') && !isField(document.activeElement) && undoShown()) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if ((e.shiftKey && /^(Arrow|Home|End)/.test(e.key)) || ((e.ctrlKey || e.metaKey) && (e.code === 'KeyA' || e.key.toLowerCase() === 'a'))) { if (stageRef.current === 'icon') setPicked(null); by = Date.now(); later(); return; }
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || box.current?.contains(e.target as Node)) return;
      if (stageRef.current !== 'busy') close();
    };
    document.addEventListener('selectionchange', later);
    window.addEventListener('pointerdown', down, true); window.addEventListener('pointerup', up, true); window.addEventListener('keydown', key, true);
    return () => { window.clearTimeout(timer); document.removeEventListener('selectionchange', later); window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('keydown', key, true); };
  }, [close]);

  if (!picked || !status || (!status.enabled && status.message)) return null;
  const run = async (lang: Lang) => {
    const ctl = new AbortController(); stop.current = ctl; setStage('busy'); setMessage('');
    try {
      const done = await translate(picked.text, lang, { scope: picked.scope, signal: ctl.signal });
      let applied: boolean;
      if ('field' in picked) applied = replaceInField(picked, done.text);
      else { const now = shownText(picked.key, picked.original) ?? picked.original; showTranslation(picked.key, picked.original, now.includes(picked.text) ? now.replace(picked.text, () => done.text) : done.text); applied = true; }
      if (applied && !done.note) { close(); return; }
      setStage('done'); setMessage(applied ? done.note! : `Текст за это время изменился. Перевод можно скопировать.${done.note ? ` ${done.note}` : ''}`); setResult(applied ? '' : done.text);
    } catch (e) { if (isStopped(e)) return; setStage('langs'); setMessage(e instanceof Error ? e.message : 'Не удалось перевести.'); void check(); }
  };
  const wide = stage !== 'icon', left = Math.max(8, Math.min(picked.x - 14, window.innerWidth - (wide ? 316 : 40))), above = picked.y > (wide ? 230 : 44);
  return createPortal(<div ref={box} data-testid="translate-popup" className="fixed z-[95]" style={{ left, ...(above ? { bottom: window.innerHeight - picked.y + 6 } : { top: Math.min(picked.y + 44, window.innerHeight - 60) }) }}
    onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); }} onMouseDown={(e) => e.preventDefault()}>
    {!wide ? <button type="button" data-testid="translate-open" title="Перевести выделенное" aria-label="Перевести выделенное" onClick={() => setStage('langs')} className="grid h-7 w-7 place-items-center rounded-full border border-indigo-400/60 bg-[#101a30] text-cyan-200 shadow-lg hover:bg-indigo-400/30"><Globe size={14} /></button>
      : <div className="w-[300px] space-y-2 rounded-2xl border border-indigo-400/50 bg-[#101a30] p-2.5 text-slate-100 shadow-2xl">
        {stage === 'busy' ? <div className="flex items-center gap-2 text-[12px]"><LoaderCircle size={14} className="animate-spin text-cyan-300" />Переводим…<button type="button" onClick={close} className="ml-auto rounded-md border border-white/15 px-2 py-0.5 text-[11px]">Отмена</button></div>
          : stage === 'done' ? <><p role="status" className="text-[12px] text-amber-100">{message}</p>{result && <p className="thin-scroll max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg bg-black/25 p-2 text-[12px]">{result}</p>}<div className="flex justify-end gap-1.5">{result && <button type="button" onClick={() => { void navigator.clipboard.writeText(result).then(close, () => {}); }} className="flex items-center gap-1 rounded-md border border-white/15 px-2 py-1 text-[11px]"><Copy size={11} />Скопировать</button>}<button type="button" onClick={close} className="rounded-md border border-white/15 px-2 py-1 text-[11px]">Закрыть</button></div></>
            : <><div className="flex items-center justify-between"><LangButtons disabled={!consent || !status.ready} onPick={(l) => { void run(l); }} /><button type="button" aria-label="Закрыть перевод" onClick={close} className="p-1 text-slate-400"><X size={13} /></button></div>{!consent && <ConsentSwitch scope={picked.scope} />}<AiState status={status} onCheck={() => { void check(); }} />{message && <p role="alert" className="text-[11.5px] text-rose-300">{message}</p>}</>}
      </div>}
  </div>, document.body);
}

export interface MapTranslation { nodes: Array<{ id: string; before: MindNode; patch: Partial<MindNode> }> }
export type TranslateTarget = { kind: 'node' | 'tasks' | 'map'; nodeId: string };
const TITLES = { node: 'Перевести узел', tasks: 'Перевести узел с подзадачами', map: 'Перевести всю карту' };
/** Узел: название и описание. С подзадачами: ещё задачи и дочерние узлы. Карта: всё и комментарии. */
function collect(map: MindMapDoc, target: TranslateTarget) {
  if (target.kind === 'map') return Object.values(map.nodes);
  const out: MindNode[] = [], walk = (id: string) => { const n = map.nodes[id]; if (!n || out.includes(n)) return; out.push(n); if (target.kind === 'tasks') n.children.forEach(walk); };
  walk(target.nodeId);
  return out;
}

export function TranslateDialog({ map, target, scope, onApply, onClose }: { map: MindMapDoc; target: TranslateTarget; scope: AiScope; onApply: (result: MapTranslation) => { applied: number; skipped: number }; onClose: () => void }) {
  const { status, check } = useAiStatus();
  const consent = useConsent(scope);
  const [lang, setLang] = useState<Lang>('en');
  const [state, setState] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState('');
  const [finished, setFinished] = useState(false);
  const stop = useRef<AbortController | null>(null), ready = useRef(new Map<string, { text: string; note?: string }>()), closeRef = useRef(onClose), applyRef = useRef(onApply);
  useEffect(() => { closeRef.current = onClose; applyRef.current = onApply; }, [onClose, onApply]);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); closeRef.current(); } }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, []);
  const nodes = collect(map, target), withTasks = target.kind !== 'node';
  const run = async () => {
    const ctl = new AbortController(); stop.current = ctl; setMessage(''); setFinished(false); setState({ done: 0, total: 0 });
    const batch = newId(), start = nodes;
    try {
      const comments: Array<{ id: string; text: string }> = [];
      if (target.kind === 'map' && scope.projectId) {
        const { counts } = await api<{ counts: Record<string, number> }>(`projects/${scope.projectId}/comments`);
        for (const id of Object.keys(counts)) comments.push(...(await readComments(scope.projectId, id)).filter((c) => !c.unreadable && c.text).map((c) => ({ id: `comment:${c.id}`, text: c.text })));
      }
      const texts = [...new Set([...start.flatMap((n) => [n.text, n.note ?? '', ...(withTasks ? (n.tasks ?? []).map((t) => t.text) : [])]), ...comments.map((c) => c.text)])].filter((t) => t && !nothingToTranslate(t));
      if (!texts.length) { setState(null); setMessage('Переводить нечего: текста нет.'); return; }
      setState({ done: 0, total: texts.length });
      for (const [i, text] of texts.entries()) {
        const key = `${lang}\n${text}`;
        if (!ready.current.has(key)) ready.current.set(key, await translate(text, lang, { scope, batch, signal: ctl.signal }));
        setState({ done: i + 1, total: texts.length });
      }
      const get = (text: string) => ready.current.get(`${lang}\n${text}`)?.text ?? text;
      const result = applyRef.current({ nodes: start.map((n) => ({ id: n.id, before: n, patch: { text: get(n.text), ...(n.note ? { note: get(n.note) } : {}), ...(withTasks && n.tasks ? { tasks: n.tasks.map((t) => ({ ...t, text: get(t.text).replace(/\s*\n\s*/g, ' ').slice(0, 500) })) } : {}) } })) });
      comments.forEach((c) => showTranslation(c.id, c.text, get(c.text), false));
      const doubtful = texts.filter((t) => ready.current.get(`${lang}\n${t}`)?.note).length;
      setMessage([`Переведено узлов: ${result.applied}.`, result.skipped ? `Пропущено: ${result.skipped}. Их сейчас правят другие или текст уже изменился.` : '', comments.length ? `Комментариев: ${comments.length}. Их перевод виден только вам, у авторов текст прежний.` : '', doubtful ? `Белорусский перевод не удался в ${doubtful} местах, там оставлен русский: проверьте перевод.` : '', 'Ctrl+Z вернёт прежний текст карты.'].filter(Boolean).join(' '));
      setFinished(true);
    } catch (e) { if (isStopped(e)) { setMessage('Перевод остановлен. Карта не изменилась.'); } else { setMessage(`${e instanceof Error ? e.message : 'Не удалось перевести.'} Карта не изменилась. При повторе готовые части переводить заново не нужно.`); void check(); } }
    finally { setState(null); }
  };
  return createPortal(<div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px]" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget && !state) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label={TITLES[target.kind]} data-testid="translate-dialog" className="w-full max-w-[430px] space-y-3 rounded-2xl border border-indigo-400/45 bg-[#101a30] p-5 text-slate-100 shadow-2xl">
      <div className="flex items-start gap-2"><Globe size={18} className="mt-0.5 shrink-0 text-cyan-300" /><div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold">{TITLES[target.kind]}</h2><p className="truncate text-[12px] text-slate-400">{target.kind === 'map' ? `${map.title}: узлов ${nodes.length}, задачи и комментарии` : map.nodes[target.nodeId]?.text}</p></div><button type="button" aria-label="Закрыть" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-white"><X size={16} /></button></div>
      <LangButtons value={lang} disabled={Boolean(state)} onPick={(l) => { setLang(l); setFinished(false); }} />
      <ConsentSwitch scope={scope} />
      <AiState status={status} onCheck={() => { void check(); }} />
      {state && <div data-testid="translate-progress"><div className="mb-1 flex justify-between text-[11.5px] text-slate-300"><span>Переводим…</span><span className="tabular-nums">{state.done} из {state.total || '…'}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={state.total} aria-valuenow={state.done}><div className="h-full bg-cyan-300 transition-[width]" style={{ width: `${state.total ? state.done / state.total * 100 : 0}%` }} /></div></div>}
      {message && <p role="status" data-testid="translate-message" className="rounded-lg bg-white/[0.05] px-3 py-2 text-[12px] leading-snug">{finished && <Check size={13} className="mr-1 inline text-emerald-300" />}{message}</p>}
      {state ? <button type="button" data-testid="translate-cancel" onClick={() => stop.current?.abort()} className="w-full rounded-xl border border-white/20 py-2.5 text-[13px] font-semibold hover:bg-white/5">Отмена</button>
        : <button type="button" data-testid="translate-run" disabled={!consent || !status?.ready} onClick={() => { void run(); }} className="w-full rounded-xl bg-indigo-400 py-2.5 text-[13px] font-bold text-slate-950 hover:bg-indigo-300 disabled:cursor-not-allowed disabled:opacity-40">Перевести на {LANGS.find((l) => l.id === lang)!.to}</button>}
    </div>
  </div>, document.body);
}
