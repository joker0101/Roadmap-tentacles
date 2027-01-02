'use client';

import { logEvent } from './app-log';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BackupsTab, JournalTab, LogTab } from './SafetyTabs';
import { EncryptionTab } from './EncryptionTab';
import { afterLogin, forgetKeysOnDevice, linkWord, loadKeys, openTicketText, wrapForNewPassword, wrapWithWord } from './keyring';
import { ApproveDevice } from './ApproveDevice';
import { clearSyncedMaps } from './account-sync';
import { AlertTriangle, Check, Copy, Crown, Database, History, ImagePlus, LifeBuoy, LoaderCircle, Lock, LogOut, Mail, Monitor, Network, PencilLine, QrCode, RefreshCw, Send, ShieldCheck, Smartphone, Trash2, User, X } from 'lucide-react';
import QRCode from 'qrcode';
import { AVATAR_LIBRARY, AVATAR_MASCOTS, MAIL_STATUS_LABEL, MAIL_TYPE_LABEL, type AccountInfo, type Directory, type ProjectSummary, type MailLogEntry, type MailStatus, type SupportTicket } from '../protocol';
import { ThisDevice } from './ThisDevice';
import { api, copyText, RequestFailure, sendJson } from './api';
import { AuthPanel } from './AuthPanel';
import { askRename, confirmAction } from './Confirm';
import { mapBadge } from '../map-status';
import { Avatar } from './Avatar';
import { requestEmailConfirmation } from './EmailConfirmationHost';
import { SurveysAdmin, openSurvey } from './SurveyModal';

type Tab = 'profile' | 'security' | 'devices' | 'mail' | 'support' | 'journal' | 'backups' | 'encryption' | 'maps' | 'log';
interface Device { id: string; name: string; createdAt: string; lastSeenAt: string; current: boolean }
const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const ACCENT = '#818cf8';

/** Opens the cabinet from anywhere: window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: 'devices' } })) */
export function openAccount(tab?: Tab) {
  window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab } }));
}

