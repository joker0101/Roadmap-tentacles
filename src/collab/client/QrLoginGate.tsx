'use client';

import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { api, sendJson } from './api';

/** Phone opened the QR link (…/#login=TOKEN): sign in to the same account and open the app. */
export function QrLoginGate() {
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const [message, setMessage] = useState('');
  useEffect(() => {
    const tokenValue = new URLSearchParams(window.location.hash.slice(1)).get('login');
    if (!tokenValue) return;
    setState('busy');
    const agent = navigator.userAgent;
    const deviceName = /iPad|Tablet/i.test(agent) ? 'Планшет' : /iPhone|Android|Mobile/i.test(agent) ? 'Телефон' : 'Устройство';
    void api('devices/qr-login', sendJson('POST', { token: tokenValue, deviceName }))
      .then(() => { window.history.replaceState(null, '', '/'); window.location.reload(); })
      .catch((e) => { setState('error'); setMessage(e instanceof Error ? e.message : 'Не удалось войти по QR-коду.'); window.history.replaceState(null, '', '/'); });
  }, []);
  if (state === 'idle') return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#09111d]/95 p-6 text-center text-slate-100">
      <div className="max-w-sm space-y-3">
        <img src="/icons/tentacles-logo.svg" alt="" className="mx-auto h-16 w-16" />
        {state === 'busy' ? <p className="flex items-center justify-center gap-2 text-sm"><LoaderCircle size={16} className="animate-spin" />Входим в ваш аккаунт…</p>
          : <><p className="rounded-xl bg-rose-500/15 p-3 text-sm text-rose-200">{message}</p>
            <button type="button" className="rounded-xl bg-indigo-400 px-4 py-2 text-sm font-bold text-slate-950" onClick={() => setState('idle')}>Продолжить</button></>}
      </div>
    </div>
  );
}
