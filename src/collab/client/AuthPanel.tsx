'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, Crown, Eye, EyeOff, KeyRound, LoaderCircle, LogIn, Mail, ShieldQuestion, UserPlus } from 'lucide-react';
import type { Directory, InviteRole } from '../protocol';
import { api, sendJson } from './api';
import { requestEmailConfirmation } from './EmailConfirmationHost';
import { afterLogin, resetByPhrase } from './keyring';
import { claimInviteKey } from './invite-key';

type Tab = 'login' | 'register' | 'owner' | 'forgot';
export type AuthResult = Directory & { projectId?: string | null; needsPassword?: boolean };

const QUESTIONS = [
  'Кличка первого питомца',
  'Любимая игра детства',
  'Город, где вы родились',
  'Имя лучшего школьного друга',
  'Любимое блюдо',
  'Свой вопрос…',
];

interface Props {
  inviteToken?: string | null;
  inviteInfo?: { title: string; role: InviteRole } | null;
  accent?: string;
  isDark?: boolean;
  initialTab?: Tab;
  onDone: (result: AuthResult) => void;
}

/**
 * One clear place to sign in:
 *  • friend with an invitation → create an account (name, login, password, secret word) or sign in;
 *  • returning user on another browser → login + password;
 *  • server owner → the code printed in the start.bat console;
 *  • forgot password → secret word (or e-mail code when the owner configured SMTP).
 */
