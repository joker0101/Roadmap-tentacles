'use client';

import { useEffect, useState } from 'react';
import { api, sendJson } from './api';
import { primary, Problem, secondary, useAction } from './EncryptionTab';
import { keyStatus, loadKeys, sealMyKeyFor } from './keyring';

export type RequestRef = { token: string } | { code: string } | { id: string };
interface View { id: string; purpose: 'login' | 'reset'; device: string; region: string; ip: string; publicKey: string }

/** Устройство с активной сессией решает, пустить ли новое. Ключ запечатан на новое устройство, сервер его не видит. */
export function ApproveDevice({ by, onClose }: { by: RequestRef; onClose: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [done, setDone] = useState('');
  const { busy, error, run } = useAction();
  const key = JSON.stringify(by);
  useEffect(() => { void run(async () => { await loadKeys(); setView(await api<View>('devices/approve/view', sendJson('POST', JSON.parse(key)))); }); }, [key, run]);
  const decide = (accept: boolean) => run(async () => {
    const sealedKey = accept && view ? await sealMyKeyFor(view.publicKey) : undefined;
    await api('devices/approve', sendJson('POST', { ...by, accept, sealedKey }));
    setDone(accept ? (view?.purpose === 'reset' ? 'Готово. Задайте новый пароль на новом устройстве. Это устройство затем попросит войти заново.' : 'Готово. Новое устройство вошло в ваш аккаунт.') : 'Отклонено. Новое устройство не вошло.');
  });
  if (done) return <div className="space-y-3"><p className="text-[13px]">{done}</p><button type="button" className={primary} onClick={onClose}>Закрыть</button></div>;
  return <div className="space-y-3" data-testid="approve-device">
    {view && <>
      <h2 className="text-[15px] font-bold">{view.purpose === 'reset' ? 'Разрешить задать новый пароль?' : 'Войти на новом устройстве?'}</h2>
      <p className="rounded-xl bg-white/5 p-3 text-[13px]">{view.device}<br />Регион: {view.region}<br />IP: {view.ip}</p>
      <p className="text-[12px] leading-relaxed text-amber-200">Подтверждайте, только если сами сейчас открыли этот код. {view.purpose === 'reset' ? 'Человек с тем устройством получит полный доступ к аккаунту.' : 'То устройство увидит все ваши карты и чаты.'}</p>
      {keyStatus() === 'locked' && <p className="text-[12px] text-slate-300">На этом устройстве зашифрованные данные закрыты, поэтому новое устройство попросит пароль или секретное слово.</p>}
      <div className="flex gap-2"><button type="button" className={primary} disabled={busy} onClick={() => { void decide(true); }}>{view.purpose === 'reset' ? 'Разрешить' : 'Да, войти'}</button><button type="button" className={secondary} disabled={busy} onClick={() => { void decide(false); }}>Отклонить</button></div>
    </>}
    {!view && !error && <p className="text-[13px] text-slate-400">Проверяем код…</p>}
    <Problem>{error}</Problem>
    {error && !view && <button type="button" className={secondary} onClick={onClose}>Закрыть</button>}
  </div>;
}
