'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, KeyRound, LifeBuoy, LoaderCircle, Mail, QrCode, ShieldQuestion } from 'lucide-react';
import { fromB64, sealTo } from '../crypto/core';
import { DESK_CONSENT_TEXT, DESK_CONSENT_VERSION } from '../crypto/recovery-desk';
import type { AuthResult } from './AuthPanel';
import { api, sendJson } from './api';
import { adoptPrivateKey, finishDeskReset, unlockWithWord } from './keyring';
import { finishSessionReset, type PollResult } from './login-request';
import { QrRequest } from './QrRequest';

type Way = 'menu' | 'word' | 'mail' | 'session' | 'support' | 'code';
interface Props { login: string; setLogin: (v: string) => void; emailRecovery: boolean; accent: string; isDark: boolean; startWithCode?: boolean; onBack: () => void; onDone: (result: AuthResult, password: string, word?: string) => Promise<void> }

/** «Не могу войти»: слово, почта, активная сессия, поддержка. */
export function HelpPanel({ login, setLogin, emailRecovery, accent, isDark, startWithCode, onBack, onDone }: Props) {
  const [way, setWay] = useState<Way>(startWithCode ? 'code' : 'menu');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [answer, setAnswer] = useState('');
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [hintText, setHintText] = useState<{ question: string | null; email: string | null } | null>(null);
  const [session, setSession] = useState<{ grant: string; key: Uint8Array | null } | null>(null);
  const [qr, setQr] = useState(false);
  const field = `w-full rounded-xl border px-3 py-2 text-[13px] outline-none ${isDark ? 'border-white/12 bg-black/25 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400' : 'border-slate-300 bg-white text-slate-900 focus:border-indigo-500'}`;
  const hint = `text-[11px] leading-snug ${isDark ? 'text-slate-400' : 'text-slate-500'}`;
  const label = 'mb-1 block text-[11px] font-semibold';
  const run = (action: () => Promise<void>) => async (e?: FormEvent) => {
    e?.preventDefault(); setBusy(true); setError('');
    try { await action(); } catch (x) { setError(x instanceof Error ? x.message : 'Не удалось выполнить действие.'); } finally { setBusy(false); }
  };
  const same = () => { if (one !== two) throw new Error('Пароли не совпадают.'); };
  const button = (text: string, disabled = false) => <button disabled={busy || disabled} className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-[13px] font-bold text-slate-950 disabled:opacity-50" style={{ background: accent }}>{busy && <LoaderCircle size={14} className="animate-spin" />}{text}</button>;
  const loginField = <div><label className={label}>Логин</label><input required value={login} onChange={(e) => { setLogin(e.target.value); setHintText(null); }} autoCapitalize="none" autoComplete="username" className={field} /></div>;
  const passwords = <div className="grid gap-2 sm:grid-cols-2">
    <div><label className={label}>Новый пароль</label><input required minLength={6} type="password" value={one} onChange={(e) => setOne(e.target.value)} autoComplete="new-password" className={field} /></div>
    <div><label className={label}>Повторите</label><input required type="password" value={two} onChange={(e) => setTwo(e.target.value)} autoComplete="new-password" className={field} /></div>
  </div>;
  const askHint = run(async () => {
    const r = await api<{ question: string | null; email: string | null }>('auth/recover/question', sendJson('POST', { login }));
    if (way === 'word' && !r.question) throw new Error('Секретного слова у этого аккаунта нет. Выберите другой способ.');
    if (way === 'mail' && !r.email) throw new Error('К этому аккаунту почта не привязана. Выберите другой способ.');
    if (way === 'mail') setInfo(`Код отправлен на ${(await api<{ sentTo: string }>('auth/recover/email-start', sendJson('POST', { login }))).sentTo}. Проверьте и папку «Спам».`);
    setHintText(r);
  });
  const go = (next: Way) => { setWay(next); setError(''); setInfo(''); setHintText(null); setSession(null); setQr(false); };
  const item = (to: Way, icon: ReactNode, title: string, text: string) => <button type="button" data-testid={`help-${to}`} onClick={() => go(to)} className={`flex w-full items-start gap-2.5 rounded-xl border p-3 text-left ${isDark ? 'border-white/12 hover:bg-white/5' : 'border-slate-300 hover:bg-slate-50'}`}>
    <span className="mt-0.5" style={{ color: accent }}>{icon}</span><span><b className="block text-[12.5px]">{title}</b><span className={hint}>{text}</span></span></button>;

  return <div className="space-y-2.5" data-testid="help-panel">
    <button type="button" className="flex items-center gap-1 text-[11px] font-semibold hover:underline" onClick={() => (way === 'menu' ? onBack() : go('menu'))}><ArrowLeft size={12} />{way === 'menu' ? 'Назад ко входу' : 'Другие способы'}</button>
    <div className="text-[13px] font-bold">Не могу войти</div>
    {way === 'menu' && <div className="space-y-2">
      {item('word', <ShieldQuestion size={16} />, 'Помню секретное слово', 'Логин и слово, затем новый пароль. Данные откроются сразу.')}
      {emailRecovery && item('mail', <Mail size={16} />, 'Есть доступ к почте аккаунта', 'Пришлём код, затем зададите новый пароль.')}
      {item('session', <QrCode size={16} />, 'Я вошёл на другом устройстве', 'Подтвердите там, что это вы, и задайте новый пароль здесь.')}
      {item('support', <LifeBuoy size={16} />, 'Обратиться в поддержку', 'Если ничего из этого нет. Ответите на вопросы, владелец сервера их сверит.')}
      {item('code', <KeyRound size={16} />, 'У меня есть код от поддержки', 'Введите код из письма и новый пароль.')}
    </div>}

    {(way === 'word' || way === 'mail') && !hintText && <form className="space-y-2.5" onSubmit={askHint}>{loginField}{button(way === 'mail' ? 'Отправить код' : 'Продолжить')}</form>}
    {way === 'word' && hintText && <form className="space-y-2.5" onSubmit={run(async () => {
      same();
      const res = await api<AuthResult>('auth/recover/secret', sendJson('POST', { login, answer, newPassword: one }));
      await unlockWithWord(answer).catch(() => {});
      await onDone(res, one, answer);
    })}>
      <div><label className={label}>{hintText.question}</label><input autoFocus required value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Секретное слово" className={field} /></div>
      {passwords}{button('Сменить пароль и войти')}<p className={hint}>Остальные устройства выйдут из аккаунта.</p>
    </form>}
    {way === 'mail' && hintText && <form className="space-y-2.5" onSubmit={run(async () => {
      same();
      const res = await api<AuthResult & { mailCopy?: string | null }>('auth/recover/email-finish', sendJson('POST', { login, code, newPassword: one }));
      if (res.mailCopy) await adoptPrivateKey(await fromB64(res.mailCopy)).catch(() => {});
      await onDone(res, one);
    })}>
      <input autoFocus required inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Код из письма" autoComplete="one-time-code" className={`${field} text-center font-mono tracking-[.3em]`} />
      {passwords}{button('Сменить пароль и войти')}
      <p className={hint}>Остальные устройства выйдут из аккаунта. Если зашифрованные данные не откроются сами, программа попросит секретное слово или прежний пароль.</p>
    </form>}

    {way === 'session' && (session ? <form className="space-y-2.5" onSubmit={run(async () => {
      same();
      await finishSessionReset(session.grant, one, session.key, email);
      if (session.key) await adoptPrivateKey(session.key).catch(() => {});
      await onDone(await api<AuthResult>('directory'), one);
    })}>
      <p className={hint}>Личность подтверждена. Задайте новый пароль.</p>{passwords}
      <div><label className={label}>Новая почта (необязательно)</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} /></div>
      {button('Сохранить и войти')}<p className={hint}>Новую почту нужно будет подтвердить кодом. До этого работает прежняя.</p>
    </form> : qr ? <QrRequest<PollResult> purpose="reset" login={login} onApproved={async (r, key) => { if (r.grant) setSession({ grant: r.grant, key }); }} />
      : <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); setQr(true); }}><p className={hint}>Укажите логин, и вопрос появится на устройстве, где вы вошли. Без логина отсканируйте QR.</p>
        <div><label className={label}>Логин (необязательно)</label><input value={login} onChange={(e) => setLogin(e.target.value)} autoCapitalize="none" className={field} /></div>{button('Показать QR и код')}</form>)}

    {way === 'support' && <SupportForm login={login} loginField={loginField} field={field} hint={hint} label={label} button={button} busy={busy} run={run} info={info} setInfo={setInfo} />}
    {way === 'code' && <form className="space-y-2.5" onSubmit={run(async () => { same(); await finishDeskReset(login, code, one); await onDone(await api<AuthResult>('directory'), one); })}>
      {loginField}<div><label className={label}>Код из письма</label><input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="one-time-code" className={`${field} font-mono`} /></div>
      {passwords}{button('Сохранить и войти')}
    </form>}
    {info && <div role="status" className="rounded-xl bg-emerald-500/15 px-3 py-2 text-[11.5px] text-emerald-300">{info}</div>}
    {error && <div role="alert" className="rounded-xl bg-rose-500/15 px-3 py-2 text-[11.5px] text-rose-300">{error}</div>}
  </div>;
}