export function AccountCabinet() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('profile');
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setAccount(await api<AccountInfo>('account')); setSignedOut(false); }
    catch (e) { if (e instanceof RequestFailure && e.status === 401) { setAccount(null); setSignedOut(true); } else setError(e instanceof Error ? e.message : 'Ошибка'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const wanted = (event as CustomEvent<{ tab?: Tab }>).detail?.tab;
      setTab(wanted ?? 'profile'); setError(''); setNote(''); setOpen(true); void load();
    };
    const onAuth = () => { if (open) void load(); };
    window.addEventListener('tentacles:open-account', onOpen);
    window.addEventListener('tentacles:auth-changed', onAuth);
    return () => { window.removeEventListener('tentacles:open-account', onOpen); window.removeEventListener('tentacles:auth-changed', onAuth); };
  }, [load, open]);

  // Ссылка из письма «Это были вы?» открывает кабинет сразу на нужной вкладке (…/#account=security).
  useEffect(() => {
    const match = /account=([a-z]+)/.exec(window.location.hash);
    if (!match) return;
    window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: match[1] as Tab } }));
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const run = useCallback(async (action: () => Promise<void>) => {
    setError(''); setNote('');
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось выполнить действие.'); }
  }, []);
  const changed = (next: AccountInfo, message: string) => {
    setAccount(next); setNote(message);
    window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
  };

  if (!open || typeof document === 'undefined') return null;

  const tabs: { id: Tab; title: string; icon: ReactNode }[] = [
    { id: 'profile', title: 'Профиль', icon: <User size={14} /> },
    { id: 'maps', title: 'Мои карты', icon: <Network size={14} /> },
    { id: 'security', title: 'Вход и пароль', icon: <ShieldCheck size={14} /> },
    { id: 'encryption', title: 'Шифрование', icon: <Lock size={14} /> },
    { id: 'devices', title: 'Устройства', icon: <Smartphone size={14} /> },
    { id: 'mail', title: 'Почта', icon: <Mail size={14} /> },
    { id: 'support', title: 'Поддержка', icon: <LifeBuoy size={14} /> },
    { id: 'journal', title: 'Журнал безопасности', icon: <History size={14} /> },
    ...(account?.isAdmin ? [{ id: 'backups' as Tab, title: 'Бэкапы', icon: <Database size={14} /> }, { id: 'log' as Tab, title: 'Log', icon: <History size={14} /> }] : []),
  ];

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-[2vw] sm:p-4" role="dialog" aria-modal="true" aria-label="Личный кабинет" onPointerDown={(e) => e.stopPropagation()}>
      <div className="animate-fade-in absolute inset-0 bg-black/65 backdrop-blur-[3px]" onClick={() => setOpen(false)} />
      <div className={`animate-pop-in relative z-10 flex max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-indigo-400/35 bg-[#0f1a2c] text-slate-100 shadow-2xl ${account ? 'h-[min(860px,92vh)] w-[min(960px,96vw)]' : 'w-[min(480px,96vw)]'}`}>
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          {account ? <Avatar id={account.id} name={account.name} color={account.color} avatar={account.avatar} size={38} ring="rgba(129,140,248,.5)" /> : <User size={20} className="text-indigo-300" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 truncate text-sm font-bold">{account ? account.name : 'Вход в ТЕНТАКЛИ'}{account?.isAdmin && <span className="flex items-center gap-0.5 rounded-full bg-amber-400/20 px-1.5 py-px text-[9px] font-bold text-amber-300"><Crown size={9} />владелец</span>}</div>
            <div className="truncate text-[11px] text-slate-400">{account ? (account.login ? `Логин: ${account.login}` : 'Логин ещё не задан') : 'Войдите или создайте аккаунт'}</div>
          </div>
          <button type="button" aria-label="Закрыть" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"><X size={16} /></button>
        </div>

        {loading && !account && !signedOut && <div className="flex items-center gap-2 p-6 text-sm text-slate-300"><LoaderCircle size={16} className="animate-spin" />Загружаем…</div>}

        {signedOut && <div className="thin-scroll overflow-y-auto p-4 sm:p-5">
          <AuthPanel accent={ACCENT} onDone={() => { void load(); }} />
        </div>}

        {account && <>
          <div role="tablist" aria-label="Разделы кабинета" data-testid="cabinet-tabs" className="thin-scroll flex shrink-0 snap-x gap-1 overflow-x-auto border-b border-white/10 px-3 py-2 md:flex-wrap md:overflow-x-visible">
            {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} ref={(el) => { if (el && tab === t.id) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }} onClick={() => { setTab(t.id); setError(''); setNote(''); }}
              className="flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors"
              style={{ background: tab === t.id ? 'rgba(129,140,248,.18)' : 'transparent', color: tab === t.id ? '#c7d2fe' : '#94a3b8' }}>{t.icon}{t.title}</button>)}
          </div>
          <div className="thin-scroll min-w-0 flex-1 overflow-y-auto p-4 sm:p-5">
            {!account.hasPassword && tab !== 'security' && (
              <button type="button" onClick={() => setTab('security')} className="mb-3 w-full rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-left text-[12px] text-amber-200">
                ⚠ Задайте логин и пароль — без них вы не сможете войти в этот аккаунт с другого браузера или телефона. Нажмите здесь.
              </button>
            )}
            {account.emailPendingMasked && tab !== 'security' && (
              <button type="button" onClick={() => setTab('security')} className="mb-3 w-full rounded-xl border border-indigo-400/40 bg-indigo-400/10 px-3 py-2 text-left text-[12px] text-indigo-200">
                ✉ Подтвердите почту: код отправлен на {account.emailPendingMasked}. Нажмите здесь, чтобы ввести код.
              </button>
            )}
            {tab === 'profile' && <ProfileTab account={account} run={run} changed={changed} />}
            {tab === 'security' && <SecurityTab account={account} run={run} changed={changed} />}
            {tab === 'encryption' && <EncryptionTab account={account} />}
            {tab === 'maps' && <MapsTab />}
            {tab === 'devices' && <DevicesTab run={run} />}
            {tab === 'mail' && <MailTab account={account} run={run} />}
            {tab === 'support' && <SupportTab account={account} run={run} />}
            {tab === 'journal' && <JournalTab />}
            {tab === 'backups' && account.isAdmin && <BackupsTab />}
            {tab === 'log' && account.isAdmin && <LogTab />}
            {note && <div className="mt-3 rounded-xl bg-emerald-500/15 px-3 py-2 text-[12px] text-emerald-300">{note}</div>}
            {error && <div className="mt-3 rounded-xl bg-rose-500/15 px-3 py-2 text-[12px] text-rose-300" role="alert">{error}</div>}
          </div>
        </>}
      </div>
    </div>,
    document.body,
  );
}

type Run = (action: () => Promise<void>) => Promise<void>;
type Changed = (next: AccountInfo, message: string) => void;
const field = 'w-full rounded-xl border border-white/12 bg-black/25 px-3 py-2 text-[13px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-400';
const caption = 'mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400';
const card = 'rounded-2xl border border-white/10 bg-white/[.03] p-3.5';
const primary = 'flex items-center justify-center gap-1.5 rounded-xl bg-indigo-400 px-4 py-2 text-[12.5px] font-bold text-slate-950 transition-opacity hover:bg-indigo-300 disabled:opacity-50';
const secondary = 'flex items-center justify-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-[12px] font-semibold hover:bg-white/5 disabled:opacity-50';

