'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { LoaderCircle, RefreshCw } from 'lucide-react';
import { openHandedKey, pollLoginRequest, startLoginRequest, type LoginRequest, type PollResult } from './login-request';

/** Новое устройство показывает QR и код. Подтверждает устройство, где вы уже вошли. */
export function QrRequest<T extends PollResult>({ purpose, login, onApproved }: { purpose: 'login' | 'reset'; login?: string; onApproved: (result: T, key: Uint8Array | null) => Promise<void> }) {
  const [request, setRequest] = useState<LoginRequest | null>(null);
  const [image, setImage] = useState('');
  const [state, setState] = useState<'waiting' | 'denied' | 'expired' | 'approved'>('waiting');
  const [error, setError] = useState('');
  const done = useRef(onApproved); done.current = onApproved;
  const start = useCallback(async () => {
    setError(''); setState('waiting'); setRequest(null);
    try {
      const made = await startLoginRequest(purpose, login);
      setImage(await QRCode.toDataURL(made.url, { errorCorrectionLevel: 'M', margin: 1, width: 480, color: { dark: '#0b1420', light: '#ffffff' } }));
      setRequest(made);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось создать QR-код.'); }
  }, [purpose, login]);
  useEffect(() => { void start(); }, [start]);
  useEffect(() => {
    if (!request || state !== 'waiting') return;
    let alive = true, busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      void pollLoginRequest<T>(request).then(async (r) => {
        if (!alive || r.status === 'waiting') return;
        setState(r.status);
        if (r.status === 'approved') await done.current(r, await openHandedKey(request, r.sealedKey));
      }).catch((e: unknown) => { if (alive && e instanceof Error && state !== 'waiting') setError(e.message); }).finally(() => { busy = false; });
    }, 2000);
    return () => { alive = false; clearInterval(timer); };
  }, [request, state]);
  return <div className="flex flex-col items-center gap-2 text-center" data-testid="qr-request">
    {!request && !error && <LoaderCircle size={20} className="animate-spin" />}
    {request && state === 'waiting' && <>
      <img src={image} alt="QR-код для входа" className="h-52 w-52 rounded-2xl bg-white p-2" />
      <p className="text-[12px] leading-relaxed">Наведите на код камеру телефона, где вы уже вошли, и подтвердите. Или введите код в кабинете, вкладка «Устройства»:</p>
      <b data-testid="qr-code-text" className="font-mono text-lg tracking-widest">{request.code}</b>
      <p className="text-[10.5px] opacity-60">Действует 5 минут. Если вы нигде не вошли, этот способ не сработает: используйте пароль, секретное слово или поддержку.</p>
    </>}
    {state === 'approved' && <p className="text-[12.5px]">Подтверждено.</p>}
    {(state === 'denied' || state === 'expired' || error) && <>
      <p role="alert" className="text-[12.5px] text-rose-300">{error || (state === 'denied' ? 'На другом устройстве нажали «Отклонить».' : 'Код истёк.')}</p>
      <button type="button" onClick={() => { void start(); }} className="flex items-center gap-1 rounded-xl border border-current/30 px-3 py-1.5 text-[12px] font-semibold"><RefreshCw size={12} />Новый код</button>
    </>}
  </div>;
}
