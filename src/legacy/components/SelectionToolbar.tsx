import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clipboard, ClipboardCheck, Globe, LoaderCircle, Replace, X } from 'lucide-react';
import { LANGS, type Lang } from '@/collab/ai-text';
import { aiScope, CHAT_SCOPE, isStopped, showTranslation, shownText, translate, useAiStatus, useConsent, type AiScope } from '@/collab/client/ai';
import { AiState, ConsentSwitch, LangButtons } from './AiParts';

type Field = HTMLTextAreaElement | HTMLInputElement;
export type SelectionTarget =
  | { kind: 'field'; field: Field; from: number; to: number; text: string; rect: DOMRect; scope: AiScope }
  | { kind: 'node'; nodeId: string; text: string; scope: AiScope }
  | { kind: 'task'; taskId: string; text: string; scope: AiScope }
  | { kind: 'comment'; commentId: string; original: string; text: string; scope: AiScope }
  | { kind: 'shown'; key: string; original: string; text: string; scope: AiScope };

type Handlers = {
  /** Заменить фрагмент в тексте узла / задачи / комментария. Возвращает false, если не получилось. */
  replace: (t: Exclude<SelectionTarget, { kind: 'shown' }>, next: string) => boolean;
  notice: (text: string) => void;
};
let handlers: Handlers | null = null;
export const setSelectionHandlers = (h: Handlers | null) => { handlers = h; };

export const TOUCH_UI = () => typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768);

/** Где выделен текст: узел, задача, комментарий, чат или другое переводимое место. */
export function selectionScope(host: Element | null): AiScope {
  return host?.closest('[data-ai-scope="chat"]') ? CHAT_SCOPE : aiScope();
}
export function describeSelection(): SelectionTarget | null {
  const el = document.activeElement;
  const scopeEl = el && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'text')) && !el.readOnly && !el.disabled ? el as Field : null;
  if (scopeEl) {
    const from = scopeEl.selectionStart ?? 0, to = scopeEl.selectionEnd ?? 0, text = scopeEl.value.slice(from, to);
    if (from !== to && text.trim()) return { kind: 'field', field: scopeEl, from, to, text, rect: scopeEl.getBoundingClientRect(), scope: selectionScope(scopeEl) };
  }
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const text = sel.toString().trim();
  if (!text) return null;
  const node = sel.anchorNode, host = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-tr-key]');
  if (!host) return null;
  const key = host.dataset.trKey!, original = host.dataset.trOriginal ?? '';
  const scope = selectionScope(host);
  if (key.startsWith('node:')) return { kind: 'node', nodeId: key.slice(5), text, scope };
  if (key.startsWith('task:')) return { kind: 'task', taskId: key.slice(5), text, scope };
  if (key.startsWith('comment:')) return { kind: 'comment', commentId: key.slice(8), original, text, scope };
  return { kind: 'shown', key, original, text, scope };
}
export const selectionText = () => describeSelection()?.text ?? '';

const place = (s: string, part: string, next: string) => (s.includes(part) ? s.replace(part, () => next) : null);

