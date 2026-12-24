'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmRequest {
  id: number;
  title: string;
  text: string;
  confirmText: string;
  cancelText: string;
  danger: boolean;
  resolve: (value: boolean) => void;
}

let nextId = 1;
let dispatchFn: ((req: ConfirmRequest) => void) | null = null;

/** Styled replacement for window.confirm — centered modal in the app style. */
export function confirmAction(opts: {
  title?: string;
  text: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const req: ConfirmRequest = {
      id: nextId++,
      title: opts.title ?? 'Подтвердите действие',
      text: opts.text,
      confirmText: opts.confirmText ?? 'Да',
      cancelText: opts.cancelText ?? 'Отмена',
      danger: opts.danger ?? false,
      resolve,
    };
    if (dispatchFn) dispatchFn(req);
    else resolve(false);
  });
}

export function ConfirmHost() {
  const [current, setCurrent] = useState<ConfirmRequest | null>(null);
  useEffect(() => {
    dispatchFn = (req) => setCurrent(req);
    return () => { dispatchFn = null; };
  }, []);
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { current.resolve(false); setCurrent(null); }
      if (e.key === 'Enter') { current.resolve(true); setCurrent(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current]);

  if (!current || typeof document === 'undefined') return null;
  const close = (value: boolean) => { current.resolve(value); setCurrent(null); };
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-label={current.title} onPointerDown={(e) => e.stopPropagation()}>
      <div className="animate-fade-in absolute inset-0 bg-black/65 backdrop-blur-[3px]" onClick={() => close(false)} />
      <div className="animate-pop-in relative z-10 w-full max-w-sm rounded-2xl border border-indigo-400/40 bg-[#101c30] p-5 text-slate-100 shadow-2xl">
        <div className="mb-3 flex items-start gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${current.danger ? 'bg-rose-500/20 text-rose-300' : 'bg-indigo-400/20 text-indigo-300'}`}>
            <AlertTriangle size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold">{current.title}</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-300">{current.text}</p>
          </div>
          <button type="button" aria-label="Закрыть" onClick={() => close(false)} className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X size={15} /></button>
        </div>
        <div className="flex gap-2">
          <button type="button" autoFocus onClick={() => close(true)}
            className={`flex-1 rounded-xl py-2.5 text-[13px] font-bold transition-opacity ${current.danger ? 'bg-rose-500 text-white hover:bg-rose-400' : 'bg-indigo-400 text-slate-950 hover:bg-indigo-300'}`}>
            {current.confirmText}
          </button>
          <button type="button" onClick={() => close(false)} className="flex-1 rounded-xl border border-slate-600 py-2.5 text-[13px] font-semibold text-slate-200 hover:bg-white/5">
            {current.cancelText}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
