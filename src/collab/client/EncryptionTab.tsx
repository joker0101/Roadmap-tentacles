'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, Check, Copy, KeyRound, LifeBuoy, LoaderCircle, Lock, LockOpen, ShieldCheck } from 'lucide-react';
import type { AccountInfo } from '../protocol';
import { api, copyText, sendJson } from './api';
import { confirmAction } from './Confirm';
import { afterLogin, confirmSeed, createRecoveryKey, createUserKeys, keyInfo, loadKeys, restoreFromEscrow, seedPhrase, unlockWithPassword, unlockWithPhrase } from './keyring';
import { encryptAllMaps, plainMaps } from './secure-maps';

const card = 'rounded-2xl border border-white/10 bg-white/[.03] p-3.5 space-y-2.5';
const caption = 'text-[11px] font-bold uppercase tracking-wider text-slate-400';
const body = 'text-[12px] leading-relaxed text-slate-300';
const field = 'w-full rounded-xl border border-white/12 bg-black/25 px-3 py-2 text-[13px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-400';
export const primary = 'flex items-center justify-center gap-1.5 rounded-xl bg-indigo-400 px-4 py-2 text-[12.5px] font-bold text-slate-950 transition-opacity hover:bg-indigo-300 disabled:opacity-50';
export const secondary = 'flex items-center justify-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-[12px] font-semibold hover:bg-white/5 disabled:opacity-50';
const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Обновляется при любом изменении ключей. */
export function useKeyInfo() {
  const [info, setInfo] = useState(keyInfo);
  useEffect(() => {
    const update = () => setInfo(keyInfo());
    window.addEventListener('tentacles:keys-changed', update);
    void loadKeys().then(update, () => {});
    return () => window.removeEventListener('tentacles:keys-changed', update);
  }, []);
  return info;
}
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось выполнить действие.'); }
    finally { setBusy(false); }
  }, []);
  return { busy, error, run };
}
export const Problem = ({ children }: { children: ReactNode }) => (children ? <div className="rounded-xl bg-rose-500/15 px-3 py-2 text-[12px] text-rose-300" role="alert">{children}</div> : null);
const Spin = () => <LoaderCircle size={14} className="animate-spin" />;

export function UnlockForm({ onDone }: { onDone?: () => void }) {
  const [mode, setMode] = useState<'password' | 'phrase'>('password');
  const [value, setValue] = useState('');
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    if (mode === 'password') await unlockWithPassword(value); else await unlockWithPhrase(value);
    setValue(''); onDone?.();
  }); };
  return <form onSubmit={submit} className="space-y-2.5">
    <div className="flex gap-1 rounded-xl bg-white/5 p-1">
      {(['password', 'phrase'] as const).map((m) => <button key={m} type="button" onClick={() => { setMode(m); setValue(''); }} className={`flex-1 rounded-lg py-1.5 text-[11.5px] font-semibold ${mode === m ? 'bg-indigo-400/20 text-indigo-200' : 'text-slate-400'}`}>{m === 'password' ? 'Паролем' : 'Фразой из 24 слов'}</button>)}
    </div>
    {mode === 'password'
      ? <input autoFocus type="password" required value={value} onChange={(e) => setValue(e.target.value)} placeholder="Пароль аккаунта (если недавно меняли — прежний)" autoComplete="current-password" className={field} />
      : <textarea autoFocus required rows={3} value={value} onChange={(e) => setValue(e.target.value)} placeholder="24 слова через пробел" autoComplete="off" spellCheck={false} className={field} />}
    <button className={`${primary} w-full`} disabled={busy}>{busy ? <Spin /> : <LockOpen size={14} />}Разблокировать</button>
    <Problem>{error}</Problem>
  </form>;
}

