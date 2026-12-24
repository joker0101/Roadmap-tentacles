'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Lock, ShieldAlert, X } from 'lucide-react';
import { loadKeys } from './keyring';
import { EncryptMaps, UnlockForm, useKeyInfo } from './EncryptionTab';
import { plainMaps } from './secure-maps';

const openTab = () => window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: 'encryption' } }));

export function Dialog({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  return createPortal(<div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
    <div className="thin-scroll max-h-[92vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-indigo-400/35 bg-[#0f1a2c] p-4 text-slate-100 shadow-2xl sm:p-5">
      <div className="flex items-start gap-2"><Lock size={17} className="mt-0.5 shrink-0 text-indigo-300" /><h2 className="flex-1 text-sm font-bold">{title}</h2>
        {onClose && <button type="button" aria-label="Закрыть" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-white/10"><X size={15} /></button>}</div>
      {children}
    </div></div>, document.body);
}

/** Следит за ключами: баннер и окно разблокировки. */
export function KeysHost() {
  const info = useKeyInfo();
  const [mounted, setMounted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [plain, setPlain] = useState(0);
  const [hidden, setHidden] = useState(false);
  const dismissed = useRef(0);

  const count = useCallback(() => { void plainMaps().then((l) => setPlain(l.length), () => {}); }, []);
  useEffect(() => {
    setMounted(true);
    const onAuth = () => { void loadKeys(true).then(count, () => {}); };
    const onNeeded = () => { if (Date.now() - dismissed.current > 5 * 60_000) setAsking(true); };
    window.addEventListener('tentacles:auth-changed', onAuth);
    window.addEventListener('tentacles:unlock-needed', onNeeded);
    return () => { window.removeEventListener('tentacles:auth-changed', onAuth); window.removeEventListener('tentacles:unlock-needed', onNeeded); };
  }, [count]);
  useEffect(() => { if (info.status !== 'signed-out') count(); else setPlain(0); }, [info.status, count]);

  if (!mounted) return null;
  if (asking && info.status === 'locked') return <Dialog title="Данные зашифрованы. Откройте их" onClose={() => { dismissed.current = Date.now(); setAsking(false); }}>
    <p className="text-[12.5px] leading-relaxed text-slate-300">Это устройство ещё не знает ваш ключ. Подойдёт пароль, секретное слово или другое устройство, где вы вошли.</p>
    <UnlockForm onDone={() => setAsking(false)} />
  </Dialog>;
  if (migrating) return <Dialog title="Шифрование карт" onClose={() => { setMigrating(false); count(); }}><EncryptMaps onDone={() => setPlain(0)} /></Dialog>;

  const banner = info.status === 'locked' ? { text: 'Зашифрованные данные закрыты на этом устройстве.', action: 'Открыть', go: () => setAsking(true) }
    : info.status === 'none' ? { text: info.serverEncrypted ? 'Ваш личный ключ ещё не создан. Пока ключ ваших карт хранит сервер.' : 'Карты на этом устройстве ещё не зашифрованы.', action: 'Создать ключ', go: openTab }
      : info.status === 'unlocked' && info.serverEncrypted && plain > 0 ? { text: `Не зашифровано карт: ${plain}.`, action: 'Зашифровать мои карты', go: () => setMigrating(true) } : null;
  if (!banner || hidden) return null;
  return createPortal(<div data-testid="encryption-banner" className="fixed bottom-3 left-1/2 z-[45] flex w-max max-w-[94vw] -translate-x-1/2 items-center gap-2 rounded-2xl border border-indigo-400/40 bg-[#141f33]/95 px-3 py-2 text-[12px] text-slate-100 shadow-xl backdrop-blur" onPointerDown={(e) => e.stopPropagation()}>
    <ShieldAlert size={14} className="shrink-0 text-indigo-300" /><span className="min-w-0">{banner.text}</span>
    <button type="button" className="shrink-0 rounded-lg bg-indigo-400 px-2.5 py-1 font-bold text-slate-950 hover:bg-indigo-300" onClick={banner.go}>{banner.action}</button>
    <button type="button" aria-label="Скрыть" className="shrink-0 rounded p-1 text-slate-400 hover:text-white" onClick={() => setHidden(true)}><X size={13} /></button>
  </div>, document.body);
}
