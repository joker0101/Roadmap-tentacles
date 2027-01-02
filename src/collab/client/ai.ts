import { logEvent } from './app-log';
'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { cleanTranslation, iconPrompt, looksBelarusian, nothingToTranslate, parseIcon, svgIconPrompt, translatePrompt, type AiPurpose, type AiStatus, type Lang, hasCjk } from '../ai-text';
import { extractSvg, sanitizeSvgIcon } from '../svg-icon';
import { newId } from '../protocol';
import { rawApi, rawFetch, RequestFailure, sendJson } from './raw-api';
import { storeOwner } from './store';

/** Чьё содержимое читает ИИ: карта (id карты и id проекта на сервере) или переписка. */
/** fn — отдельное согласие на одну функцию (8.08): без него разрешение на карту не распространяется. */
export interface AiScope { id: string; projectId: string | null; chat?: boolean; fn?: string }
export const CHAT_SCOPE: AiScope = { id: 'chat', projectId: null, chat: true };
let current: AiScope = { id: 'none', projectId: null };
export const setAiScope = (scope: AiScope) => { current = scope; };
export const aiScope = () => current;

/* ---------- согласие: своё у каждого человека и у каждой карты, по умолчанию выключено ---------- */

const CONSENT = 'tentacles-ai-consent';
const listeners = new Set<() => void>();
const consents = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(CONSENT) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
const consentKey = (scope: AiScope) => `${storeOwner() ?? 'local'}:${scope.id}${scope.fn ? `:${scope.fn}` : ''}`;
export const hasConsent = (scope: AiScope) => consents().includes(consentKey(scope));
export function setConsent(scope: AiScope, on: boolean) {
  const key = consentKey(scope), rest = consents().filter((k) => k !== key);
  try { localStorage.setItem(CONSENT, JSON.stringify(on ? [...rest, key].slice(-500) : rest)); } catch { /* места нет: согласие остаётся выключенным */ }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => { listeners.add(f); window.addEventListener('storage', f); return () => { listeners.delete(f); window.removeEventListener('storage', f); }; };
export const useConsent = (scope: AiScope) => useSyncExternalStore(subscribe, () => hasConsent(scope), () => false);

/* ---------- состояние Ollama ---------- */

export function useAiStatus(watch = true) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const check = useCallback(() => rawApi<AiStatus>('ai/status').then(setStatus, (e: Error) => setStatus({ enabled: true, online: false, ready: false, model: '', message: e instanceof RequestFailure && e.status === 401 ? 'ИИ доступен после входа в аккаунт.' : e.message, hint: '' })), []);
  useEffect(() => { if (watch) void check(); }, [watch, check]);
  return { status, check };
}

/* ---------- запрос ---------- */

export class AiError extends Error { constructor(message: string, public hint = '') { super(message); } }
export const isStopped = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

export interface Ask {
  kind?: 'generate' | 'chat'; purpose: AiPurpose; scope: AiScope;
  /** Есть расшифрованный текст карты или чата. Без согласия такой запрос не уйдёт. */
  content: boolean;
  batch?: string; system?: string; prompt?: string; json?: boolean;
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  onText?: (all: string) => void; signal?: AbortSignal;
}
/** Единственный выход к ИИ. Текст расшифрован на этом устройстве и идёт только на свой сервер, оттуда в локальный Ollama. */
async function askAiOnce({ kind = 'generate', scope, onText, signal, batch = newId(), ...rest }: Ask): Promise<string> {
  if (rest.content && !hasConsent(scope)) throw new AiError(scope.chat ? 'Сначала разрешите ИИ читать переписку.' : 'Сначала разрешите ИИ читать содержимое этой карты.');
  let res: Response;
  try { res = await rawFetch('ai/run', { ...sendJson('POST', { ...rest, kind, batch, stream: Boolean(onText), scope: scope.chat ? 'chat' : scope.projectId ?? 'local' }), signal }); }
  catch (e) { if (signal?.aborted) throw new DOMException('stop', 'AbortError'); logEvent('error', 'ai', 'ai-request', e); throw e; }
  if (!res.ok || !res.body) { const b = await res.json().catch(() => null) as { error?: string; hint?: string } | null; throw new AiError(b?.error ?? 'ИИ не ответил.', b?.hint ?? ''); }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let all = '', left = '', finished = false;
  const read = (row: string) => {
    if (!row.trim()) return;
    const part = JSON.parse(row) as { t?: string; error?: string; hint?: string; done?: boolean };
    if (part.error) throw new AiError(part.error, part.hint);
    if (part.done) finished = true;
    if (part.t) { all += part.t; onText?.(all); }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const rows = (left + value).split('\n'); left = rows.pop() ?? ''; rows.forEach(read);
    }
    read(left);
  } catch (e) { void reader.cancel().catch(() => {}); if (signal?.aborted) throw new DOMException('stop', 'AbortError'); throw e instanceof AiError ? e : new AiError('Ответ ИИ оборвался. Повторите запрос.'); }
  if (signal?.aborted) throw new DOMException('stop', 'AbortError');
  if (!finished) throw new AiError('Ответ ИИ оборвался. Повторите запрос.');
  return all;
}

/**
 * Единственный выход к ИИ. Для всего, кроме явного перевода, ответ с иероглифами (китайскими, японскими, корейскими)
 * не принимается: один повтор, затем понятная ошибка. Такой текст в карту не попадает.
 */