/** Показ фразы и проверка трёх случайных слов. */
export function PhraseCard({ phrase, onConfirmed, confirmText = 'Я записал фразу' }: { phrase: string; onConfirmed: () => Promise<void>; confirmText?: string }) {
  const words = phrase.split(' ');
  const [check, setCheck] = useState<number[] | null>(null);
  const [answers, setAnswers] = useState<string[]>(['', '', '']);
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction();
  const start = () => { const pick = new Set<number>(); while (pick.size < 3) pick.add(crypto.getRandomValues(new Uint32Array(1))[0] % words.length); setCheck([...pick].sort((a, b) => a - b)); setAnswers(['', '', '']); };
  if (!check) return <div className="space-y-2.5">
    <ol data-testid="seed-words" className="grid grid-cols-2 gap-1.5 rounded-xl border border-amber-400/40 bg-black/30 p-3 font-mono text-[12.5px] sm:grid-cols-4">
      {words.map((w, i) => <li key={i}><span className="mr-1.5 text-slate-500">{i + 1}.</span>{w}</li>)}
    </ol>
    <p className="text-[11.5px] leading-relaxed text-amber-200">Запишите слова по порядку на бумаге. Не отправляйте их в чат, на почту и в облако: кто знает фразу, тот откроет данные.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={primary} onClick={start}><Check size={14} />{confirmText}</button>
      <button type="button" className={secondary} onClick={() => { void copyText(phrase).then(() => setCopied(true)); }}><Copy size={13} />{copied ? 'Скопировано' : 'Скопировать'}</button>
    </div>
  </div>;
  return <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); void run(async () => {
    if (check.some((n, i) => answers[i].trim().toLowerCase() !== words[n])) throw new Error('Слова не совпали. Проверьте запись.');
    await onConfirmed();
  }); }}>
    <p className={body}>Проверим запись. Введите слова с этими номерами:</p>
    <div className="grid gap-2 sm:grid-cols-3">{check.map((n, i) => <label key={n} className="text-[11px] text-slate-400">Слово {n + 1}
      <input required value={answers[i]} onChange={(e) => setAnswers((a) => a.map((v, k) => (k === i ? e.target.value : v)))} autoCapitalize="none" autoComplete="off" className={field} /></label>)}</div>
    <div className="flex gap-2"><button className={primary} disabled={busy}>Подтвердить</button><button type="button" className={secondary} onClick={() => setCheck(null)}>Показать фразу ещё раз</button></div>
    <Problem>{error}</Problem>
  </form>;
}

export function EncryptMaps({ onDone }: { onDone?: () => void }) {
  const [count, setCount] = useState<number | null>(null);
  const [step, setStep] = useState('');
  const { busy, error, run } = useAction();
  useEffect(() => { void plainMaps().then((l) => setCount(l.length), () => {}); }, []);
  if (!count) return count === 0 ? <p className={body}><Check size={13} className="mr-1 inline text-emerald-300" />Все ваши карты на сервере зашифрованы.</p> : null;
  const start = () => run(async () => {
    if (!(await confirmAction({ title: 'Зашифровать карты?', text: 'Сначала копия карт скачается на это устройство. Затем карты, версии и вложения на сервере станут шифртекстом. Опубликованные ссылки и старые приглашения перестанут работать: их нужно создать заново. Не закрывайте вкладку до конца.', confirmText: 'Скачать копию и зашифровать' }))) return;
    await encryptAllMaps(setStep);
    setCount(0); setStep(''); onDone?.();
  });
  return <div className="space-y-2">
    <p className={body}>На сервере лежат незашифрованные карты: <b>{count}</b>. Их содержимое может прочитать тот, у кого есть доступ к серверу или его бэкапам.</p>
    <button type="button" data-testid="encrypt-maps" className={primary} disabled={busy} onClick={() => { void start(); }}>{busy ? <Spin /> : <Lock size={14} />}Зашифровать мои карты</button>
    {step && <p className="text-[11.5px] text-indigo-200" role="status">{step}</p>}
    <Problem>{error}</Problem>
  </div>;
}

function Row({ yes, children }: { yes: boolean; children: ReactNode }) {
  return <li className="flex gap-2"><span className={yes ? 'text-emerald-300' : 'text-amber-300'}>{yes ? '●' : '○'}</span><span>{children}</span></li>;
}

