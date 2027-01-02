'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { offlineCopyPrefix } from './use-original-sync';
import { store } from './store';

type Pause = { projectId: string; kind: 'conflict' | 'paused'; message: string };
type Copy = { projectId: string; savedAt: string };

/** Есть ли у карты сохранённая локальная копия (она переживает перечитку и перезагрузку). */
const hasCopy = (projectId: string) => store.keys(offlineCopyPrefix(projectId)).length > 0;

/**
 * Баннер синхронизации. Паузы (конфликт слияния, отказ сервера 4xx/413/428) — с действиями:
 * «Повторить», «Перечитать сервер» (локальные несохранённые правки заменяются), «Сохранить локальную копию».
 * Сохранённая копия остаётся в баннере с кнопкой «Восстановить копию», пока её не скроют.
 */
export function SyncBanner() {
  const [pause, setPause] = useState<Pause | null>(null);
  const [copy, setCopy] = useState<Copy | null>(null);

  useEffect(() => {
    const onPaused = (e: Event) => setPause((e as CustomEvent<Pause>).detail);
    const onResumed = (e: Event) => setPause((cur) => (cur && cur.projectId === (e as CustomEvent<{ projectId: string }>).detail?.projectId ? null : cur));
    const onCopy = (e: Event) => setCopy((e as CustomEvent<Copy>).detail);
    const onRestored = () => setCopy(null);
    window.addEventListener('tentacles:sync-paused', onPaused);
    window.addEventListener('tentacles:sync-resumed', onResumed);
    window.addEventListener('tentacles:offline-copy-saved', onCopy);
    window.addEventListener('tentacles:offline-copy-restored', onRestored);
    return () => {
      window.removeEventListener('tentacles:sync-paused', onPaused);
      window.removeEventListener('tentacles:sync-resumed', onResumed);
      window.removeEventListener('tentacles:offline-copy-saved', onCopy);
      window.removeEventListener('tentacles:offline-copy-restored', onRestored);
    };
  }, []);

  const btn = 'rounded-full border border-white/20 px-3 py-1.5 text-[12px] font-semibold hover:bg-white/10';
  const shell = 'fixed inset-x-2 z-[80] mx-auto flex max-h-[60dvh] max-w-[560px] flex-col gap-2 overflow-y-auto rounded-2xl border p-3 text-[13px] shadow-2xl backdrop-blur';
  const place = { bottom: 'max(12px, env(safe-area-inset-bottom, 0px))' } as const;

  // 8.2.5: портал в body. Внутри редактора родитель с transform/filter делал fixed-панель относительной — она уезжала вверх.
  if (pause) {
    const send = (name: string) => window.dispatchEvent(new CustomEvent(name, { detail: { projectId: pause.projectId } }));
    const restore = hasCopy(pause.projectId);
    return createPortal(
      <div role="alert" data-testid="sync-banner" data-kind={pause.kind} style={place} className={`${shell} border-amber-400/50 bg-slate-900/95 text-amber-100`}>
        <p className="whitespace-pre-line break-words">{pause.message}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} data-testid="sync-retry" onClick={() => { send('tentacles:sync-retry'); }}>Повторить</button>
          <button type="button" className={btn} data-testid="sync-save-copy" onClick={() => { send('tentacles:sync-save-copy'); send('tentacles:sync-reload'); }}>Сохранить локальную копию и перечитать сервер</button>
          <button type="button" className={btn} data-testid="sync-reload" onClick={() => send('tentacles:sync-reload')}>Перечитать сервер (локальные несохранённые правки будут заменены)</button>
          {restore && <button type="button" className={btn} data-testid="sync-restore-copy" onClick={() => send('tentacles:sync-restore-copy')}>Восстановить копию</button>}
        </div>
      </div>,
      document.body,
    );
  }

  if (copy) {
    const send = (name: string) => window.dispatchEvent(new CustomEvent(name, { detail: { projectId: copy.projectId } }));
    return createPortal(
      <div role="status" data-testid="sync-copy-banner" style={place} className={`${shell} border-sky-400/50 bg-slate-900/95 text-sky-100`}>
        <p className="break-words">
          Локальная копия сохранена на этом устройстве ({new Date(copy.savedAt).toLocaleString('ru-RU')}), зашифрована. Перечитка сервера её не удаляет.
          Чтобы вернуть её в карту, нажмите «Восстановить копию».
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} data-testid="sync-restore-copy" onClick={() => send('tentacles:sync-restore-copy')}>Восстановить копию</button>
          <button type="button" className={btn} onClick={() => setCopy(null)}>Скрыть</button>
        </div>
      </div>,
      document.body,
    );
  }
  return null;
}
