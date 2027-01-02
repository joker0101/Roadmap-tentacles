'use client';

import { logEvent } from './app-log';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Crown, Eye, EyeOff, LoaderCircle, LogIn, Mail, QrCode, ShieldQuestion, UserPlus } from 'lucide-react';
import type { Directory, InviteRole } from '../protocol';
import { api, sendJson } from './api';
import { requestEmailConfirmation } from './EmailConfirmationHost';
import { adoptPrivateKey, afterLogin, linkWord } from './keyring';
import { HelpPanel } from './HelpPanel';
import { QrRequest } from './QrRequest';
import type { PollResult } from './login-request';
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
  /** Открыто по ссылке из письма с кодом: сразу показываем поле для кода. */
  recoverLogin?: string;
  onDone: (result: AuthResult) => void;
}

/**
 * One clear place to sign in:
 *  • friend with an invitation → create an account (name, login, password, secret word) or sign in;
 *  • returning user on another browser → login + password;
 *  • server owner → the code printed in the start.bat console;
 *  • forgot password → secret word (or e-mail code when the owner configured SMTP).
 */
export function AuthPanel({ inviteToken, inviteInfo, accent = '#818cf8', isDark = true, initialTab, recoverLogin, onDone }: Props) {
  const [tab, setTab] = useState<Tab>(recoverLogin !== undefined ? 'forgot' : initialTab ?? (inviteToken ? 'register' : 'login'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [show, setShow] = useState(false);
  const [emailRecovery, setEmailRecovery] = useState(false);
  const [ownerCodeEnabled, setOwnerCodeEnabled] = useState(true);

  const [login, setLogin] = useState(recoverLogin ?? '');
  const [byDevice, setByDevice] = useState(false);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [question, setQuestion] = useState(QUESTIONS[0]);
  const [customQuestion, setCustomQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [email, setEmail] = useState('');
  const [ownerCode, setOwnerCode] = useState('');
  const [ownerRegister, setOwnerRegister] = useState(false);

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
  const finish = async (result: AuthResult, confirmationEmail?: string, usedPassword?: string, word?: string) => {
    // Пароль известен только сейчас: им открываются (или создаются) ключи шифрования на этом устройстве.
    if (usedPassword) await afterLogin(usedPassword).catch(() => {});
    // Секретное слово тоже должно открывать данные: связываем его с ключом сразу.
    if (word) await linkWord(word).catch(() => {});
    await claimInviteKey();
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
    onDone(result);
    if (confirmationEmail) requestEmailConfirmation(confirmationEmail);
    if (result.needsPassword) setTimeout(() => window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: 'security' } })), 300);
  };

  const submitLogin = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    logEvent('info', 'app', 'login');
    logEvent('info', 'app', 'login');
    await finish(await api<AuthResult>('auth/login', sendJson('POST', { login, password, inviteToken: inviteToken || undefined })), undefined, password);
  }); };

  const submitRegister = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    if (password !== password2) throw new Error('Пароли не совпадают.');
    const q = question === 'Свой вопрос…' ? customQuestion.trim() || 'Секретное слово' : question;
    const result = await api<AuthResult>('auth/register', sendJson('POST', {
      login, name: name.trim() || login, password, secretQuestion: q, secretAnswer: answer,
      email: email.trim() || undefined, inviteToken: inviteToken || undefined, ownerCode: ownerRegister ? ownerCode : undefined,
    }));
    await finish(result, email.trim(), password, answer);
  }); };

  const submitOwner = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const res = await api<AuthResult & { needsRegistration?: boolean }>('auth/owner', sendJson('POST', { code: ownerCode.trim() }));
    if (res.needsRegistration) { setOwnerRegister(true); setTab('register'); setInfo('Код верный. На сервере ещё нет аккаунтов — создайте аккаунт владельца.'); return; }
    await finish(res);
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
          <button type="button" className={ghost} style={{ color: accent }} onClick={() => { setTab('forgot'); setError(''); }}>Не могу войти</button>
          {!inviteToken && <span className={hint}>Нет аккаунта? Попросите у владельца ссылку-приглашение.</span>}
        </div>
        <button type="button" data-testid="login-by-device" onClick={() => setByDevice((v) => !v)} className={`flex w-full items-center justify-center gap-1.5 rounded-xl border py-2 text-[12px] font-semibold ${isDark ? 'border-white/15 hover:bg-white/5' : 'border-slate-300 hover:bg-slate-50'}`}><QrCode size={14} />Войти с другого устройства</button>
      </form>}
      {tab === 'login' && byDevice && <QrRequest<PollResult & AuthResult> purpose="login" login={login} onApproved={async (r, key) => { if (key) await adoptPrivateKey(key).catch(() => {}); await finish(r); }} />}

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
          <p className={hint}>Регистр букв не важен. Запомните слово: оно вернёт и пароль, и зашифрованные данные. На сервере хранится только его хэш.</p>
        </div>
        <div><label className={`${label} flex items-center gap-1`}><Mail size={12} />Эл. почта <span className="font-normal opacity-60">(необязательно)</span></label>
          <input type="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@mail.ru" autoComplete="email" className={field} />
          <p className={hint}>{emailRecovery ? 'На неё придёт код, если вы забудете пароль.' : 'Пригодится для восстановления, когда владелец сервера включит отправку писем.'}</p></div>
        {submit(inviteToken ? 'Создать аккаунт и открыть карту' : 'Создать аккаунт', <UserPlus size={15} />)}
        <p className={hint}>Пароль, секретное слово и почта хранятся в зашифрованном виде.</p>
      </form>}

      {tab === 'forgot' && <HelpPanel login={login} setLogin={setLogin} emailRecovery={emailRecovery} accent={accent} isDark={isDark} startWithCode={recoverLogin !== undefined} onBack={() => setTab('login')} onDone={(result, used, word) => finish(result, undefined, used, word)} />}

      {info && <div className="rounded-xl bg-emerald-500/15 px-3 py-2 text-[11.5px] text-emerald-300">{info}</div>}
      {error && <div className="rounded-xl bg-rose-500/15 px-3 py-2 text-[11.5px] text-rose-300" role="alert">{error}</div>}
    </div>
  );
}
