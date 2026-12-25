'use client';
import { useEffect, useState } from 'react';

type Pause = { projectId: string; kind: 'conflict' | 'paused'; message: string };

/**
 * Баннер паузы синхронизации (конфликт слияния, отказ сервера 413/428).
 * Синхронизация не выключается навсегда: пользователь выбирает «Повторить», «Перечитать сервер» или «Сохранить локальную копию».
 */
export function SyncBanner() {
  const [pause, setPause] = useState<Pause | null>(null);

  useEffect(() => {
    const onPaused = (e: Event) => setPause((e as CustomEvent<Pause>).detail);
    const onResumed = (e: Event) => setPause((cur) => (cur && cur.projectId === (e as CustomEvent<{ projectId: string }>).detail?.projectId ? null : cur));
    window.addEventListener('tentacles:sync-paused', onPaused);
    window.addEventListener('tentacles:sync-resumed', onResumed);
    return () => {
      window.removeEventListener('tentacles:sync-paused', onPaused);
      window.removeEventListener('tentacles:sync-resumed', onResumed);
    };
  }, []);

  if (!pause) return null;
  const send = (name: string) => window.dispatchEvent(new CustomEvent(name, { detail: { projectId: pause.projectId } }));
  const btn = 'rounded-full border border-white/20 px-3 py-1.5 text-[12px] font-semibold hover:bg-white/10';

  return (
    <div role="alert" data-testid="sync-banner" data-kind={pause.kind}
      className="fixed inset-x-2 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-[80] mx-auto flex max-w-[560px] flex-col gap-2 rounded-2xl border border-amber-400/50 bg-slate-900/95 p-3 text-[13px] text-amber-100 shadow-2xl backdrop-blur">
      <p>{pause.message}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} data-testid="sync-retry" onClick={() => { send('tentacles:sync-retry'); }}>Повторить</button>
        <button type="button" className={btn} data-testid="sync-save-copy" onClick={() => { send('tentacles:sync-save-copy'); send('tentacles:sync-reload'); }}>Сохранить локальную копию и перечитать сервер</button>
        <button type="button" className={btn} data-testid="sync-reload" onClick={() => send('tentacles:sync-reload')}>Перечитать сервер</button>
      </div>
    </div>
  );
}