export function AuthPanel({ inviteToken, inviteInfo, accent = '#818cf8', isDark = true, initialTab, onDone }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab ?? (inviteToken ? 'register' : 'login'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [show, setShow] = useState(false);
  const [emailRecovery, setEmailRecovery] = useState(false);
  const [ownerCodeEnabled, setOwnerCodeEnabled] = useState(true);

  const [login, setLogin] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [question, setQuestion] = useState(QUESTIONS[0]);
  const [customQuestion, setCustomQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [email, setEmail] = useState('');
  const [ownerCode, setOwnerCode] = useState('');
  const [ownerRegister, setOwnerRegister] = useState(false);

  const [recoverQuestion, setRecoverQuestion] = useState<string | null>(null);
  const [recoverEmail, setRecoverEmail] = useState<string | null>(null);
  const [recoverMode, setRecoverMode] = useState<'secret' | 'email' | null>(null);
  const [mailCode, setMailCode] = useState('');
  const [help, setHelp] = useState<'phrase' | 'support' | null>(null);
  const [phrase, setPhrase] = useState('');
  const [supportText, setSupportText] = useState('');

  useEffect(() => {
    void api<{ ownerCodeEnabled: boolean; emailRecovery: boolean }>('auth/status')
      .then((s) => { setEmailRecovery(s.emailRecovery); setOwnerCodeEnabled(s.ownerCodeEnabled); })
      .catch(() => {});
  }, []);

  const field = `w-full rounded-xl border px-3 py-2 text-[13px] outline-none transition-colors ${isDark ? 'border-white/12 bg-black/25 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400' : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-indigo-500'}`;
  const hint = `mt-1 text-[10.5px] leading-snug ${isDark ? 'text-slate-400' : 'text-slate-500'}`;
  const label = `mb-1 block text-[11px] font-semibold ${isDark ? 'text-slate-200' : 'text-slate-700'}`;
  const ghost = `rounded-lg px-2 py-1 text-[11px] font-semibold underline-offset-2 hover:underline`;

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setInfo('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось выполнить действие.'); }
    finally { setBusy(false); }
  };
  const finish = async (result: AuthResult, confirmationEmail?: string, usedPassword?: string) => {
    // Пароль известен только сейчас: им открываются (или создаются) ключи шифрования на этом устройстве.
    if (usedPassword) await afterLogin(usedPassword).catch(() => {});
    await claimInviteKey();
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
    onDone(result);
    if (confirmationEmail) requestEmailConfirmation(confirmationEmail);
    if (result.needsPassword) setTimeout(() => window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: 'security' } })), 300);
  };

  const submitLogin = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    await finish(await api<AuthResult>('auth/login', sendJson('POST', { login, password, inviteToken: inviteToken || undefined })), undefined, password);
  }); };

  const submitRegister = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    if (password !== password2) throw new Error('Пароли не совпадают.');
    const q = question === 'Свой вопрос…' ? customQuestion.trim() || 'Секретное слово' : question;
    const result = await api<AuthResult>('auth/register', sendJson('POST', {
      login, name: name.trim() || login, password, secretQuestion: q, secretAnswer: answer,
      email: email.trim() || undefined, inviteToken: inviteToken || undefined, ownerCode: ownerRegister ? ownerCode : undefined,
    }));
    await finish(result, email.trim(), password);
  }); };

  const submitOwner = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const res = await api<AuthResult & { needsRegistration?: boolean }>('auth/owner', sendJson('POST', { code: ownerCode.trim() }));
    if (res.needsRegistration) { setOwnerRegister(true); setTab('register'); setInfo('Код верный. На сервере ещё нет аккаунтов — создайте аккаунт владельца.'); return; }
    await finish(res);
  }); };

  const findQuestion = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const res = await api<{ question: string | null; email: string | null }>('auth/recover/question', sendJson('POST', { login }));
    setRecoverQuestion(res.question); setRecoverEmail(res.email);
    setRecoverMode(res.question ? 'secret' : res.email ? 'email' : null);
    if (!res.question && !res.email) setError('Для этого аккаунта не задано секретное слово и почта. Напишите владельцу сервера — он может помочь.');
  }); };
  const sendMailCode = () => void run(async () => {
    const res = await api<{ sentTo: string }>('auth/recover/email-start', sendJson('POST', { login }));
    setInfo(`Код отправлен на ${res.sentTo}. Проверьте почту (и папку «Спам»).`);
  });
  const submitRecover = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    if (password !== password2) throw new Error('Пароли не совпадают.');
    const res = recoverMode === 'email'
      ? await api<AuthResult>('auth/recover/email-finish', sendJson('POST', { login, code: mailCode, newPassword: password }))
      : await api<AuthResult>('auth/recover/secret', sendJson('POST', { login, answer, newPassword: password }));
    await finish(res, undefined, password);
  }); };

  const submitPhrase = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    if (password !== password2) throw new Error('Пароли не совпадают.');
    const res = await resetByPhrase(login, phrase, password) as AuthResult;
    setPhrase('');
    await finish(res, undefined, password);
  }); };
  const submitSupport = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const res = await api<{ message: string }>('auth/support/request', sendJson('POST', { email: email.trim(), description: supportText.trim() }));
    setInfo(res.message); setSupportText('');
  }); };

  const passwordInput = (value: string, set: (v: string) => void, placeholder: string, auto: string) => (
    <div className="relative">
      <input type={show ? 'text' : 'password'} required value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} autoComplete={auto} className={`${field} pr-9`} />
      <button type="button" tabIndex={-1} onClick={() => setShow((v) => !v)} aria-label={show ? 'Скрыть пароль' : 'Показать пароль'} className="absolute right-2 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100">
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
  const submit = (text: string, icon: ReactNode) => (
    <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-[13px] font-bold text-slate-950 transition-opacity disabled:opacity-50" style={{ background: accent }}>
      {busy ? <LoaderCircle size={15} className="animate-spin" /> : icon}{text}
    </button>
  );
  const tabButton = (id: Tab, text: string, icon: ReactNode) => (
    <button type="button" onClick={() => { setTab(id); setError(''); setInfo(''); }} className="flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] font-semibold transition-colors"
      style={{ background: tab === id ? `${accent}26` : 'transparent', color: tab === id ? accent : undefined }}>{icon}{text}</button>
  );

  return (
    <div className="space-y-3 text-left" data-testid="auth-panel">
      {inviteToken && inviteInfo && (
        <div className="rounded-xl border px-3 py-2 text-[11.5px] leading-snug" style={{ borderColor: `${accent}55`, background: `${accent}14` }}>
          Вас пригласили в карту <b>«{inviteInfo.title}»</b> как <b>{inviteInfo.role === 'editor' ? 'редактора' : 'наблюдателя'}</b>.
          {' '}{tab === 'register' ? 'Создайте аккаунт — он нужен, чтобы потом входить с любого устройства.' : 'Войдите в свой аккаунт — карта добавится к вашим.'}
        </div>
      )}

      {tab !== 'forgot' && (
        <div className={`flex gap-1 rounded-xl p-1 ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}>
          {tabButton('login', 'Войти', <LogIn size={12} />)}
          {(inviteToken || ownerRegister || !ownerCodeEnabled) && tabButton('register', inviteToken ? 'Я тут впервые' : 'Регистрация', <UserPlus size={12} />)}
          {!inviteToken && tabButton('owner', 'Я владелец', <Crown size={12} />)}
        </div>
      )}

      {tab === 'login' && <form onSubmit={submitLogin} className="space-y-2.5">
        <div><label className={label}>Логин</label>
          <input autoFocus required value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Логин, который вы придумали" autoComplete="username" autoCapitalize="none" className={field} /></div>
        <div><label className={label}>Пароль</label>{passwordInput(password, setPassword, 'Ваш пароль', 'current-password')}</div>
        {submit('Войти', <LogIn size={15} />)}
        <div className="flex flex-wrap items-center justify-between gap-1">
          <button type="button" className={ghost} style={{ color: accent }} onClick={() => { setTab('forgot'); setRecoverMode(null); setError(''); }}>Забыли пароль?</button>
          {!inviteToken && <span className={hint}>Нет аккаунта? Попросите у владельца ссылку-приглашение.</span>}
        </div>
      </form>}

      {tab === 'owner' && <form onSubmit={submitOwner} className="space-y-2.5">
        {!ownerCodeEnabled && <div className="rounded-xl border px-3 py-2 text-[11.5px] leading-snug" style={{ borderColor: '#f59e0b66', background: '#f59e0b14', color: '#fcd34d' }}>
          Код владельца не задан на этом сервере. Откройте файл <b>.env.docker</b> (или <b>.env</b>), впишите строку <code>WORKSPACE_SETUP_CODE=ваш_код</code> и перезапустите сервер — после этого здесь появится рабочее поле.
        </div>}
        <p className={hint}>Код владельца печатается в окне запуска <b>start.bat</b> (строка «Код доступа владельца») и хранится в файле <b>.env.docker</b> → <code>WORKSPACE_SETUP_CODE</code>. Код входит в аккаунт владельца на любом устройстве — никому его не передавайте.</p>
        <input autoFocus required value={ownerCode} onChange={(e) => setOwnerCode(e.target.value)} placeholder="Например: b5d4fa0ddd59" autoCapitalize="none" className={`${field} font-mono tracking-wider`} />
        {submit('Войти как владелец', <Crown size={15} />)}
      </form>}

      {tab === 'register' && <form onSubmit={submitRegister} className="space-y-2.5">
        {ownerRegister && <p className={hint}>Создаётся аккаунт <b>владельца сервера</b>.</p>}
        <div><label className={label}>Ваше имя</label>
          <input autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Например: Саша" className={field} />
          <p className={hint}>Его видят друзья. Можно поменять в кабинете в любой момент.</p></div>
        <div><label className={label}>Логин для входа</label>
          <input required maxLength={32} value={login} onChange={(e) => setLogin(e.target.value.replace(/\s/g, ''))} placeholder="sasha" autoComplete="username" autoCapitalize="none" className={field} />
          <p className={hint}>Без пробелов. Запомните — его вы вводите при входе с другого браузера или телефона.</p></div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div><label className={label}>Пароль</label>{passwordInput(password, setPassword, 'От 6 символов', 'new-password')}</div>
          <div><label className={label}>Повторите пароль</label>{passwordInput(password2, setPassword2, 'Ещё раз', 'new-password')}</div>
        </div>
        <div className={`space-y-1.5 rounded-xl border p-2.5 ${isDark ? 'border-white/10 bg-white/[.03]' : 'border-slate-200 bg-slate-50'}`}>
          <label className={`${label} flex items-center gap-1`}><ShieldQuestion size={12} />Секретное слово — чтобы восстановить пароль</label>
          <select value={question} onChange={(e) => setQuestion(e.target.value)} className={field} style={{ colorScheme: isDark ? 'dark' : 'light' }}>
            {QUESTIONS.map((q) => <option key={q} value={q}>{q}</option>)}
          </select>
          {question === 'Свой вопрос…' && <input maxLength={120} value={customQuestion} onChange={(e) => setCustomQuestion(e.target.value)} placeholder="Ваш вопрос" className={field} />}
          <input required maxLength={120} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Ответ (секретное слово)" className={field} />
          <p className={hint}>Регистр букв не важен. Хранится зашифрованным — владелец сервера его не видит.</p>
        </div>
        <div><label className={`${label} flex items-center gap-1`}><Mail size={12} />Эл. почта <span className="font-normal opacity-60">(необязательно)</span></label>
          <input type="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@mail.ru" autoComplete="email" className={field} />
          <p className={hint}>{emailRecovery ? 'На неё придёт код, если вы забудете пароль.' : 'Пригодится для восстановления, когда владелец сервера включит отправку писем.'}</p></div>
        {submit(inviteToken ? 'Создать аккаунт и открыть карту' : 'Создать аккаунт', <UserPlus size={15} />)}
        <p className={hint}>Пароль, секретное слово и почта хранятся в зашифрованном виде.</p>
      </form>}

      {tab === 'forgot' && <div className="space-y-2.5">
        <button type="button" className={`${ghost} flex items-center gap-1`} onClick={() => { setTab('login'); setError(''); setInfo(''); }}><ArrowLeft size={12} />Назад ко входу</button>
        <div className="text-[13px] font-bold">Не могу войти</div>
        <div className={`flex gap-1 rounded-xl p-1 ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}>
          {([[null, 'Слово или почта'], ['phrase', 'Фраза из 24 слов'], ['support', 'Поддержка']] as const).map(([id, text]) => <button key={text} type="button" onClick={() => { setHelp(id); setError(''); setInfo(''); }} className="flex-1 rounded-lg px-1 py-1.5 text-[11px] font-semibold" style={{ background: help === id ? `${accent}26` : 'transparent', color: help === id ? accent : undefined }}>{text}</button>)}
        </div>
        {help === 'phrase' && <form onSubmit={submitPhrase} className="space-y-2.5">
          <p className={hint}>Фраза открывает ваши зашифрованные карты и подтверждает, что аккаунт ваш. Она не отправляется на сервер.</p>
          <div><label className={label}>Логин</label><input required value={login} onChange={(e) => setLogin(e.target.value)} autoCapitalize="none" className={field} /></div>
          <div><label className={label}>Секретная фраза: 24 слова через пробел</label><textarea required rows={3} value={phrase} onChange={(e) => setPhrase(e.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false} className={field} /></div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div><label className={label}>Новый пароль</label>{passwordInput(password, setPassword, 'От 6 символов', 'new-password')}</div>
            <div><label className={label}>Повторите</label>{passwordInput(password2, setPassword2, 'Ещё раз', 'new-password')}</div>
          </div>
          {submit('Сменить пароль и войти', <KeyRound size={15} />)}
        </form>}
        {help === 'support' && <form onSubmit={submitSupport} className="space-y-2.5">
          <p className={hint}>Если нет ни пароля, ни фразы, доступ может восстановить владелец сервера. На вашу почту придёт ссылка: без вашего согласия он ничего сделать не сможет.</p>
          <div><label className={label}>Почта, привязанная к аккаунту</label><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={field} /></div>
          <div><label className={label}>Что случилось</label><textarea rows={3} maxLength={1000} value={supportText} onChange={(e) => setSupportText(e.target.value)} placeholder="Например: забыл пароль, фразу не сохранил" className={field} /></div>
          {submit('Отправить запрос', <Mail size={15} />)}
        </form>}
        {help ? null : !recoverMode ? <form onSubmit={findQuestion} className="space-y-2.5">
          <div><label className={label}>Ваш логин</label>
            <input autoFocus required value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Логин" autoCapitalize="none" className={field} /></div>
          {submit('Продолжить', <KeyRound size={15} />)}
          <p className={hint}>Забыли и логин? Напишите владельцу сервера — он видит список участников.</p>
        </form> : <form onSubmit={submitRecover} className="space-y-2.5">
          {recoverQuestion && recoverEmail && (
            <div className={`flex gap-1 rounded-xl p-1 ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}>
              <button type="button" onClick={() => setRecoverMode('secret')} className="flex-1 rounded-lg py-1.5 text-[11px] font-semibold" style={{ background: recoverMode === 'secret' ? `${accent}26` : 'transparent' }}>Секретное слово</button>
              <button type="button" onClick={() => setRecoverMode('email')} className="flex-1 rounded-lg py-1.5 text-[11px] font-semibold" style={{ background: recoverMode === 'email' ? `${accent}26` : 'transparent' }}>Код на почту</button>
            </div>
          )}
          {recoverMode === 'secret' ? <div><label className={label}>{recoverQuestion}</label>
            <input autoFocus required value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Ваше секретное слово" className={field} /></div>
            : <div className="space-y-1.5">
              <button type="button" onClick={sendMailCode} disabled={busy} className={`w-full rounded-xl border py-2 text-[12px] font-semibold ${isDark ? 'border-white/15' : 'border-slate-300'}`}>Отправить код на {recoverEmail}</button>
              <input required inputMode="numeric" value={mailCode} onChange={(e) => setMailCode(e.target.value)} placeholder="Код из письма" className={`${field} text-center font-mono tracking-[.3em]`} />
            </div>}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div><label className={label}>Новый пароль</label>{passwordInput(password, setPassword, 'От 6 символов', 'new-password')}</div>
            <div><label className={label}>Повторите</label>{passwordInput(password2, setPassword2, 'Ещё раз', 'new-password')}</div>
          </div>
          {submit('Сменить пароль и войти', <KeyRound size={15} />)}
          <p className={hint}>После смены пароля все остальные устройства выйдут из аккаунта. Чтобы открыть зашифрованные карты, один раз понадобится прежний пароль или фраза из 24 слов.</p>
        </form>}
      </div>}

      {info && <div className="rounded-xl bg-emerald-500/15 px-3 py-2 text-[11.5px] text-emerald-300">{info}</div>}
      {error && <div className="rounded-xl bg-rose-500/15 px-3 py-2 text-[11.5px] text-rose-300" role="alert">{error}</div>}
    </div>
  );
}
