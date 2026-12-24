'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Lock, X } from 'lucide-react';
import { CONSENT_TEXT_VERSION } from '../crypto/recovery';
import { api, sendJson } from './api';
import { finishSupportReset, loadKeys } from './keyring';
import { EncryptMaps, primary, Problem, secondary, UnlockForm, useKeyInfo } from './EncryptionTab';
import { plainMaps } from './secure-maps';

const field = 'w-full rounded-xl border border-white/12 bg-black/25 px-3 py-2 text-[13px] text-slate-100 outline-none focus:border-indigo-400';
const openTab = () => window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: 'encryption' } }));

function Dialog({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  return createPortal(<div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
    <div className="thin-scroll max-h-[92vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-indigo-400/35 bg-[#0f1a2c] p-4 text-slate-100 shadow-2xl sm:p-5">
      <div className="flex items-start gap-2"><Lock size={17} className="mt-0.5 shrink-0 text-indigo-300" /><h2 className="flex-1 text-sm font-bold">{title}</h2>
        {onClose && <button type="button" aria-label="Закрыть" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-white/10"><X size={15} /></button>}</div>
      {children}
    </div></div>, document.body);
}

/** Ссылка из письма: пользователь сам решает, может ли владелец сервера открыть копию его ключа. */
function ConsentScreen({ token, onClose }: { token: string; onClose: () => void }) {
  const [view, setView] = useState<{ status: string; createdAt: string; description: string } | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { void api<{ status: string; createdAt: string; description: string }>('auth/support/consent-view', sendJson('POST', { token })).then(setView, (e: Error) => setError(e.message)); }, [token]);
  const decide = async (accept: boolean) => {
    setError('');
    try { await api('auth/support/consent', sendJson('POST', { token, accept, checkbox: agreed, textVersion: CONSENT_TEXT_VERSION })); setDone(accept ? 'Согласие принято. Владелец сервера свяжется с вами и лично сообщит одноразовый код.' : 'Вы отказались. Владелец сервера не сможет открыть ваши данные.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось отправить решение.'); }
  };
  return <Dialog title="Согласие на восстановление доступа" onClose={onClose}>
    {done ? <p className="text-[13px] leading-relaxed">{done}</p> : view?.status === 'awaiting_consent' ? <>
      <div className="space-y-2 text-[12.5px] leading-relaxed text-slate-300">
        <p>Запрос создан {new Date(view.createdAt).toLocaleString('ru-RU')}.{view.description ? ` Описание: «${view.description}»` : ''}</p>
        <p>Чтобы вернуть вам доступ, владелец сервера откроет копию вашего личного ключа. В этот момент он технически сможет прочитать все ваши карты и вложения.</p>
        <p>После восстановления вы зададите новый пароль. Запись о восстановлении навсегда останется в вашем кабинете.</p>
        <p>Если вы не просили о восстановлении, нажмите «Отказаться».</p>
      </div>
      <label className="flex gap-2 text-[12.5px]"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />Я понимаю и согласен</label>
      <div className="flex gap-2"><button type="button" className={primary} disabled={!agreed} onClick={() => { void decide(true); }}>Разрешить восстановление</button><button type="button" className={secondary} onClick={() => { void decide(false); }}>Отказаться</button></div>
    </> : view ? <p className="text-[13px]">Этот запрос уже обработан или истёк.</p> : !error && <p className="text-[13px] text-slate-400">Загружаем…</p>}
    <Problem>{error}</Problem>
  </Dialog>;
}

function ResetScreen({ token, onClose }: { token: string; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Dialog title="Новый пароль" onClose={onClose}>
    <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); void (async () => {
      setError('');
      if (one !== two) { setError('Пароли не совпадают.'); return; }
      setBusy(true);
      try { await finishSupportReset(token, code, one); window.location.replace('/'); } catch (x) { setError(x instanceof Error ? x.message : 'Не удалось сменить пароль.'); } finally { setBusy(false); }
    })(); }}>
      <p className="text-[12.5px] leading-relaxed text-slate-300">Введите одноразовый код, который вам лично сообщил владелец сервера, и придумайте новый пароль.</p>
      <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="one-time-code" className={`${field} font-mono`} />
      <input required type="password" minLength={6} value={one} onChange={(e) => setOne(e.target.value)} placeholder="Новый пароль" autoComplete="new-password" className={field} />
      <input required type="password" value={two} onChange={(e) => setTwo(e.target.value)} placeholder="Повторите пароль" autoComplete="new-password" className={field} />
      <button className={`${primary} w-full`} disabled={busy}>Сохранить и войти</button>
      <Problem>{error}</Problem>
    </form>
  </Dialog>;
}

