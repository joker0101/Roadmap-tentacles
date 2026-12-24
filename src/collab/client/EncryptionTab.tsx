'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Check, LoaderCircle, Lock, LockOpen } from 'lucide-react';
import type { AccountInfo } from '../protocol';
import { api, sendJson } from './api';
import { confirmAction } from './Confirm';
import { adoptPrivateKey, afterLogin, createUserKeys, keyInfo, linkWord, loadKeys, unlockWithPassword, unlockWithWord } from './keyring';
import type { PollResult } from './login-request';
import { QrRequest } from './QrRequest';
import { encryptAllMaps, plainMaps } from './secure-maps';
import { ServerEncryption } from './ServerEncryption';
import { RecoveryDesk } from './RecoveryDesk';

export const card = 'rounded-2xl border border-white/10 bg-white/[.03] p-3.5 space-y-2.5';
export const caption = 'text-[11px] font-bold uppercase tracking-wider text-slate-400';
export const body = 'text-[12px] leading-relaxed text-slate-300';
export const field = 'w-full rounded-xl border border-white/12 bg-black/25 px-3 py-2 text-[13px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-400';
export const primary = 'flex items-center justify-center gap-1.5 rounded-xl bg-indigo-400 px-4 py-2 text-[12.5px] font-bold text-slate-950 transition-opacity hover:bg-indigo-300 disabled:opacity-50';
export const secondary = 'flex items-center justify-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-[12px] font-semibold hover:bg-white/5 disabled:opacity-50';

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
export function useAction() {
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
export const Spin = () => <LoaderCircle size={14} className="animate-spin" />;

/** Ключ закрыт на этом устройстве: прежний пароль, секретное слово или другое устройство. */
export function UnlockForm({ onDone }: { onDone?: () => void }) {
  const info = useKeyInfo();
  const [mode, setMode] = useState<'password' | 'word' | 'device'>('password');
  const [value, setValue] = useState('');
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    if (mode === 'password') await unlockWithPassword(value); else await unlockWithWord(value);
    setValue(''); onDone?.();
  }); };
  const modes = [['password', 'Паролем'], ...(info.hasWord ? [['word', 'Секретным словом']] : []), ['device', 'Другим устройством']] as ['password' | 'word' | 'device', string][];
  return <div className="space-y-2.5">
    <div className="flex gap-1 rounded-xl bg-white/5 p-1">
      {modes.map(([m, t]) => <button key={m} type="button" onClick={() => { setMode(m); setValue(''); }} className={`flex-1 rounded-lg py-1.5 text-[11.5px] font-semibold ${mode === m ? 'bg-indigo-400/20 text-indigo-200' : 'text-slate-400'}`}>{t}</button>)}
    </div>
    {mode === 'device' ? <QrRequest<PollResult> purpose="login" onApproved={async (_r, key) => { if (!key) throw new Error('На том устройстве ключи тоже закрыты.'); await adoptPrivateKey(key); onDone?.(); }} />
      : <form onSubmit={submit} className="space-y-2.5">
        <input autoFocus key={mode} type="password" required value={value} onChange={(e) => setValue(e.target.value)} placeholder={mode === 'password' ? 'Пароль аккаунта (если недавно меняли — прежний)' : 'Секретное слово'} autoComplete={mode === 'password' ? 'current-password' : 'off'} className={field} />
        <button className={`${primary} w-full`} disabled={busy}>{busy ? <Spin /> : <LockOpen size={14} />}Открыть данные</button>
      </form>}
    <Problem>{error}</Problem>
  </div>;
}