function ProfileTab({ account, run, changed }: { account: AccountInfo; run: Run; changed: Changed }) {
  const [name, setName] = useState(account.name);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pick = (avatar: string | null) => run(async () => changed(await api<AccountInfo>('account', sendJson('PATCH', { avatar })), 'Аватарка обновлена.'));
  const upload = (file: File) => run(async () => {
    setBusy(true);
    try { changed(await api<AccountInfo>('account/avatar', { method: 'POST', body: file }), 'Ваша картинка установлена.'); } finally { setBusy(false); }
  });
  return <div className="space-y-4">
    <div className={card}>
      <div className={caption}>Аватарка</div>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-2">
          <Avatar id={account.id} name={account.name} color={account.color} avatar={account.avatar} size={96} ring="rgba(129,140,248,.6)" />
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
          <button type="button" className={secondary} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? <LoaderCircle size={13} className="animate-spin" /> : <ImagePlus size={13} />}Своя картинка</button>
          <button type="button" className="text-[11px] text-slate-400 hover:text-slate-200" onClick={() => { void pick(null); }}>Только инициалы</button>
        </div>
        <div className="flex-1 space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Нарисованные маскоты</div>
          <div className="grid grid-cols-6 gap-2 sm:grid-cols-8 lg:grid-cols-12">
            {AVATAR_MASCOTS.map((m) => <button key={m.id} type="button" onClick={() => { void pick(`mascot:${m.id}`); }} aria-label={`Маскот ${m.id}`}
              className="rounded-full transition-transform hover:scale-110" style={{ boxShadow: account.avatar === `mascot:${m.id}` ? '0 0 0 2px #c7d2fe' : undefined }}>
              <Avatar name={account.name} avatar={`mascot:${m.id}`} size={40} />
            </button>)}
          </div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Значки</div>
          <div className="grid grid-cols-8 gap-2 sm:grid-cols-10 lg:grid-cols-14">
            {AVATAR_LIBRARY.map((a) => <button key={a.id} type="button" onClick={() => { void pick(`lib:${a.id}`); }} aria-label={`Аватар ${a.emoji}`}
              className="rounded-full transition-transform hover:scale-110" style={{ boxShadow: account.avatar === `lib:${a.id}` ? '0 0 0 2px #c7d2fe' : undefined }}>
              <Avatar name={account.name} avatar={`lib:${a.id}`} size={40} />
            </button>)}
          </div>
        </div>
      </div>
      <p className="mt-2 text-[10.5px] text-slate-500">PNG, JPEG, WEBP или GIF до 2 МБ. Аватарку видят участники ваших карт и чата.</p>
    </div>
    <form className={card} onSubmit={(e) => { e.preventDefault(); void run(async () => changed(await api<AccountInfo>('account', sendJson('PATCH', { name })), 'Имя сохранено.')); }}>
      <div className={caption}>Имя, которое видят друзья</div>
      <div className="flex gap-2"><input className={field} maxLength={60} required value={name} onChange={(e) => setName(e.target.value)} /><button className={primary}>Сохранить</button></div>
      <p className="mt-1.5 text-[10.5px] text-slate-500">Имя — не логин. Логин нужен только для входа и меняется во вкладке «Вход и пароль».</p>
    </form>
    <div className={card}>
      <div className={caption}>Письма из чата на почту</div>
      <p className="text-[11.5px] leading-relaxed text-slate-400">
        {account.emailMasked
          ? <>Если вам написали <b>@{account.name.split(/\s+/u)[0]}</b> в чате, а вы не в сети — письмо придёт на <b>{account.emailMasked}</b>.</>
          : <>Чтобы получать письма, привяжите почту во вкладке «Вход и пароль».</>}
      </p>
      <button type="button" className={`${primary} mt-2`} disabled={!account.emailMasked}
        onClick={() => { void run(async () => changed(await api<AccountInfo>('account', sendJson('PATCH', { emailNotify: !account.emailNotify })), account.emailNotify ? 'Письма из чата выключены.' : 'Письма из чата включены.')); }}>
        {account.emailNotify ? 'Выключить письма из чата' : 'Включить письма из чата'}
      </button>
      <p className="mt-1.5 text-[10px] text-slate-500">Письмо не отправляется, если вы в сети, и не чаще одного раза в 10 минут на человека.</p>
    </div>
  </div>;
}

