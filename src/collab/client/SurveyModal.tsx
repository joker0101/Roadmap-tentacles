'use client';

/**
 * 8.2.7 · Анкета «Помогите автору улучшить проект» (11 вопросов).
 *  — SurveyHost: показывает окно один раз на устройстве (флаг в localStorage); закрытие без отправки — тоже «однажды»;
 *    повторно — кнопкой «Помогите автору улучшить проект» в кабинете (вкладка «Поддержка»).
 *  — SurveysAdmin: список анкет (оценка и хотелка), вопросы и ответы по порядку, «Анализ с ИИ» (только с согласием).
 */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Send, Sparkles, X } from 'lucide-react';
import { api, sendJson } from './api';
import { rawFetch } from './raw-api';
import { OCTOPUS_SVG } from '../survey-postcard';
import {
  AI_USEFUL, DEVICE, ENCRYPTION, LIMITS, MISSING, MOST_USED, SPEED, answerRows, surveyAnswersSchema,
} from '../survey-questions';
import { playSound } from '../../legacy/utils/sound';
import { logEvent } from './app-log';

const SEEN_KEY = 'tentacles-survey-v1';
const OPEN_EVENT = 'tentacles:survey-open';
const SHOW_DELAY_MS = 30_000;
const IDLE_MS = 15_000;
const IDLE_RECHECK_MS = 5_000;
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

/** Однократный показ (после входа) и открытие по событию.
 *  8.2.7: окно не появляется во время работы — только после IDLE_MS без касаний, мыши и клавиш.
 *  Иначе модальное окно всплывало посреди перетаскивания и перехватывало касания. */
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
    let lastActive = Date.now();
    const mark = () => { lastActive = Date.now(); };
    const events = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const;
    for (const ev of events) window.addEventListener(ev, mark, { capture: true, passive: true });
    const tryShow = async () => {
      timer = null;
      if (Date.now() - lastActive < IDLE_MS) { timer = window.setTimeout(tryShow, IDLE_RECHECK_MS); return; }
      // Показываем только вошедшим: анкета — для тех, кто уже пользуется приложением.
      const dir = await api<{ profile: unknown | null }>('directory').catch(() => null);
      if (!dir?.profile) return;
      if (Date.now() - lastActive < IDLE_MS) { timer = window.setTimeout(tryShow, IDLE_RECHECK_MS); return; }
      try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* приватный режим: покажем ещё раз при следующем входе */ }
      setOpen(true);
    };
    if (!seen) timer = window.setTimeout(tryShow, SHOW_DELAY_MS);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, mark, { capture: true });
    };
  }, []);
  return open ? <SurveyModal onClose={() => setOpen(false)} /> : null;
}

/** Черновик формы: строки и массивы, как их вводит пользователь. */
interface Draft {
  q1_rating: number | null;
  q2_most_used: string[];
  q3_speed: string;
  q4_likes: string;
  q5_annoys: string;
  q6_missing: string[];
  q6_other: string;
  q7_ai: string;
  q7_improve: string;
  q8_encryption: string;
  q9_device: string;
  q10_report_errors: boolean | null;
  q11_wish: string;
}

/** Предзаполнение устройства: телефон — по узкому экрану и тач-вводу; пользователь может поменять. */
function guessDevice(): string {
  try {
    const phone = window.matchMedia('(max-width: 768px)').matches && window.matchMedia('(pointer: coarse)').matches;
    return phone ? 'phone' : 'pc';
  } catch { return 'pc'; }
}

const emptyDraft = (): Draft => ({
  q1_rating: null, q2_most_used: [], q3_speed: '', q4_likes: '', q5_annoys: '', q6_missing: [], q6_other: '',
  q7_ai: '', q7_improve: '', q8_encryption: '', q9_device: guessDevice(), q10_report_errors: null, q11_wish: '',
});