export function EncryptMaps({ onDone }: { onDone?: () => void }) {
  const [count, setCount] = useState<number | null>(null);
  const [step, setStep] = useState('');
  const { busy, error, run } = useAction();
  useEffect(() => {
    const look = () => { void plainMaps().then((l) => setCount(l.length), () => {}); };
    look();
    window.addEventListener('tentacles:keys-changed', look);
    return () => window.removeEventListener('tentacles:keys-changed', look);
  }, []);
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
interface Journal { log: { id: string; text: string; reason: string }[]; open: { id: string; status: string; createdAt: string; waitUntil: string | null }[] }

export function EncryptionTab({ account }: { account: AccountInfo }) {
  const info = useKeyInfo();
  const [word, setWord] = useState('');
  const [password, setPassword] = useState('');
  const [journal, setJournal] = useState<Journal | null>(null);
  const { busy, error, run } = useAction();
  const loadJournal = useCallback(() => { void api<Journal>('keys/log').then(setJournal, () => {}); }, []);
  useEffect(loadJournal, [loadJournal]);
  const checkPassword = async () => { await api('auth/login', sendJson('POST', { login: account.login, password })); };

  return <div className="space-y-4" data-testid="encryption-tab">
    {account.isAdmin && <ServerEncryption />}
    {journal?.open.map((t) => <div key={t.id} className="space-y-2 rounded-2xl border border-rose-400/50 bg-rose-500/10 p-3.5 text-[12.5px]">
      <b>Кто-то восстанавливает доступ к вашему аккаунту через поддержку</b><p>Если это не вы, отмените запрос. Владелец сервера не сможет его продолжить.</p>
      <button type="button" className={secondary} disabled={busy} onClick={() => { void run(async () => { await api(`keys/cancel/${t.id}`, { method: 'POST' }); loadJournal(); }); }}>Отменить восстановление</button>
    </div>)}
    <div className={card}>
      <div className="flex items-center gap-2 text-[13px] font-bold">
        {info.status === 'unlocked' ? <LockOpen size={16} className="text-emerald-300" /> : <Lock size={16} className="text-amber-300" />}
        {info.status === 'unlocked' ? (info.serverEncrypted ? 'Зашифровано везде: на сервере, в бэкапах и на этом устройстве' : 'Локальная копия зашифрована; сервер ещё нет') : info.status === 'locked' ? 'Данные закрыты на этом устройстве' : 'Шифрование включится после ввода пароля'}
      </div>
      {info.status === 'locked' && <><UnlockForm />
        <details className="text-[11.5px] text-slate-400"><summary className="cursor-pointer">Ни один способ не подходит</summary>
          <div className="mt-2 space-y-2"><p>Сначала выйдите и отправьте запрос: «Не могу войти» → «Обратиться в поддержку». Если создать новые ключи, прежние зашифрованные данные этими ключами уже не откроются.</p>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Текущий пароль" autoComplete="current-password" className={field} />
            <button type="button" className={secondary} disabled={busy || !password} onClick={() => { void run(async () => {
              if (!(await confirmAction({ title: 'Создать новые ключи?', text: 'Ваши зашифрованные карты и чаты прежним ключом больше не откроются. Поддержка тоже не сможет их вернуть.', confirmText: 'Создать новые', danger: true }))) return;
              await checkPassword(); await createUserKeys(password, true); setPassword('');
            }); }}>Создать новые ключи</button></div></details></>}
      {info.status === 'none' && (account.hasPassword ? <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); void run(async () => { await checkPassword(); await afterLogin(password); setPassword(''); window.dispatchEvent(new CustomEvent('tentacles:keys-unlocked')); }); }}>
        <p className={body}>Введите пароль аккаунта: им закроется ваш личный ключ. Записывать ничего не нужно.</p>
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Пароль аккаунта" autoComplete="current-password" className={field} />
        <button className={primary} disabled={busy}>{busy ? <Spin /> : <Lock size={14} />}Включить шифрование</button>
      </form> : <p className={body}>Сначала задайте логин и пароль во вкладке «Вход и пароль».</p>)}
      {!info.serverEncrypted && <p className={body} data-testid="pre-encryption">Владелец ещё не включил шифрование сервера. Новые карты уходят туда уже закрытыми, но старые карты, чаты и бэкапы могут лежать открытыми.</p>}
      {info.status === 'unlocked' && info.serverEncrypted && <EncryptMaps />}
      <Problem>{error}</Problem>
    </div>

    {info.status === 'unlocked' && !info.hasWord && account.hasSecret && <form className={card} onSubmit={(e) => { e.preventDefault(); void run(async () => { await linkWord(word); setWord(''); }); }}>
      <div className={caption}>Подключите секретное слово</div>
      <p className={body}>Введите его один раз. После этого слово вернёт не только пароль, но и зашифрованные данные. Вопрос: «{account.secretQuestion}».</p>
      <input required type="password" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} placeholder="Секретное слово" className={field} />
      <button className={primary} disabled={busy}>Подключить</button>
    </form>}

    <div className={card}>
      <div className={caption}>Как защищены ваши данные</div>
      <ul className={`${body} space-y-1.5`}>
        {info.serverEncrypted ? <Row yes>Карты, задачи, комментарии, чаты и файлы шифруются в браузере. На сервере и в бэкапах лежит шифртекст.</Row>
          : <Row yes={false}>Сервер ещё не зашифрован: часть карт, чатов и бэкапов на нём может прочитать тот, у кого есть к нему доступ.</Row>}
        {info.status === 'none' && <Row yes={false}>Ваш личный ключ ещё не создан. До этого ключи ваших карт держит сервер.</Row>}
        <Row yes>Ключ карты или чата есть только у участников. Когда участника убирают, ключ меняется.</Row>
        <Row yes={info.status !== 'none'}>{info.status === 'none' ? 'Карты на этом устройстве закроются, когда вы создадите ключ.' : 'Карты на этом устройстве тоже хранятся зашифрованными и открываются после входа.'}</Row>
        <Row yes={false}>Сервер видит структуру карты, статусы, сроки, отметки «выполнено», размеры файлов, участников и время правок.</Row>
        <Row yes={false}>{info.recovery ? 'Владелец сервера хранит ключ, которым можно открыть копию вашего ключа. Программа отдаёт эту копию, только если вы согласились в запросе на восстановление. Просмотр попадает в журнал, который нельзя стереть.' : 'Ключа владельца на сервере нет. Если потеряете пароль, секретное слово и все устройства, вернуть данные не сможет никто.'}</Row>
        {info.mailRecovery && <Row yes={false}>Владелец включил восстановление одним письмом. Поэтому сервер хранит копию вашего ключа и технически может открыть данные сам.</Row>}
      </ul>
    </div>

    {journal && journal.log.length > 0 && <div className={card}><div className={caption}>Восстановления доступа</div>
      <ul className={`${body} space-y-1`}>{journal.log.map((l) => <li key={l.id}>{l.text}{l.reason ? ` Причина: ${l.reason}` : ''}</li>)}</ul></div>}
    {account.isAdmin && <RecoveryDesk />}
  </div>;
}