function SecurityTab({ account, run, changed }: { account: AccountInfo; run: Run; changed: Changed }) {
  const [login, setLogin] = useState(account.login ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [next2, setNext2] = useState('');
  const [question, setQuestion] = useState(account.secretQuestion ?? 'Кличка первого питомца');
  const [answer, setAnswer] = useState('');
  const [email, setEmail] = useState('');
  const [confirm, setConfirm] = useState('');
  const submit = (fn: () => Promise<void>) => (e: FormEvent) => { e.preventDefault(); void run(fn); };
  const pw = (v: string, set: (s: string) => void, ph: string, auto = 'current-password') => <input type="password" className={field} value={v} onChange={(e) => set(e.target.value)} placeholder={ph} autoComplete={auto} />;
  const [mailCode, setMailCode] = useState('');
  const confirmMail = () => run(async () => {
    changed(await api<AccountInfo>('account/email-confirm', sendJson('POST', { code: mailCode.trim() })), 'Почта подтверждена. Мы отправили письмо «Почта подключена».');
    setMailCode('');
  });
  const resendMail = () => run(async () => {
    changed(await api<AccountInfo>('account/email-resend', { method: 'POST' }), 'Код отправлен ещё раз. Проверьте почту и папку «Спам».');
  });

  if (!account.hasPassword) {
    return <form className={`${card} space-y-2.5`} onSubmit={submit(async () => {
      if (next !== next2) throw new Error('Пароли не совпадают.');
      changed(await api<AccountInfo>('account/credentials', sendJson('POST', { login, password: next, secretQuestion: question, secretAnswer: answer })), 'Готово! Теперь входите на любом устройстве по логину и паролю.');
      await afterLogin(next).catch(() => {});
      await linkWord(answer).catch(() => {});
      window.dispatchEvent(new CustomEvent('tentacles:keys-unlocked'));
      setNext(''); setNext2(''); setAnswer('');
    })}>
      <div className={caption}>Задайте логин и пароль</div>
      <p className="text-[12px] leading-relaxed text-slate-300">Этот аккаунт создан по старой схеме — без пароля. Придумайте логин и пароль, тогда вы сможете войти в него из другого браузера, на телефоне или после очистки браузера.</p>
      <input className={field} required value={login} onChange={(e) => setLogin(e.target.value.replace(/\s/g, ''))} placeholder="Логин (без пробелов)" autoCapitalize="none" autoComplete="username" />
      <div className="grid gap-2 sm:grid-cols-2">{pw(next, setNext, 'Пароль (от 6 символов)', 'new-password')}{pw(next2, setNext2, 'Повторите пароль', 'new-password')}</div>
      <input className={field} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Секретный вопрос" />
      <input className={field} required value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Секретное слово (ответ) — для восстановления пароля" />
      <button className={primary}>Сохранить логин и пароль</button>
    </form>;
  }

  return <div className="space-y-4">
    <form className={`${card} space-y-2`} onSubmit={submit(async () => {
      if (next !== next2) throw new Error('Новые пароли не совпадают.');
      changed(await api<AccountInfo>('account/password', sendJson('POST', { current: current || undefined, next, wrap: await wrapForNewPassword(next) })), 'Пароль изменён. Остальные устройства вышли из аккаунта.');
      setCurrent(''); setNext(''); setNext2('');
    })}>
      <div className={caption}>Сменить пароль</div>
      {pw(current, setCurrent, 'Текущий пароль (можно не вводить: вы уже вошли)')}
      <p className="text-[11px] text-slate-400">Без текущего пароля мы предупредим вас письмом и уведомлением.</p>
      <div className="grid gap-2 sm:grid-cols-2">{pw(next, setNext, 'Новый пароль', 'new-password')}{pw(next2, setNext2, 'Повторите новый', 'new-password')}</div>
      <button className={primary}>Сменить пароль</button>
    </form>

    <form className={`${card} space-y-2`} onSubmit={submit(async () => {
      changed(await api<AccountInfo>('account/secret', sendJson('POST', { password: confirm, question, answer, wordWrap: await wrapWithWord(answer) })), 'Секретное слово обновлено. Оно вернёт и пароль, и зашифрованные данные.');
      setAnswer(''); setConfirm('');
    })}>
      <div className={caption}>Секретное слово (резерв, если нет доступа к почте)</div>
      <p className="text-[11px] text-slate-400">{account.hasSecret ? `Сейчас задан вопрос: «${account.secretQuestion}»` : 'Секретное слово ещё не задано.'}</p>
      <input className={field} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Вопрос-подсказка" />
      <input className={field} required value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Новое секретное слово" />
      {pw(confirm, setConfirm, 'Текущий пароль для подтверждения')}
      <button className={primary}>Сохранить секретное слово</button>
    </form>

    <form className={`${card} space-y-2`} onSubmit={submit(async () => {
      const pendingEmail = email.trim();
      const updated = await api<AccountInfo>('account/email', sendJson('POST', { password: confirm || undefined, email: pendingEmail || null }));
      changed(updated, pendingEmail ? 'Код отправлен на почту. Подтвердите адрес.' : 'Почта отвязана.');
      if (pendingEmail) requestEmailConfirmation(pendingEmail);
      setEmail(''); setConfirm('');
    })}>
      <div className={caption}>Электронная почта для восстановления</div>
      <p className="text-[11px] text-slate-400">{account.emailMasked ? `Привязана: ${account.emailMasked}` : 'Почта не привязана.'} {account.emailRecovery ? '' : 'Отправку писем владелец сервера пока не настроил — используйте секретное слово.'}</p>
      <input type="email" className={field} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Новый адрес (пусто — отвязать)" />
      {pw(confirm, setConfirm, 'Текущий пароль (необязательно)')}
      <p className="text-[11px] text-slate-400">Пароль можно не вводить: вы уже вошли. Прежняя почта работает, пока вы не подтвердите новую. На прежнюю придёт письмо, по которому смену можно отменить 48 часов.</p>
      <button className={primary}>Сохранить почту</button>
      {account.emailPendingMasked && <div className="space-y-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3">
        <div className="text-[12px] leading-relaxed text-amber-200">Мы отправили код на <b>{account.emailPendingMasked}</b>. Введите его, чтобы подтвердить почту — до этого адрес для восстановления не используется.</div>
        <input className={`${field} text-center font-mono tracking-[.3em]`} inputMode="numeric" maxLength={6} value={mailCode} onChange={(e) => setMailCode(e.target.value.replace(/\D/g, ''))} placeholder="6-значный код" />
        <div className="flex gap-2"><button type="button" className={primary} disabled={mailCode.length < 6} onClick={() => { void confirmMail(); }}>Подтвердить</button><button type="button" className={secondary} onClick={() => { void resendMail(); }}>Отправить код снова</button></div>
      </div>}
      {account.emailMasked && <button type="button" className={secondary} onClick={() => { void run(async () => { await api('account/email-test', { method: 'POST' }); }); }}>Отправить тестовое письмо на {account.emailMasked}</button>}
      <p className="text-[10.5px] text-slate-500">При регистрации и привязке почты сервер отправляет письмо «Ваша почта подключена». Если письма не приходят — владелец сервера должен настроить SMTP (см. README, раздел «Почта»).</p>
    </form>

    <form className={`${card} space-y-2`} onSubmit={submit(async () => {
      changed(await api<AccountInfo>('account/login', sendJson('POST', { password: confirm, login })), 'Логин изменён.');
      setConfirm('');
    })}>
      <div className={caption}>Логин для входа</div>
      <input className={field} required value={login} onChange={(e) => setLogin(e.target.value.replace(/\s/g, ''))} autoCapitalize="none" />
      {pw(confirm, setConfirm, 'Текущий пароль для подтверждения')}
      <button className={secondary}>Сменить логин</button>
    </form>
    <p className="text-[10.5px] text-slate-500">Пароль и секретное слово хранятся только в виде необратимого хэша (scrypt), почта — в зашифрованном виде (AES-256-GCM). В интерфейсе владельца их не видно.</p>
  </div>;
}

function DevicesTab({ run }: { run: Run }) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [qr, setQr] = useState<{ url: string; image: string; expiresAt: string; local: boolean } | null>(null);
  const [left, setLeft] = useState(0);
  const [joined, setJoined] = useState(false);
  const [copied, setCopied] = useState(false);
  const baseline = useRef(0);
  const [code, setCode] = useState('');
  const [approving, setApproving] = useState('');

  const load = useCallback(async () => {
    const res = await api<{ devices: Device[] }>('devices');
    setDevices(res.devices);
    return res.devices;
  }, []);
  useEffect(() => { void run(async () => { await load(); }); }, [load, run]);

  useEffect(() => {
    if (!qr) return;
    const timer = setInterval(() => {
      const sec = Math.max(0, Math.round((Date.parse(qr.expiresAt) - Date.now()) / 1000));
      setLeft(sec);
      if (sec === 0) setQr(null);
    }, 1000);
    const poll = setInterval(() => {
      void load().then((list) => { if (list.length > baseline.current) { setJoined(true); setQr(null); } }).catch(() => {});
    }, 3000);
    return () => { clearInterval(timer); clearInterval(poll); };
  }, [qr, load]);

  const makeQr = () => run(async () => {
    const list = await load();
    baseline.current = list.length;
    setJoined(false); setCopied(false);
    const res = await api<{ url: string; expiresAt: string; local: boolean }>('devices/qr', sendJson('POST', {}));
    const image = await QRCode.toDataURL(res.url, { errorCorrectionLevel: 'H', margin: 1, width: 560, color: { dark: '#0b1420', light: '#ffffff' } });
    setQr({ ...res, image });
    setLeft(Math.round((Date.parse(res.expiresAt) - Date.now()) / 1000));
  });

  return <div className="space-y-4">
    <ThisDevice />
    <div className={card}>
      <div className={caption}>Добавить телефон или планшет</div>
      {!qr ? <>
        <ol className="mb-3 list-decimal space-y-1 pl-4 text-[12px] text-slate-300">
          <li>Нажмите «Показать QR-код».</li>
          <li>Наведите камеру телефона на код и откройте ссылку.</li>
          <li>Откроется ТЕНТАКЛИ — сразу в вашем аккаунте, без ввода пароля.</li>
        </ol>
        <button type="button" className={primary} onClick={() => { void makeQr(); }}><QrCode size={15} />Показать QR-код</button>
        {joined && <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-2 text-[12px] text-emerald-300"><Check size={14} />Новое устройство подключено!</div>}
        <p className="mt-2 text-[10.5px] text-slate-500">Или просто войдите на телефоне по логину и паролю.</p>
      </> : <div className="flex flex-col items-center gap-3">
        <div className="rounded-[28px] p-[3px]" style={{ background: 'linear-gradient(135deg,#67e8f9,#818cf8 55%,#c084fc)' }}>
          <div className="relative rounded-[25px] bg-white p-3">
            <img src={qr.image} alt="QR-код для входа с телефона" className="h-60 w-60 sm:h-64 sm:w-64" />
            <div className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl bg-white p-1 shadow-md">
              <img src="/icons/tentacles-logo.svg" alt="" className="h-full w-full rounded-xl" />
            </div>
          </div>
        </div>
        <div className="text-[12px] text-slate-300">Код одноразовый · действует ещё <b className="font-mono">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b></div>
        {qr.local && <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[11.5px] text-amber-200">
          Ссылка ведёт на <b>localhost</b> — с телефона она не откроется. Дождитесь, пока запустится внешний туннель (адрес *.trycloudflare.com в окне «Друзья»), откройте ТЕНТАКЛИ по этому адресу и создайте QR снова. Либо подключите телефон к той же сети и задайте HOST_BIND/BOARD_PUBLIC_URL.
        </div>}
        <div className="flex w-full gap-2">
          <input readOnly value={qr.url} className={`${field} text-[11px]`} onFocus={(e) => e.target.select()} />
          <button type="button" className={secondary} onClick={() => { void copyText(qr.url).then(() => setCopied(true)); }}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>
        </div>
        <button type="button" className="text-[11px] text-slate-400 hover:text-slate-200" onClick={() => setQr(null)}>Отмена</button>
      </div>}
    </div>

    <div className={card}>
      <div className={caption}>Пустить другое устройство</div>
      {approving ? <ApproveDevice by={{ code: approving }} onClose={() => { setApproving(''); setCode(''); void run(async () => { await load(); }); }} /> : <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setApproving(code.trim()); }}>
        <p className="text-[12px] leading-relaxed text-slate-300">На новом устройстве нажмите «Войти» → «Войти с другого устройства». Наведите на QR камеру телефона, где вы вошли, или введите код здесь.</p>
        <div className="flex gap-2"><input required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX" maxLength={12} autoCapitalize="characters" autoComplete="off" className={`${field} font-mono`} /><button className={primary}>Проверить</button></div>
      </form>}
    </div>

    <div className={card}>
      <div className="mb-2 flex items-center justify-between"><div className={caption + ' mb-0'}>Где вы вошли</div>
        <button type="button" className="text-slate-400 hover:text-white" aria-label="Обновить" onClick={() => { void run(async () => { await load(); }); }}><RefreshCw size={13} /></button></div>
      <div className="space-y-1.5">
        {devices.map((d) => <div key={d.id} className="flex items-center gap-2.5 rounded-xl border border-white/8 px-3 py-2 text-[12px]">
          {/Телефон|Планшет/.test(d.name) ? <Smartphone size={15} className="text-indigo-300" /> : <Monitor size={15} className="text-indigo-300" />}
          <div className="min-w-0 flex-1"><div className="truncate font-semibold">{d.name}{d.current && <span className="ml-1.5 text-[10px] text-emerald-400">· это устройство</span>}</div>
            <div className="text-[10.5px] text-slate-500">Вход: {when(d.createdAt)} · активность: {when(d.lastSeenAt)}</div></div>
          {!d.current && <button type="button" title="Отключить устройство" className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/15"
            onClick={() => { void (async () => { if (!(await confirmAction({ text: `Отключить «${d.name}»? Там придётся войти заново.`, confirmText: 'Отключить', danger: true }))) return; await run(async () => { await api(`devices/${d.id}`, { method: 'DELETE' }); await load(); }); })(); }}><Trash2 size={14} /></button>}
        </div>)}
      </div>
    </div>
    <button type="button" className={`${secondary} w-full text-rose-300`} onClick={() => { logEvent('info', 'app', 'logout'); void (async () => { if (!(await confirmAction({ text: 'Выйти из аккаунта на этом устройстве? Ключи и копии карт с сервера будут убраны из браузера. Карты, которые не успели сохраниться на сервере, появятся снова после входа в этот аккаунт.', confirmText: 'Выйти' }))) return; await run(async () => { await new Promise<void>((done) => { window.dispatchEvent(new CustomEvent('tentacles:sync-now', { detail: { done } })); setTimeout(done, 15_000); }); await clearSyncedMaps(); await api('auth/logout', { method: 'POST' }); await forgetKeysOnDevice(); try { sessionStorage.removeItem('tentacles_editor_session'); } catch { /* недоступно */ } window.location.reload(); }); })(); }}>
      <LogOut size={14} />Выйти на этом устройстве
    </button>
  </div>;
}

