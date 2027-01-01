'use client';

/**
 * 8.2.7 · Анкета «Помогите автору улучшить проект».
 *  — SurveyHost: показывает окно один раз на устройстве (флаг в localStorage); закрытие без отправки — тоже «один раз»;
 *    повторно — кнопкой «Помогите автору улучшить проект» в кабинете (вкладка «Поддержка»).
 *  — SurveysAdmin: список анкет для владельца, полный текст и «Анализ с ИИ» (только с явным согласием).
 */
import { useCallback, useEffect, useState } from 'react';
import { Send, Sparkles, X } from 'lucide-react';
import { api, sendJson } from './api';
import { rawFetch } from './raw-api';
import { OCTOPUS_SVG } from '../survey-postcard';
import { playSound } from '../../legacy/utils/sound';

const SEEN_KEY = 'tentacles-survey-v1';
const OPEN_EVENT = 'tentacles:survey-open';
const SHOW_DELAY_MS = 30_000;
const NAME_MAX = 60;
const TEXT_MAX = 2000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Открыть анкету из кабинета или поддержки. */
export function openSurvey() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const field = 'w-full rounded-xl border border-white/12 bg-black/25 px-3 py-2 text-[13px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-400';
const primary = 'inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-indigo-400 disabled:opacity-50';
const secondary = 'inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-[12px] font-semibold text-slate-200 hover:bg-white/8';

/** Однократный показ (после входа) и открытие по событию. */
export function SurveyHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);
  useEffect(() => {
    let timer: number | null = null;
    let seen = true;
    try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch { seen = true; }
    if (!seen) {
      timer = window.setTimeout(async () => {
        // Показываем только вошедшим: анкета — для тех, кто уже пользуется приложением.
        const dir = await api<{ profile: unknown | null }>('directory').catch(() => null);
        if (!dir?.profile) return;
        try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* приватный режим: покажем ещё раз при следующем входе */ }
        setOpen(true);
      }, SHOW_DELAY_MS);
    }
    return () => { if (timer !== null) window.clearTimeout(timer); };
  }, []);
  return open ? <SurveyModal onClose={() => setOpen(false)} /> : null;
}