const QUESTIONS = [['word', '4. Секретное слово'], ['map', '5. Название любой вашей карты'], ['task', '6. Текст любой задачи'], ['node', '7. Текст любого узла'], ['file', '8. Вложение: название или тип файла']] as const;
interface FormProps { login: string; loginField: ReactNode; field: string; hint: string; label: string; busy: boolean; button: (t: string, d?: boolean) => ReactNode; run: (a: () => Promise<void>) => (e?: FormEvent) => Promise<void>; info: string; setInfo: (s: string) => void }
function SupportForm({ login, loginField, field, hint, label, button, run, info, setInfo }: FormProps) {
  const [lost, setLost] = useState('');
  const [contact, setContact] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [ownerKey, setOwnerKey] = useState<string | null | undefined>(undefined);
  useEffect(() => { void api<{ publicKey: string | null }>('keys/status').then((s) => setOwnerKey(s.publicKey), () => setOwnerKey(null)); }, []);
  if (info) return <p className={hint}>Следующее письмо придёт, когда владелец сверит ответы. Код из него введите в пункте «У меня есть код от поддержки».</p>;
  if (ownerKey === null) return <p className="rounded-xl bg-amber-400/10 px-3 py-2 text-[12px] text-amber-200">На этом сервере нет ключа владельца, поэтому поддержка не сможет открыть ваши данные. Используйте другой способ или свяжитесь с владельцем лично.</p>;
  return <form className="space-y-2.5" data-testid="support-form" onSubmit={run(async () => {
    const { word, ...rest } = answers, filled = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.trim().slice(0, 200)]).filter(([, v]) => v));
    // Ответы о картах видит только владелец: они запечатаны на его ключ, сервер прочитать их не может.
    const sealed = Object.keys(filled).length ? await sealTo(await fromB64(ownerKey!), new TextEncoder().encode(JSON.stringify(filled))) : undefined;
    const r = await api<{ message: string }>('auth/support/request', sendJson('POST', { login, lostEmail: lost, contactEmail: contact, word: word?.trim() || undefined, answers: sealed, consent, textVersion: DESK_CONSENT_VERSION }));
    setAnswers({}); setInfo(r.message);
  })}>
    <p className={hint}>Пункты 1–3 обязательны. Из 4–8 ответьте хотя бы на некоторые: чем больше совпадений, тем проще подтвердить, что аккаунт ваш.</p>
    {loginField}
    <div><label className={label}>2. Почта аккаунта, к которой нет доступа</label><input required type="email" value={lost} onChange={(e) => setLost(e.target.value)} className={field} /></div>
    <div><label className={label}>3. Почта, к которой доступ есть</label><input required type="email" value={contact} onChange={(e) => setContact(e.target.value)} className={field} /><p className={`${hint} mt-1`}>Сюда придёт код. После входа она станет почтой аккаунта.</p></div>
    {QUESTIONS.map(([k, t]) => <div key={k}><label className={label}>{t}</label><input maxLength={k === 'word' ? 120 : 200} value={answers[k] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [k]: e.target.value }))} autoComplete="off" className={field} /></div>)}
    <label className="flex gap-2 text-[12px] leading-snug"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 shrink-0" />{DESK_CONSENT_TEXT}</label>
    {button('Отправить запрос', !consent || !ownerKey)}
    <p className={hint}>Если подтвердить, что аккаунт ваш, не удастся, данные останутся зашифрованными и никто их не откроет. Тогда создайте новый аккаунт. Запрос можно отправить раз в час.</p>
  </form>;
}