function MapsTab() {
  const [maps, setMaps] = useState<ProjectSummary[] | null>(null);
  useEffect(() => {
    const load = () => { void api<Directory>('directory').then((d) => setMaps(d.projects), () => {}); };
    load();
    window.addEventListener('tentacles:maps-changed', load);
    return () => window.removeEventListener('tentacles:maps-changed', load);
  }, []);
  return <div className="space-y-2" data-testid="cabinet-maps">
    <p className="text-[12px] text-slate-400">Название карты и её центр меняются вместе, на всех устройствах.</p>
    {maps?.map((m) => <div key={m.id} className="flex items-center gap-2 rounded-xl border border-white/8 px-3 py-2 text-[12.5px]">
      <span className="min-w-0 flex-1 truncate font-semibold">{m.title}</span><span className="text-[10px] font-bold text-indigo-300">{mapBadge(m)}</span>
      {m.role !== 'viewer' && <button type="button" aria-label={`Переименовать карту ${m.title}`} title="Переименовать" className="rounded-lg p-1.5 text-indigo-300 hover:bg-white/10" onClick={() => { void askRename(m.id, m.title); }}><PencilLine size={14} /></button>}
    </div>)}
    {maps && !maps.length && <p className="text-[12.5px] text-slate-400">Карт пока нет.</p>}
  </div>;
}