export function EncryptionTab({ account }: { account: AccountInfo }) {
  const info = useKeyInfo();
  const [phrase, setPhrase] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [journal, setJournal] = useState<{ log: { id: string; text: string; reason: string }[] } | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => { void api<{ log: { id: string; text: string; reason: string }[] }>('keys/log').then(setJournal, () => {}); }, []);
  const checkPassword = async () => { await api('auth/login', sendJson('POST', { login: account.login, password })); };

  return <div className="space-y-4" data-testid="encryption-tab">
    <div className={card}>
      <div className="flex items-center gap-2 text-[13px] font-bold">
        {info.status === 'unlocked' ? <LockOpen size={16} className="text-emerald-300" /> : <Lock size={16} className="text-amber-300" />}
        {info.status === 'unlocked' ? 'Шифрование включено, ключи открыты на этом устройстве' : info.status === 'locked' ? 'Ключи закрыты на этом устройстве' : 'Шифрование ещё не включено'}
      </div>
      {info.status === 'locked' && <><UnlockForm />
        <button type="button" className="text-[11px] text-slate-500 underline-offset-2 hover:underline" onClick={() => { void run(async () => {
          if (!password) throw new Error('Чтобы создать ключи заново, введите текущий пароль ниже.');
          if (!(await confirmAction({ title: 'Создать новые ключи?', text: 'Ваши зашифрованные карты прежним ключом больше не откроются. Используйте это, только если прежний пароль и фраза потеряны.', confirmText: 'Создать новые', danger: true }))) return;
          await checkPassword(); await createUserKeys(password, true); setPassword('');
        }); }}>Прежний пароль и фраза потеряны — создать ключи заново</button>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Текущий пароль (только для создания новых ключей)" autoComplete="current-password" className={field} /></>}
      {info.status === 'none' && (account.hasPassword ? <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); void run(async () => { await checkPassword(); await afterLogin(password); setPassword(''); window.dispatchEvent(new CustomEvent('tentacles:keys-unlocked')); }); }}>
        <p className={body}>Введите пароль аккаунта: им будет закрыт ваш личный ключ.</p>
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Пароль аккаунта" autoComplete="current-password" className={field} />
        <button className={primary} disabled={busy}>{busy ? <Spin /> : <Lock size={14} />}Включить шифрование</button>
      </form> : <p className={body}>Сначала задайте логин и пароль во вкладке «Вход и пароль». Паролем закрывается ваш личный ключ.</p>)}
      {info.status === 'unlocked' && <EncryptMaps />}
      <Problem>{error}</Problem>
    </div>

    {info.status === 'unlocked' && <div className={card}>
      <div className={caption}>Секретная фраза</div>
      {phrase ? <PhraseCard phrase={phrase} onConfirmed={async () => { await confirmSeed(); setPhrase(null); }} />
        : <><p className={body}>{info.seedConfirmed ? 'Фраза подтверждена. С ней вы вернёте карты, даже если забудете пароль.' : 'Фраза ещё не сохранена. Без пароля и фразы карты сможет вернуть только владелец сервера, и только с вашего согласия.'}</p>
          <button type="button" className={info.seedConfirmed ? secondary : primary} onClick={() => setPhrase(seedPhrase())}><KeyRound size={14} />{info.seedConfirmed ? 'Показать фразу' : 'Записать фразу'}</button></>}
    </div>}

    <div className={card}>
      <div className={caption}>Как защищены ваши данные</div>
      <ul className={`${body} space-y-1.5`}>
        <Row yes>Тексты карт, задачи, комментарии, названия и содержимое файлов шифруются в браузере. На сервере и в бэкапах лежит шифртекст.</Row>
        <Row yes>Ключ карты есть только у её участников. При отзыве доступа ключ меняется.</Row>
        <Row yes={false}>Сервер видит структуру карты, статусы, сроки, отметки «выполнено», размеры файлов, участников и время правок.</Row>
        <Row yes={false}>Чат этим ключом не шифруется.</Row>
        <Row yes={false}>{info.recovery ? 'Владелец сервера хранит ключ восстановления и технически может открыть копию вашего ключа. Программа выдаёт её только после вашего согласия по ссылке из письма, а запись остаётся в журнале.' : 'Ключ восстановления на сервере не создан: если потеряете пароль и фразу, карты вернуть нельзя.'}</Row>
      </ul>
    </div>

    {journal && journal.log.length > 0 && <div className={card}><div className={caption}>Восстановления доступа</div>
      <ul className={`${body} space-y-1`}>{journal.log.map((l) => <li key={l.id}>{l.text}{l.reason ? ` Причина: ${l.reason}` : ''}</li>)}</ul></div>}

    {account.isAdmin && <OwnerRecovery configured={Boolean(info.recovery)} />}
  </div>;
}