function replaceField(t: Extract<SelectionTarget, { kind: 'field' }>, next: string) {
  const { field, from, to, text } = t;
  if (!field.isConnected || field.value.slice(from, to) !== text) return false;
  field.focus({ preventScroll: true }); field.setSelectionRange(from, to);
  if (!document.execCommand('insertText', false, next)) {
    const set = Object.getOwnPropertyDescriptor(field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!;
    set.call(field, field.value.slice(0, from) + next + field.value.slice(to)); field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return true;
}

/** Скопировать / Перевести / Заменить для выделенного пальцем текста (8.08). */
export function SelectionToolbar() {
  const [target, setTarget] = useState<SelectionTarget | null>(null);
  const [stage, setStage] = useState<'bar' | 'replace' | 'langs' | 'busy' | 'done'>('bar');
  const [draft, setDraft] = useState('');
  const [result, setResult] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null), stop = useRef<AbortController | null>(null), stageRef = useRef(stage);
  stageRef.current = stage;
  const { status, check } = useAiStatus(Boolean(target && (stage === 'langs' || stage === 'busy' || stage === 'done')));
  const consent = useConsent(target?.scope ?? CHAT_SCOPE);
  const close = useCallback(() => { stop.current?.abort(); stop.current = null; setTarget(null); setStage('bar'); setMessage(''); setResult(''); setCopied(false); }, []);

  useEffect(() => {
    let timer = 0, held = false;
    const pointer = { x: -1, y: -1 };
    const look = () => {
      if (!TOUCH_UI() || held || stageRef.current !== 'bar') return;
      const t = describeSelection();
      setTarget((old) => t ?? (old && old.kind === 'field' && old.field === document.activeElement && old.field.selectionStart !== old.field.selectionEnd ? old : null));
    };
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(look, 220); };
    const down = (e: PointerEvent) => { if (box.current?.contains(e.target as Node)) return; held = true; if (stageRef.current !== 'busy') close(); };
    const up = (e: PointerEvent) => { held = false; if (box.current?.contains(e.target as Node)) return; pointer.x = e.clientX; pointer.y = e.clientY; later(); };
    void pointer;
    document.addEventListener('selectionchange', later);
    window.addEventListener('pointerdown', down, true); window.addEventListener('pointerup', up, true);
    return () => { window.clearTimeout(timer); document.removeEventListener('selectionchange', later); window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up, true); };
  }, [close]);

  useEffect(() => {
    if (!target) return;
    const sel = window.getSelection();
    const r = target.kind === 'field' ? target.rect : sel && sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0).getBoundingClientRect() : null;
    const x = r ? r.left + r.width / 2 : window.innerWidth / 2, y = r ? r.top : window.innerHeight / 2;
    setPos({ x, y });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.kind, target?.text]);

  if (!target) return null;
  const apply = (next: string) => {
    if (target.kind === 'shown') {
      const now = shownText(target.key, target.original) ?? target.original;
      showTranslation(target.key, target.original, place(now, target.text, next) ?? next);
      return true;
    }
    if (target.kind === 'field') return replaceField(target, next);
    return handlers?.replace(target, next) ?? false;
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(target.text); setCopied(true); window.setTimeout(close, 700); }
    catch { handlers?.notice('Не удалось скопировать. Выделите текст и используйте меню браузера.'); }
  };
  const run = async (lang: Lang) => {
    const ctl = new AbortController(); stop.current = ctl; setStage('busy'); setMessage('');
    try {
      const done = await translate(target.text, lang, { scope: target.scope, signal: ctl.signal });
      const ok = apply(done.text);
      if (ok && !done.note) { close(); return; }
      setStage('done'); setResult(ok ? '' : done.text);
      setMessage([ok ? 'Перевод применён.' : 'Текст за это время изменился — замена не удалась. Перевод можно скопировать.', done.note ?? ''].filter(Boolean).join(' '));
    } catch (e) { if (isStopped(e)) return; setStage('langs'); setMessage(e instanceof Error ? e.message : 'Не удалось перевести.'); void check(); }
  };
  const w = stage === 'bar' ? 320 : 316;
  const left = Math.max(8, Math.min(pos.x - w / 2, window.innerWidth - w - 8));
  const above = pos.y > (stage === 'bar' ? 110 : 260);
  const replaceable = target.kind !== 'shown';
  return createPortal(<div ref={box} data-testid="selection-toolbar" data-stage={stage} className="fixed z-[96]" style={{ left, width: w, ...(above ? { bottom: window.innerHeight - pos.y + 6 } : { top: Math.max(8, Math.min(pos.y + 28, window.innerHeight - 220)) }) }}
    onPointerDown={(e) => { e.stopPropagation(); if (stage === 'bar') e.preventDefault(); }} onMouseDown={(e) => e.preventDefault()}>
    {stage === 'bar' ? <div className="flex items-center gap-1 rounded-2xl border border-indigo-400/50 bg-[#101a30] p-1.5 text-slate-100 shadow-2xl">
      <button type="button" data-testid="selection-copy" onClick={() => { void copy(); }} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold hover:bg-white/10">{copied ? <ClipboardCheck size={15} className="text-emerald-300" /> : <Clipboard size={15} />}Копировать</button>
      <button type="button" data-testid="selection-translate" onClick={() => { setStage('langs'); void check(); }} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold hover:bg-white/10"><Globe size={15} className="text-cyan-300" />Перевести</button>
      {replaceable && <button type="button" data-testid="selection-replace" onClick={() => { setDraft(target.text); setStage('replace'); }} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold hover:bg-white/10"><Replace size={15} />Заменить</button>}
      <button type="button" aria-label="Скрыть" onClick={close} className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-white/10"><X size={14} /></button>
    </div>
      : <div data-testid="selection-popup" className="space-y-2 rounded-2xl border border-indigo-400/50 bg-[#101a30] p-3 text-slate-100 shadow-2xl">
        <div className="flex items-start gap-2"><p className="thin-scroll max-h-16 flex-1 overflow-y-auto rounded-lg bg-black/25 px-2 py-1 text-[12px] text-slate-200">«{target.text.slice(0, 300)}»</p><button type="button" aria-label="Закрыть" onClick={close} className="rounded p-1 text-slate-400"><X size={14} /></button></div>
        {stage === 'replace' ? <>
          <textarea autoFocus rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Новый текст" className="w-full resize-none rounded-lg border border-white/15 bg-black/25 p-2 text-[14px] outline-none" />
          <div className="flex justify-end gap-1.5"><button type="button" onClick={() => setStage('bar')} className="rounded-lg border border-white/15 px-3 py-1.5 text-[12px]">Назад</button><button type="button" data-testid="selection-replace-apply" disabled={!draft.trim()} onClick={() => { if (apply(draft.trim())) close(); else { setStage('done'); setMessage('Текст за это время изменился — замена не удалась.'); } }} className="rounded-lg bg-indigo-400 px-3 py-1.5 text-[12px] font-bold text-slate-950 disabled:opacity-40">Заменить</button></div>
        </> : stage === 'busy' ? <div className="flex items-center gap-2 text-[13px]"><LoaderCircle size={15} className="animate-spin text-cyan-300" />Переводим…<button type="button" onClick={close} className="ml-auto rounded-md border border-white/15 px-2 py-1 text-[12px]">Отмена</button></div>
          : stage === 'done' ? <><p role="status" className="text-[12.5px] text-amber-100">{message}</p>{result && <p className="thin-scroll max-h-28 overflow-y-auto whitespace-pre-wrap rounded-lg bg-black/25 p-2 text-[13px]">{result}</p>}<div className="flex justify-end gap-1.5">{result && <button type="button" onClick={() => { void navigator.clipboard.writeText(result).then(close, () => {}); }} className="rounded-md border border-white/15 px-3 py-1.5 text-[12px]">Скопировать</button>}<button type="button" onClick={close} className="rounded-md border border-white/15 px-3 py-1.5 text-[12px]">Закрыть</button></div></>
            : <><LangButtons disabled={!consent || !status?.ready} onPick={(l) => { void run(l); }} />{!consent && <ConsentSwitch scope={target.scope} />}<AiState status={status} onCheck={() => { void check(); }} />{message && <p role="alert" className="text-[12px] text-rose-300">{message}</p>}</>}
      </div>}
  </div>, document.body);
}
