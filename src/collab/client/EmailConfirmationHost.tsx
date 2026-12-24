'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, LoaderCircle, MailCheck, Send, X } from 'lucide-react';
import { api, sendJson } from './api';

const REQUEST_EVENT = 'tentacles:email-confirmation-needed';

/** Open the shared confirmation modal after registration or adding an e-mail. */
export function requestEmailConfirmation(email: string) {
  const address = email.trim();
  if (!address || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(REQUEST_EVENT, { detail: { email: address } }));
}

export function EmailConfirmationHost() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    const onRequest = (event: Event) => {
      const address = (event as CustomEvent<{ email?: string }>).detail?.email?.trim();
      if (!address) return;
      setEmail(address);
      setCode('');
      setError('');
      setMessage('');
      setConfirmed(false);
      setOpen(true);
    };
    window.addEventListener(REQUEST_EVENT, onRequest);
    return () => window.removeEventListener(REQUEST_EVENT, onRequest);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const close = () => setOpen(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('account/email-confirm', sendJson('POST', { code }));
      setConfirmed(true);
      setCode('');
      setMessage('Почта подтверждена.');
      window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось подтвердить почту.');
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('account/email-resend', { method: 'POST' });
      setMessage(`Новый код отправлен на ${email}. Проверьте входящие и папку «Спам».`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось отправить код повторно.');
    } finally {
      setBusy(false);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="email-confirm-title" onPointerDown={(event) => event.stopPropagation()}>
      <div className="animate-fade-in absolute inset-0 bg-black/65 backdrop-blur-[3px]" onClick={close} />
      <section className="animate-pop-in relative z-10 w-full max-w-md rounded-2xl border border-indigo-400/40 bg-[#101c30] p-5 text-slate-100 shadow-2xl">
        <div className="mb-4 flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-400/20 text-indigo-300">
            {confirmed ? <CheckCircle2 size={20} /> : <MailCheck size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="email-confirm-title" className="text-sm font-bold">Мы отправили код на вашу почту</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-300">
              На <b className="break-all text-indigo-200">{email}</b> отправлено письмо с 6-значным кодом. Введите его, чтобы подтвердить адрес.
            </p>
          </div>
          <button type="button" aria-label="Закрыть" onClick={close} className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X size={15} /></button>
        </div>

        {confirmed ? (
          <div className="space-y-3">
            <div role="status" className="rounded-xl bg-emerald-500/15 px-3 py-2.5 text-[12px] text-emerald-300">{message}</div>
            <button type="button" onClick={close} className="w-full rounded-xl bg-indigo-400 py-2.5 text-[13px] font-bold text-slate-950 hover:bg-indigo-300">Готово</button>
          </div>
        ) : (
          <>
            <form onSubmit={(event) => { void submit(event); }} className="space-y-2.5">
              <label htmlFor="email-confirm-code" className="block text-[11px] font-semibold text-slate-200">6-значный код</label>
              <input
                id="email-confirm-code"
                autoFocus
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full rounded-xl border border-white/15 bg-black/25 px-3 py-3 text-center font-mono text-lg tracking-[.45em] text-slate-100 outline-none placeholder:text-slate-600 focus:border-indigo-400"
              />
              <button type="submit" disabled={busy || code.length !== 6} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-400 py-2.5 text-[13px] font-bold text-slate-950 transition-colors hover:bg-indigo-300 disabled:cursor-not-allowed disabled:opacity-50">
                {busy ? <LoaderCircle size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}Подтвердить
              </button>
            </form>
            {message && <div role="status" className="mt-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-[11.5px] text-emerald-300">{message}</div>}
            {error && <div role="alert" className="mt-2 rounded-xl bg-rose-500/15 px-3 py-2 text-[11.5px] text-rose-300">{error}</div>}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
              <button type="button" disabled={busy} onClick={() => { void resend(); }} className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-[11.5px] font-semibold text-indigo-200 hover:bg-white/5 disabled:opacity-50">
                {busy ? <LoaderCircle size={13} className="animate-spin" /> : <Send size={13} />}Отправить код ещё раз
              </button>
              <button type="button" onClick={close} className="rounded-lg border border-slate-600 px-3 py-1.5 text-[11.5px] font-semibold text-slate-200 hover:bg-white/5">Напомнить позже</button>
            </div>
          </>
        )}
      </section>
    </div>,
    document.body,
  );
}