export function SurveyModal({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'named' | 'anonymous'>('anonymous');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ thanked: boolean } | null>(null);

  const validate = (): string => {
    if (!text.trim()) return 'Напишите хотя бы пару слов.';
    if (text.length > TEXT_MAX) return `Текст не длиннее ${TEXT_MAX} знаков.`;
    if (mode === 'named') {
      if (!name.trim()) return 'Укажите имя.';
      if (name.trim().length > NAME_MAX) return `Имя не длиннее ${NAME_MAX} знаков.`;
      if (!EMAIL_RE.test(email.trim()) || email.trim().length > 254) return 'Укажите почту в формате name@example.com.';
    }
    return '';
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      const body = mode === 'named'
        ? { mode, name: name.trim(), email: email.trim(), text: text.trim() }
        : { mode, text: text.trim() };
      const res = await api<{ id: string; thanked: boolean }>('support/survey', sendJson('POST', body));
      setSent({ thanked: res.thanked });
      playSound('thanks');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не получилось отправить. Попробуйте ещё раз.');
    } finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="survey-title" data-testid="survey-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="relative w-full max-w-md rounded-2xl border border-white/12 bg-slate-900 p-5 text-slate-100 shadow-2xl">
        <button type="button" aria-label="Закрыть" onClick={onClose} className="absolute right-3 top-3 rounded-lg p-1 text-slate-400 hover:bg-white/10"><X size={16} /></button>
        {sent ? (
          <div className="space-y-3 text-center" data-testid="survey-thanks">
            <div className="mx-auto w-[150px]" dangerouslySetInnerHTML={{ __html: OCTOPUS_SVG }} />
            <h2 className="text-[16px] font-bold">Спасибо!</h2>
            <p className="text-[12.5px] text-slate-300">Ваш ответ получит владелец и учтёт его в развитии ТЕНТАКЛИ.</p>
            {sent.thanked && <p className="text-[12px] text-slate-400">Открытка отправлена на указанную почту.</p>}
            <button type="button" className={primary} onClick={onClose}>Закрыть</button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={submit} noValidate>
            <h2 id="survey-title" className="pr-6 text-[16px] font-bold">Помогите автору улучшить проект</h2>
            <p className="text-[12px] text-slate-400">Что нравится, чего не хватает, что раздражает? Можно анонимно.</p>
            <fieldset className="flex gap-2 text-[12.5px]">
              <legend className="sr-only">Как подписать ответ</legend>
              <label className="flex flex-1 cursor-pointer items-center gap-2 rounded-xl border border-white/12 px-3 py-2">
                <input type="radio" name="survey-mode" value="named" checked={mode === 'named'} onChange={() => setMode('named')} />Указать имя и почту
              </label>
              <label className="flex flex-1 cursor-pointer items-center gap-2 rounded-xl border border-white/12 px-3 py-2">
                <input type="radio" name="survey-mode" value="anonymous" checked={mode === 'anonymous'} onChange={() => setMode('anonymous')} />Анонимно
              </label>
            </fieldset>
            {mode === 'named' && <>
              <input className={field} maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя" aria-label="Имя" />
              <input className={field} maxLength={254} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Почта" aria-label="Почта" />
              <p className="text-[11px] text-slate-500">Почта нужна только для открытки-благодарности. Рассылок не будет.</p>
            </>}
            {mode === 'anonymous' && <p className="text-[11px] text-slate-500">Анонимно: имя, почта и аккаунт не сохраняются.</p>}
            <textarea rows={5} className={field} maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ваш ответ" aria-label="Ваш ответ" />
            <div className="text-right text-[11px] text-slate-500">{text.length}/{TEXT_MAX}</div>
            {error && <p role="alert" className="text-[12px] text-rose-300">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className={secondary} onClick={onClose}>Не сейчас</button>
              <button type="submit" className={primary} disabled={busy}><Send size={13} />Отправить</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface SurveyRow { id: string; mode: 'named' | 'anonymous'; name: string | null; email: string | null; createdAt: string; seen: boolean }
interface SurveyFull extends SurveyRow { text: string }

/** Раздел «Анкеты» для владельца. Остальным сервер отвечает 403, и раздел не показывается. */
export function SurveysAdmin() {
  const [rows, setRows] = useState<SurveyRow[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<SurveyFull | null>(null);
  const load = useCallback(() => api<{ items: SurveyRow[] }>('support/surveys')
    .then((res) => { setRows(res.items); setError(''); })
    .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не загрузилось.')), []);
  useEffect(() => { void load(); }, [load]);

  const view = async (id: string) => {
    try { setOpen(await api<SurveyFull>(`support/surveys/${id}`)); void load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не открылось.'); }
  };

  return <div className="space-y-2">
    {error && <p role="alert" className="text-[12px] text-rose-300">{error}</p>}
    {rows && !rows.length && <p className="text-[12px] text-slate-500">Анкет пока нет.</p>}
    {rows?.map((r) => (
      <div key={r.id} data-testid="survey-row" className="flex items-center gap-2 rounded-xl border border-white/8 p-2.5 text-[12px]">
        {!r.seen && <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-400" aria-label="новая" />}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{r.mode === 'anonymous' ? 'Анонимно' : `${r.name ?? ''}${r.email ? ` · ${r.email}` : ''}`}</div>
          <div className="text-[10.5px] text-slate-500">{new Date(r.createdAt).toLocaleString('ru-RU')}</div>
        </div>
        <button type="button" className={secondary} onClick={() => void view(r.id)}>Посмотреть анкету</button>
      </div>
    ))}
    {open && <SurveyDetail survey={open} onClose={() => setOpen(null)} />}
  </div>;
}

function SurveyDetail({ survey, onClose }: { survey: SurveyFull; onClose: () => void }) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState('');
  const [error, setError] = useState('');

  const analyze = async () => {
    setBusy(true); setError(''); setSummary('');
    try {
      const res = await rawFetch('support/surveys/analyze', sendJson('POST', { consent: true }));
      if (!res.ok || !res.body) {
        const b = await res.json().catch(() => null) as { error?: string } | null;
        throw new Error(b?.error ?? 'ИИ не ответил.');
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let left = '', all = '';
      const read = (row: string) => {
        if (!row.trim()) return;
        const part = JSON.parse(row) as { t?: string; error?: string };
        if (part.error) throw new Error(part.error);
        if (part.t) { all += part.t; setSummary(all); }
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const rows = (left + value).split('\n'); left = rows.pop() ?? ''; rows.forEach(read);
      }
      read(left);
      if (!all.trim()) setError('ИИ не вернул сводку. Попробуйте ещё раз.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ИИ недоступен. Проверьте Ollama на сервере.');
    } finally { setBusy(false); }
  };

  return <div role="dialog" aria-modal="true" data-testid="survey-detail" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="relative max-h-[88vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl border border-white/12 bg-slate-900 p-5 text-slate-100 shadow-2xl">
      <button type="button" aria-label="Закрыть" onClick={onClose} className="absolute right-3 top-3 rounded-lg p-1 text-slate-400 hover:bg-white/10"><X size={16} /></button>
      <div className="pr-6 text-[13px] font-semibold">{survey.mode === 'anonymous' ? 'Анонимная анкета' : `${survey.name ?? ''}${survey.email ? ` · ${survey.email}` : ''}`}</div>
      <div className="text-[10.5px] text-slate-500">{new Date(survey.createdAt).toLocaleString('ru-RU')}</div>
      <p data-testid="survey-text" className="whitespace-pre-wrap break-words rounded-xl bg-white/5 p-3 text-[13px]">{survey.text}</p>
      <div className="space-y-2 rounded-xl border border-white/8 p-3">
        <label className="flex items-start gap-2 text-[11.5px] text-slate-300">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
          <span>Разрешаю отправить тексты анкет в ИИ, который работает на этом сервере (локально). Действие попадёт в журнал безопасности.</span>
        </label>
        <button type="button" className={primary} disabled={!consent || busy} onClick={() => void analyze()} data-testid="survey-analyze">
          <Sparkles size={13} />{busy ? 'ИИ думает…' : 'Анализ с ИИ'}
        </button>
        {error && <p role="alert" className="text-[12px] text-rose-300">{error}</p>}
        {summary && <div data-testid="survey-summary" className="whitespace-pre-wrap break-words rounded-xl bg-indigo-400/10 p-3 text-[12.5px]">{summary}</div>}
      </div>
    </div>
  </div>;
}