/** Ошибки под полями: берём из общей схемы (те же правила, что на сервере). */
function fieldErrors(d: Draft): Record<string, string> {
  const parsed = surveyAnswersSchema.safeParse({
    ...d,
    q1_rating: d.q1_rating ?? undefined,
    q3_speed: d.q3_speed || undefined,
    q7_ai: d.q7_ai || undefined,
    q8_encryption: d.q8_encryption || undefined,
    q10_report_errors: d.q10_report_errors ?? undefined,
  });
  if (parsed.success) return {};
  const out: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

function Question({ n, title, required, error, children }: { n: number; title: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-[12.5px] font-semibold text-slate-100">{n}. {title}{required && <span className="text-rose-300"> *</span>}</legend>
      {children}
      {error && <p role="alert" className="text-[11.5px] text-rose-300" data-testid={`survey-error-q${n}`}>{error}</p>}
    </fieldset>
  );
}

function Choice({ name, checked, onChange, label, type = 'radio' }: { name: string; checked: boolean; onChange: () => void; label: string; type?: 'radio' | 'checkbox' }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/12 px-3 py-1.5 text-[12.5px]">
      <input type={type} name={name} checked={checked} onChange={onChange} />{label}
    </label>
  );
}

export function SurveyModal({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'named' | 'anonymous'>('anonymous');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [text, setText] = useState('');
  const [d, setD] = useState<Draft>(emptyDraft);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ thanked: boolean } | null>(null);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const toggle = (k: 'q2_most_used' | 'q6_missing', id: string) => setD((x) => ({
    ...x, [k]: x[k].includes(id) ? x[k].filter((v) => v !== id) : [...x[k], id],
  }));
  const errs = fieldErrors(d);
  const shownErr = (k: string) => (shown ? errs[k] : undefined);

  const validateContact = (): string => {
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
    setShown(true);
    const contact = validateContact();
    const answerErrors = fieldErrors(d);
    if (contact || Object.keys(answerErrors).length) { setError(contact || 'Проверьте отмеченные вопросы.'); return; }
    setBusy(true); setError('');
    try {
      const parsed = surveyAnswersSchema.parse({
        ...d,
        q1_rating: d.q1_rating, q3_speed: d.q3_speed, q7_ai: d.q7_ai || undefined, q8_encryption: d.q8_encryption || undefined,
        q10_report_errors: d.q10_report_errors ?? undefined,
      });
      const body = mode === 'named'
        ? { mode, name: name.trim(), email: email.trim(), text: text.trim(), answers: parsed }
        : { mode, text: text.trim(), answers: parsed };
      const res = await api<{ id: string; thanked: boolean }>('support/survey', sendJson('POST', body));
      setSent({ thanked: res.thanked });
      playSound('thanks');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не получилось отправить. Попробуйте ещё раз.';
      logEvent('error', 'save', 'survey-submit', msg);
      setError(msg);
    } finally { setBusy(false); }
  };

  // 8.2.7: портал в body — иначе fixed-окно зажималось внутри кабинета (transform/overflow родителя).
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="survey-title" data-testid="survey-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/12 bg-slate-900 p-5 text-slate-100 shadow-2xl">
        <button type="button" aria-label="Закрыть" onClick={onClose} className="absolute right-3 top-3 rounded-lg p-1 text-slate-400 hover:bg-white/10"><X size={16} /></button>
        {sent ? (
          <div className="space-y-3 text-center" data-testid="survey-thanks">
            <div className="mx-auto w-[160px]" dangerouslySetInnerHTML={{ __html: OCTOPUS_SVG }} />
            <h2 className="text-[16px] font-bold">Спасибо!</h2>
            <p className="text-[12.5px] text-slate-300">Ваш ответ получит владелец и учтёт его в развитии ТЕНТАКЛИ.</p>
            {sent.thanked && <p className="text-[12px] text-slate-400">Открытка отправлена на указанную почту.</p>}
            <button type="button" className={primary} onClick={onClose}>Закрыть</button>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={submit} noValidate>
            <h2 id="survey-title" className="pr-6 text-[16px] font-bold">Помогите автору улучшить проект</h2>
            <p className="text-[12px] text-slate-400">11 коротких вопросов. Поля со звёздочкой обязательны. Можно анонимно.</p>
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

            <Question n={1} title="Общая оценка проекта (1–5)" required error={shownErr('q1_rating')}>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Оценка от 1 до 5">
                {[1, 2, 3, 4, 5].map((v) => <Choice key={v} name="q1" checked={d.q1_rating === v} onChange={() => set('q1_rating', v)} label={String(v)} />)}
              </div>
            </Question>

            <Question n={2} title="Чем пользуетесь чаще всего" required error={shownErr('q2_most_used')}>
              <div className="grid grid-cols-2 gap-1.5">
                {MOST_USED.map((o) => <Choice key={o.id} type="checkbox" name="q2" checked={d.q2_most_used.includes(o.id)} onChange={() => toggle('q2_most_used', o.id)} label={o.label} />)}
              </div>
            </Question>

            <Question n={3} title="Скорость работы" required error={shownErr('q3_speed')}>
              <div className="flex flex-wrap gap-1.5">
                {SPEED.map((o) => <Choice key={o.id} name="q3" checked={d.q3_speed === o.id} onChange={() => set('q3_speed', o.id)} label={o.label} />)}
              </div>
            </Question>

            <Question n={4} title="Что нравится" error={shownErr('q4_likes')}>
              <textarea rows={2} maxLength={LIMITS.likes} className={field} value={d.q4_likes} onChange={(e) => set('q4_likes', e.target.value)} aria-label="Что нравится" />
            </Question>

            <Question n={5} title="Что раздражает" error={shownErr('q5_annoys')}>
              <textarea rows={2} maxLength={LIMITS.annoys} className={field} value={d.q5_annoys} onChange={(e) => set('q5_annoys', e.target.value)} aria-label="Что раздражает" />
            </Question>

            <Question n={6} title="Чего не хватает" error={shownErr('q6_missing') ?? shownErr('q6_other')}>
              <div className="grid grid-cols-2 gap-1.5">
                {MISSING.map((o) => <Choice key={o.id} type="checkbox" name="q6" checked={d.q6_missing.includes(o.id)} onChange={() => toggle('q6_missing', o.id)} label={o.label} />)}
              </div>
              {d.q6_missing.includes('other') && <>
                <input className={field} maxLength={LIMITS.other} value={d.q6_other} onChange={(e) => set('q6_other', e.target.value)} placeholder="Что именно" aria-label="Другое, что не хватает" />
                {shownErr('q6_other') && <p role="alert" className="text-[11.5px] text-rose-300">{shownErr('q6_other')}</p>}
              </>}
            </Question>

            <Question n={7} title="Полезен ли ИИ-помощник" error={shownErr('q7_ai')}>
              <div className="flex flex-wrap gap-1.5">
                {AI_USEFUL.map((o) => <Choice key={o.id} name="q7" checked={d.q7_ai === o.id} onChange={() => set('q7_ai', o.id)} label={o.label} />)}
              </div>
              <textarea rows={2} maxLength={LIMITS.aiImprove} className={field} value={d.q7_improve} onChange={(e) => set('q7_improve', e.target.value)} placeholder="Что доработать в ИИ (необязательно)" aria-label="Что доработать в ИИ" />
            </Question>

            <Question n={8} title="Насколько важно шифрование" error={shownErr('q8_encryption')}>
              <div className="flex flex-wrap gap-1.5">
                {ENCRYPTION.map((o) => <Choice key={o.id} name="q8" checked={d.q8_encryption === o.id} onChange={() => set('q8_encryption', o.id)} label={o.label} />)}
              </div>
            </Question>

            <Question n={9} title="С какого устройства работаете" required error={shownErr('q9_device')}>
              <div className="flex flex-wrap gap-1.5">
                {DEVICE.map((o) => <Choice key={o.id} name="q9" checked={d.q9_device === o.id} onChange={() => set('q9_device', o.id)} label={o.label} />)}
              </div>
            </Question>

            <Question n={10} title="Сообщать об ошибках автоматически" error={shownErr('q10_report_errors')}>
              <div className="flex gap-1.5">
                <Choice name="q10" checked={d.q10_report_errors === true} onChange={() => set('q10_report_errors', true)} label="Да" />
                <Choice name="q10" checked={d.q10_report_errors === false} onChange={() => set('q10_report_errors', false)} label="Нет" />
              </div>
            </Question>

            <Question n={11} title="Главная хотелка" required error={shownErr('q11_wish')}>
              <textarea rows={2} maxLength={LIMITS.wish} className={field} value={d.q11_wish} onChange={(e) => set('q11_wish', e.target.value)} aria-label="Главная хотелка" />
              <div className="text-right text-[11px] text-slate-500">{d.q11_wish.length}/{LIMITS.wish}</div>
            </Question>

            <div className="space-y-1">
              <label className="text-[12px] text-slate-400" htmlFor="survey-extra">Дополнительно (необязательно)</label>
              <textarea id="survey-extra" rows={3} className={field} maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-[12px] text-rose-300">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className={secondary} onClick={onClose}>Не сейчас</button>
              <button type="submit" className={primary} disabled={busy}><Send size={13} />Отправить</button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}

interface SurveyRow { id: string; mode: 'named' | 'anonymous'; name: string | null; email: string | null; createdAt: string; seen: boolean; rating: number | null; wish: string | null; hasAnswers: boolean }
interface SurveyFull extends SurveyRow { text: string; answers: Record<string, unknown> | null; rows: { q: string; a: string }[] | null }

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
          <div className="truncate text-[11px] text-slate-400">{r.hasAnswers ? `Оценка: ${r.rating ?? '—'} · ${r.wish ?? ''}` : 'Старая анкета (без ответов по вопросам)'}</div>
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
  const rows = survey.rows ?? (survey.answers ? answerRows(survey.answers as never) : null);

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
        const parts = (left + value).split('\n'); left = parts.pop() ?? ''; parts.forEach(read);
      }
      read(left);
      if (!all.trim()) setError('ИИ не вернул сводку. Попробуйте ещё раз.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ИИ недоступен. Проверьте Ollama на сервере.');
    } finally { setBusy(false); }
  };

  return createPortal(<div role="dialog" aria-modal="true" data-testid="survey-detail" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="relative max-h-[88vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl border border-white/12 bg-slate-900 p-5 text-slate-100 shadow-2xl">
      <button type="button" aria-label="Закрыть" onClick={onClose} className="absolute right-3 top-3 rounded-lg p-1 text-slate-400 hover:bg-white/10"><X size={16} /></button>
      <div className="pr-6 text-[13px] font-semibold">{survey.mode === 'anonymous' ? 'Анонимная анкета' : `${survey.name ?? ''}${survey.email ? ` · ${survey.email}` : ''}`}</div>
      <div className="text-[10.5px] text-slate-500">{new Date(survey.createdAt).toLocaleString('ru-RU')}</div>
      {rows ? (
        <dl className="space-y-2" data-testid="survey-qa">
          {rows.map((r, i) => (
            <div key={i} className="rounded-xl bg-white/5 p-2.5">
              <dt className="text-[11.5px] text-slate-400">{r.q}</dt>
              <dd className="whitespace-pre-wrap break-words text-[13px]">{r.a}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="text-[12px] text-slate-400">Старая анкета: ответов по вопросам нет.</p>}
      {survey.text && <div className="space-y-1">
        <div className="text-[11.5px] text-slate-400">Дополнительно</div>
        <p data-testid="survey-text" className="whitespace-pre-wrap break-words rounded-xl bg-white/5 p-3 text-[13px]">{survey.text}</p>
      </div>}
      <div className="space-y-2 rounded-xl border border-white/8 p-3">
        <label className="flex items-start gap-2 text-[11.5px] text-slate-300">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
          <span>Разрешаю отправить ответы анкет в ИИ, который работает на этом сервере (локально). Действие попадёт в журнал без текста.</span>
        </label>
        <button type="button" className={primary} disabled={!consent || busy} onClick={() => void analyze()} data-testid="survey-analyze">
          <Sparkles size={13} />{busy ? 'ИИ думает…' : 'Анализ с ИИ'}
        </button>
        {error && <p role="alert" className="text-[12px] text-rose-300">{error}</p>}
        {summary && <div data-testid="survey-summary" className="whitespace-pre-wrap break-words rounded-xl bg-indigo-400/10 p-3 text-[12.5px]">{summary}</div>}
      </div>
    </div>
  </div>,
  document.body);
}