/** Следит за ключами: баннер, окно разблокировки и экраны из писем. */
export function KeysHost() {
  const info = useKeyInfo();
  const [mounted, setMounted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [plain, setPlain] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [link, setLink] = useState<{ kind: 'consent' | 'recover'; token: string } | null>(null);
  const dismissed = useRef(0);

  const count = useCallback(() => { void plainMaps().then((l) => setPlain(l.length), () => {}); }, []);
  useEffect(() => {
    setMounted(true);
    const readHash = () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const consent = hash.get('consent'), recover = hash.get('recover');
      if (consent || recover) { setLink(consent ? { kind: 'consent', token: consent } : { kind: 'recover', token: recover! }); window.history.replaceState(null, '', window.location.pathname); }
    };
    readHash();
    const onAuth = () => { void loadKeys(true).then(count, () => {}); };
    const onNeeded = () => { if (Date.now() - dismissed.current > 5 * 60_000) setAsking(true); };
    window.addEventListener('hashchange', readHash);
    window.addEventListener('tentacles:auth-changed', onAuth);
    window.addEventListener('tentacles:unlock-needed', onNeeded);
    return () => { window.removeEventListener('hashchange', readHash); window.removeEventListener('tentacles:auth-changed', onAuth); window.removeEventListener('tentacles:unlock-needed', onNeeded); };
  }, [count]);
  useEffect(() => { if (info.status !== 'signed-out') count(); else setPlain(0); }, [info.status, count]);

  if (!mounted) return null;
  if (link) return link.kind === 'consent' ? <ConsentScreen token={link.token} onClose={() => setLink(null)} /> : <ResetScreen token={link.token} onClose={() => setLink(null)} />;
  if (asking && info.status === 'locked') return <Dialog title="Карты зашифрованы. Откройте ключи" onClose={() => { dismissed.current = Date.now(); setAsking(false); }}>
    <p className="text-[12.5px] leading-relaxed text-slate-300">Это устройство ещё не знает ваш ключ. Введите пароль аккаунта или фразу из 24 слов. Фраза и пароль на сервер не отправляются.</p>
    <UnlockForm onDone={() => setAsking(false)} />
  </Dialog>;
  if (migrating) return <Dialog title="Шифрование карт" onClose={() => { setMigrating(false); count(); }}><EncryptMaps onDone={() => setPlain(0)} /></Dialog>;

  const banner = info.status === 'locked' ? { text: 'Ключи закрыты: зашифрованные карты не открываются.', action: 'Разблокировать', go: () => setAsking(true) }
    : info.status === 'none' ? { text: 'Карты пока не шифруются.', action: 'Включить шифрование', go: openTab }
      : info.status === 'unlocked' && plain > 0 ? { text: `Не зашифровано карт: ${plain}.`, action: 'Зашифровать мои карты', go: () => setMigrating(true) }
        : info.status === 'unlocked' && !info.seedConfirmed ? { text: 'Запишите фразу из 24 слов: без неё карты можно потерять.', action: 'Записать', go: openTab } : null;
  if (!banner || hidden) return null;
  return createPortal(<div data-testid="encryption-banner" className="fixed bottom-3 left-1/2 z-[45] flex w-max max-w-[94vw] -translate-x-1/2 items-center gap-2 rounded-2xl border border-indigo-400/40 bg-[#141f33]/95 px-3 py-2 text-[12px] text-slate-100 shadow-xl backdrop-blur" onPointerDown={(e) => e.stopPropagation()}>
    <Lock size={14} className="shrink-0 text-indigo-300" /><span className="min-w-0">{banner.text}</span>
    <button type="button" className="shrink-0 rounded-lg bg-indigo-400 px-2.5 py-1 font-bold text-slate-950 hover:bg-indigo-300" onClick={banner.go}>{banner.action}</button>
    <button type="button" aria-label="Скрыть" className="shrink-0 rounded p-1 text-slate-400 hover:text-white" onClick={() => setHidden(true)}><X size={13} /></button>
  </div>, document.body);
}