export async function askAi(args: Ask): Promise<string> {
  const first = await askAiOnce(args);
  if (args.purpose === 'translate' || !hasCjk(first)) return first;
  const second = await askAiOnce({ ...args, batch: undefined });
  if (!hasCjk(second)) return second;
  throw new AiError('ИИ ответил иероглифами, а не по-русски. Результат не сохранён.', 'Повторите запрос. Если ошибка повторяется, попробуйте другую модель.');
}

/* ---------- перевод и иконка ---------- */

export interface Translated { text: string; note?: string }
export const CHECK_NOTE = 'Белорусский перевод вышел ненадёжным, оставлен русский: проверьте перевод';
const PART = 6000;
/** Длинный текст делится по абзацам, чтобы поместиться в контекст модели. */
function parts(text: string) {
  const out: string[] = [];
  for (const row of text.split(/(?<=\n)/)) for (let i = 0; i < row.length; i += PART) { const piece = row.slice(i, i + PART); if (out.length && out[out.length - 1].length + piece.length <= PART) out[out.length - 1] += piece; else out.push(piece); }
  return out;
}
async function once(text: string, lang: Lang, how: { scope: AiScope; batch: string; signal?: AbortSignal }) {
  let out = '';
  for (const piece of parts(text)) {
    const [, before, core, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(piece)!;
    if (nothingToTranslate(core)) { out += piece; continue; }
    const answer = cleanTranslation(await askAi({ ...how, purpose: 'translate', content: true, system: translatePrompt(lang), prompt: core }), core);
    if (!answer) throw new AiError('ИИ вернул пустой перевод. Повторите запрос.');
    out += before + answer + after;
  }
  return out;
}
export async function translate(text: string, lang: Lang, how: { scope: AiScope; batch?: string; signal?: AbortSignal }): Promise<Translated> {
  const run = { ...how, batch: how.batch ?? newId() };
  if (nothingToTranslate(text)) return { text };
  const first = await once(text, lang, run);
  if (lang !== 'be' || looksBelarusian(first)) return { text: first };
  // Исходник уже русский: второй раз спрашивать нечего.
  return { text: /[ищъ]/i.test(text) && !/[іў]/i.test(text) ? text : await once(text, 'ru', run), note: CHECK_NOTE };
}
export async function suggestIcon(text: string, list: string[], scope: AiScope, signal?: AbortSignal) {
  // 8.10: если модель ответила словом, а не эмодзи — второй запрос с жёсткой формой ответа.
  const short = text.replace(/\s+/g, ' ').slice(0, 300);
  let id = parseIcon(await askAi({ scope, signal, purpose: 'icon', content: true, prompt: iconPrompt(short, list) }), list);
  if (!id) id = parseIcon(await askAi({ scope, signal, purpose: 'icon', content: true, prompt: iconPrompt(short, list, true) }), list);
  if (!id) throw new AiError('ИИ не выбрал иконку из списка. Попробуйте ещё раз или выберите сами.');
  return id;
}

/** 8.2.7 §3: ИИ рисует SVG-иконку для текста узла. Возвращает только очищенный результат; пустое или битое — ошибка. */
export async function suggestSvgIcon(text: string, scope: AiScope, signal?: AbortSignal): Promise<{ svg: string; dropped: string[] }> {
  const short = text.replace(/\s+/g, ' ').slice(0, 300);
  const raw = await askAi({ scope, signal, purpose: 'svgicon', content: true, prompt: svgIconPrompt(short) });
  if (!raw.trim()) throw new AiError('ИИ ничего не нарисовал. Попробуйте ещё раз.');
  const svg = extractSvg(raw);
  if (!svg) throw new AiError('ИИ вернул битый SVG, иконка не создана. Попробуйте ещё раз.');
  const clean = sanitizeSvgIcon(svg);
  if (!clean.ok) throw new AiError(`ИИ вернул непригодный SVG (${clean.reason}). Попробуйте ещё раз.`);
  return { svg: clean.svg, dropped: clean.dropped };
}

/* ---------- перевод чужого текста показывается только на этом устройстве ---------- */

const shown = new Map<string, { original: string; text: string }>();
const viewers = new Set<() => void>();
let last: { key: string; before?: { original: string; text: string }; at: number } | null = null;
export function showTranslation(key: string, original: string, text: string | null, undoable = true) {
  const before = shown.get(key);
  if (text === null || text === original) shown.delete(key); else shown.set(key, { original, text });
  last = undoable && text !== null ? { key, before, at: Date.now() } : null;
  viewers.forEach((f) => f());
}
/** Ctrl+Z сразу после перевода сообщения или комментария возвращает прежний текст. */
export function undoShown() {
  if (!last || Date.now() - last.at > 60_000) return false;
  if (last.before) shown.set(last.key, last.before); else shown.delete(last.key);
  last = null; viewers.forEach((f) => f());
  return true;
}
export const forgetShownUndo = () => { last = null; };
export const shownText = (key: string, original: string) => { const x = shown.get(key); return x && x.original === original ? x.text : null; };
const watchShown = (f: () => void) => { viewers.add(f); return () => { viewers.delete(f); }; };
export const useShown = (key: string, original: string) => useSyncExternalStore(watchShown, () => shownText(key, original), () => null);