function MailTab({ account, run }: { account: AccountInfo; run: Run }) {
  const [mails, setMails] = useState<MailLogEntry[]>([]);
  const [localNote, setLocalNote] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api<{ mail: MailLogEntry[] }>('account/mail');
      setMails(res.mail ?? []);
    } catch { /* офлайн — просто не обновляем журнал */ }
  }, []);

  useEffect(() => {
    void load();
    // Журнал обновляется сам: письмо уходит из очереди через несколько секунд.
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 3000);
    return () => clearInterval(timer);
  }, [load]);

  const sendTest = () => run(async () => {
    if (!account.emailMasked) throw new Error('Сначала привяжите почту во вкладке «Вход и пароль».');
    await api('account/email-test', { method: 'POST' });
    setLocalNote('Тестовое письмо поставлено в очередь — статус появится ниже.');
    void load();
  });

  const retry = (id: string) => run(async () => {
    await api(`account/mail-retry/${id}`, { method: 'POST' });
    setLocalNote('Письмо поставлено в очередь на повторную отправку.');
    void load();
  });

  const badge = (status: MailStatus) =>
    status === 'sent' ? 'bg-emerald-400/15 text-emerald-300'
      : status === 'failed' ? 'bg-rose-400/15 text-rose-300'
        : 'bg-amber-400/15 text-amber-300';

  return <div className="space-y-4">
    {!account.emailRecovery && (
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2.5 text-[12px] leading-relaxed text-amber-200">
        <AlertTriangle size={15} className="mt-0.5 shrink-0" />
        <span>Отправка писем не настроена. Владелец сервера должен заполнить <b>SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM</b> в файле <b>.env.docker</b> и перезапустить сервер (<b>stop.bat</b> → <b>start.bat</b>). До этого письма не отправляются, приложение работает.</span>
      </div>
    )}

    <div className={card}>
      <div className="flex items-center justify-between gap-2">
        <div className={caption + ' mb-0'}>История писем · последние {mails.length || 0}</div>
        <button type="button" onClick={() => { void load(); }} aria-label="Обновить журнал" className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white">
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="mt-2 space-y-1.5">
        {mails.map((m) => (
          <div key={m.id} className="rounded-xl border border-white/10 bg-white/[.02] px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]">
              <span className={`shrink-0 rounded-full px-2 py-px text-[10px] font-bold ${badge(m.status)}`}>{MAIL_STATUS_LABEL[m.status]}</span>
              <span className="min-w-0 flex-1 truncate font-semibold text-slate-200">{MAIL_TYPE_LABEL[m.type]}</span>
              <span className="shrink-0 text-[10px] text-slate-500">{when(m.sentAt ?? m.createdAt)}</span>
            </div>
            <div className="mt-0.5 truncate text-[10.5px] text-slate-500" title={m.to}>Кому: {m.to}</div>
            <div className="truncate text-[10.5px] text-slate-400" title={m.subject}>{m.subject}</div>
            {m.status === 'failed' && (
              <div className="mt-1 rounded-lg bg-rose-500/10 px-2 py-1.5 text-[10.5px] leading-relaxed text-rose-300">
                <div className="break-words">{m.lastError || 'Ошибка отправки без описания.'}</div>
                <button type="button" onClick={() => retry(m.id)} className="mt-1.5 rounded-lg border border-rose-400/40 px-2 py-1 text-[10.5px] font-bold text-rose-200 hover:bg-rose-500/15">
                  Повторить
                </button>
              </div>
            )}
            {m.status === 'queued' && <div className="mt-1 text-[10.5px] text-amber-300/80">Попытка {m.attempts + 1} из 3 — отправим автоматически.</div>}
          </div>
        ))}
        {!mails.length && <p className="py-3 text-center text-[11.5px] text-slate-500">Писем пока нет. Отправьте тестовое письмо ниже.</p>}
      </div>

      <div className="mt-3 border-t border-white/10 pt-3">
        <button type="button" className={primary} disabled={!account.emailMasked} onClick={sendTest}>
          <Send size={14} />Отправить тестовое письмо на {account.emailMasked ?? '—'}
        </button>
        <p className="mt-1.5 text-[10.5px] text-slate-500">
          Письма уходят в фоне: при сбое сервер повторяет отправку 3 раза (10 с → 30 с → 2 мин), затем статус «ошибка».
          Недоставленные письма переживают перезапуск сервера.
        </p>
        {localNote && <div className="mt-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-[12px] text-emerald-300">{localNote}</div>}
      </div>
    </div>
  </div>;
}

