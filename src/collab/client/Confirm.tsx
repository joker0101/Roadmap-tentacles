'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmRequest {
  id: number;
  /** Окно с полем ввода: начальное значение. */
  value?: string;
  onText?: (value: string | null) => void;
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

/** Окно с одним полем. null — отмена. */
export function askText(opts: { title: string; text: string; value: string; confirmText?: string }): Promise<string | null> {
  return new Promise((onText) => {
    if (!dispatchFn) { onText(null); return; }
    dispatchFn({ id: nextId++, title: opts.title, text: opts.text, value: opts.value, onText, confirmText: opts.confirmText ?? 'Сохранить', cancelText: 'Отмена', danger: false, resolve: (ok) => { if (!ok) onText(null); } });
  });
}
/** Переименовать карту из любого списка. Саму правку делает редактор: там одно место для названия и центра. */
export async function askRename(id: string, current: string) {
  const title = await askText({ title: 'Название карты', text: 'Название и центр карты меняются вместе.', value: current });
  if (title?.trim() && title.trim() !== current) window.dispatchEvent(new CustomEvent('tentacles:rename-map', { detail: { id, title } }));
}

export function ConfirmHost() {
  const [text, setText] = useState('');
  const [current, setCurrent] = useState<ConfirmRequest | null>(null);
  useEffect(() => {
    dispatchFn = (req) => { setText(req.value ?? ''); setCurrent(req); };
    return () => { dispatchFn = null; };
  }, []);
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { current.resolve(false); setCurrent(null); }
      if (e.key === 'Enter' && !current.onText) { current.resolve(true); setCurrent(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current]);

  if (!current || typeof document === 'undefined') return null;
  const close = (value: boolean) => { if (value) current.onText?.(text); current.resolve(value); setCurrent(null); };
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
        {current.onText && <form onSubmit={(e) => { e.preventDefault(); close(true); }}><input autoFocus aria-label={current.title} value={text} maxLength={120} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} className="mb-3 w-full rounded-xl border border-slate-600 bg-[#0b1526] px-3 py-2 text-[13px] focus:border-indigo-400 focus:outline-none" /></form>}
        <div className="flex gap-2">
          <button type="button" autoFocus={!current.onText} onClick={() => close(true)}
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