interface Ticket { id: string; userName: string; login: string | null; email: string; description: string; status: string; createdAt: string; consentAt: string | null; canRestore: boolean; reason: string }
const STATUS: Record<string, string> = { awaiting_consent: 'ждёт согласия', consented: 'согласие получено', resolved: 'восстановлен', declined: 'пользователь отказался', expired: 'истёк' };
function OwnerRecovery({ configured }: { configured: boolean }) {
  const [phrase, setPhrase] = useState<string | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [secret, setSecret] = useState('');
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<{ code: string; url: string; emailed: boolean } | null>(null);
  const { busy, error, run } = useAction();
  const load = useCallback(async () => setTickets((await api<{ tickets: Ticket[] }>('keys/tickets')).tickets), []);
  useEffect(() => { void run(load); }, [load, run]);
  const create = () => run(async () => {
    if (!(await confirmAction({ title: configured ? 'Сменить ключ восстановления?' : 'Создать ключ восстановления?', text: configured ? 'Старая фраза перестанет подходить к новым копиям. Копии пользователей обновятся, когда каждый из них войдёт.' : 'Появится фраза из 24 слов. Она откроет данные пользователя, который дал согласие на восстановление. Хранить её нужно вне сервера.', confirmText: 'Создать' }))) return;
    setPhrase(await createRecoveryKey());
  });
  return <div className={card} data-testid="owner-recovery">
    <div className={`${caption} flex items-center gap-1.5`}><LifeBuoy size={13} />Восстановление доступа · только владелец</div>
    {!configured && !phrase && <div className="flex gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[12px] text-amber-200"><AlertTriangle size={15} className="mt-0.5 shrink-0" />Ключ восстановления не создан. Пользователь, который потеряет пароль и фразу, лишится своих карт.</div>}
    {phrase ? <><p className={body}>Фраза ключа восстановления. Второй раз её показать нельзя: на сервере её нет.</p><PhraseCard phrase={phrase} onConfirmed={async () => { setPhrase(null); }} /></>
      : <button type="button" className={configured ? secondary : primary} disabled={busy} onClick={() => { void create(); }}><ShieldCheck size={14} />{configured ? 'Сменить ключ восстановления' : 'Создать ключ восстановления'}</button>}
    <div className="space-y-1.5">{tickets.map((t) => <div key={t.id} className="space-y-1.5 rounded-xl border border-white/8 p-2.5 text-[12px]">
      <div className="flex flex-wrap items-center gap-2"><b className="min-w-0 flex-1 truncate">{t.userName} <span className="font-normal text-slate-400">({t.login ?? 'без логина'}, {t.email})</span></b><span className="rounded-full bg-white/10 px-2 py-px text-[10px]">{STATUS[t.status] ?? t.status}</span></div>
      <div className="text-[10.5px] text-slate-500">{when(t.createdAt)}{t.consentAt ? ` · согласие ${when(t.consentAt)}` : ''}</div>
      {t.description && <p className="whitespace-pre-wrap break-words text-slate-300">{t.description}</p>}
      {t.canRestore ? <button type="button" className={secondary} onClick={() => { setChosen(t.id); setResult(null); }}>Восстановить доступ</button> : <p className="text-[10.5px] text-slate-500">{t.reason}</p>}
      {chosen === t.id && !result && <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { setResult(await restoreFromEscrow(secret, t.id, reason.trim())); setSecret(''); await load(); }); }}>
        <textarea required rows={3} value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Фраза ключа восстановления: 24 слова" autoComplete="off" spellCheck={false} className={field} />
        <input value={reason} maxLength={400} onChange={(e) => setReason(e.target.value)} placeholder="Причина (её увидит пользователь)" className={field} />
        <button className={primary} disabled={busy}>{busy ? <Spin /> : <KeyRound size={14} />}Восстановить</button>
      </form>}
    </div>)}{!tickets.length && <p className="text-[11.5px] text-slate-500">Запросов нет.</p>}</div>
    {result && <div className="space-y-1.5 rounded-xl border border-emerald-400/40 bg-emerald-400/10 p-3 text-[12px] text-emerald-100">
      <p>Одноразовый код: <b className="font-mono">{result.code}</b></p><p>Сообщите его пользователю лично или по телефону. {result.emailed ? 'Ссылка отправлена ему на почту.' : 'Почты нет: передайте и ссылку.'}</p>
      {!result.emailed && <input readOnly value={result.url} className={field} onFocus={(e) => e.target.select()} />}</div>}
    <Problem>{error}</Problem>
  </div>;
}