function SupportTab({ account, run }: { account: AccountInfo; run: Run }) {
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [data, setData] = useState<{ isAdmin: boolean; mine: SupportTicket[]; inbox: SupportTicket[] } | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [view, setView] = useState<'mine' | 'inbox' | 'surveys'>(account.isAdmin ? 'inbox' : 'mine');
  const load = useCallback(async () => {
    const res = await api<{ isAdmin: boolean; mine: SupportTicket[]; inbox: SupportTicket[] }>('support');
    await loadKeys().catch(() => {});
    const open = (list: SupportTicket[], side: 'a' | 'o') => Promise.all(list.map(async (t) => ({ ...t, ...await openTicketText(t, side) })));
    setData({ ...res, mine: await open(res.mine, 'a'), inbox: await open(res.inbox, 'o') });
  }, []);
  useEffect(() => { void run(load); }, [load, run]);

  const ticket = (t: SupportTicket, admin: boolean) => <div key={t.id} className="space-y-1.5 rounded-xl border border-white/8 p-3 text-[12px]">
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate font-semibold">{t.subject}</span>
      <span className={`rounded-full px-2 py-px text-[10px] font-bold ${t.status === 'open' ? 'bg-amber-400/20 text-amber-300' : t.status === 'answered' ? 'bg-emerald-400/20 text-emerald-300' : 'bg-slate-500/25 text-slate-300'}`}>
        {t.status === 'open' ? 'ждёт ответа' : t.status === 'answered' ? 'есть ответ' : 'закрыто'}</span>
    </div>
    <div className="text-[10.5px] text-slate-500">{admin ? `${t.authorName} · ` : ''}{when(t.createdAt)}</div>
    <p className="whitespace-pre-wrap break-words text-slate-200">{t.text}</p>
    {t.reply && <div className="rounded-lg border-l-2 border-indigo-400 bg-indigo-400/10 px-2.5 py-1.5"><div className="text-[10px] font-bold text-indigo-300">Ответ владельца · {t.repliedAt ? when(t.repliedAt) : ''}</div><p className="whitespace-pre-wrap break-words">{t.reply}</p></div>}
    {admin && <div className="space-y-1.5">
      <textarea rows={2} className={field} placeholder="Ответить…" value={replies[t.id] ?? ''} onChange={(e) => setReplies((r) => ({ ...r, [t.id]: e.target.value }))} />
      <div className="flex gap-2">
        <button type="button" className={primary} onClick={() => { void run(async () => { await api(`support/${t.id}`, sendJson('PATCH', { reply: replies[t.id] ?? '' })); setReplies((r) => ({ ...r, [t.id]: '' })); await load(); }); }}><Send size={13} />Ответить</button>
        <button type="button" className={secondary} onClick={() => { void run(async () => { await api(`support/${t.id}`, sendJson('PATCH', { status: t.status === 'closed' ? 'open' : 'closed' })); await load(); }); }}>{t.status === 'closed' ? 'Открыть снова' : 'Закрыть'}</button>
      </div>
    </div>}
  </div>;

  return <div className="space-y-4">
    <div className={`${card} flex items-center gap-3`} data-testid="survey-card">
      <div className="min-w-0 flex-1">
        <div className={caption}>Анкета</div>
        <p className="text-[11.5px] text-slate-400">Помогите автору улучшить проект: что нравится и чего не хватает. Можно анонимно.</p>
      </div>
      <button type="button" className={primary} onClick={() => openSurvey()}>Пройти анкету</button>
    </div>
    <form className={`${card} space-y-2`} onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('support', sendJson('POST', { subject, text })); setSubject(''); setText(''); await load(); setView('mine'); }); }}>
      <div className={caption}>Написать в поддержку</div>
      <p className="text-[11px] text-slate-400">Сообщение получит владелец сервера. Ответ появится здесь же.</p>
      <input className={field} maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Тема (например: не открывается карта)" />
      <textarea rows={4} required maxLength={4000} className={field} value={text} onChange={(e) => setText(e.target.value)} placeholder="Опишите, что случилось или что хотите предложить" />
      <button className={primary}><Send size={14} />Отправить</button>
    </form>
    {data && <div className={card}>
      {data.isAdmin && <div className="mb-3 flex gap-1 rounded-xl bg-white/5 p-1">
        <button type="button" onClick={() => setView('inbox')} className="flex-1 rounded-lg py-1.5 text-[11.5px] font-semibold" style={{ background: view === 'inbox' ? 'rgba(129,140,248,.2)' : 'transparent' }}>Входящие ({data.inbox.filter((t) => t.status === 'open').length})</button>
        <button type="button" onClick={() => setView('surveys')} className="flex-1 rounded-lg py-1.5 text-[11.5px] font-semibold" style={{ background: view === 'surveys' ? 'rgba(129,140,248,.2)' : 'transparent' }}>Анкеты</button>
        <button type="button" onClick={() => setView('mine')} className="flex-1 rounded-lg py-1.5 text-[11.5px] font-semibold" style={{ background: view === 'mine' ? 'rgba(129,140,248,.2)' : 'transparent' }}>Мои обращения</button>
      </div>}
      {data.isAdmin && view === 'surveys' ? <SurveysAdmin /> : <div className="space-y-2">
        {(view === 'inbox' ? data.inbox : data.mine).map((t) => ticket(t, view === 'inbox'))}
        {!(view === 'inbox' ? data.inbox : data.mine).length && <p className="text-[12px] text-slate-500">Обращений пока нет.</p>}
      </div>}
    </div>}
  </div>;
}
