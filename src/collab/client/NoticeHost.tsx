'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X } from 'lucide-react';
import type { AppNotice } from '../protocol';
import { api } from './api';
import { ApproveDevice } from './ApproveDevice';
import { confirmAction } from './Confirm';
import { primary, Problem, secondary, useAction } from './EncryptionTab';
import { Dialog } from './KeysHost';

/** Уведомления о входах, паролях и восстановлении: видны на всех устройствах, где вы вошли. */
export function NoticeHost() {
  const [list, setList] = useState<AppNotice[]>([]);
  const [approve, setApprove] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const { busy, error, run } = useAction();
  const load = useCallback(async () => {
    const { signedIn } = await api<{ signedIn: boolean }>('auth/status');
    setList(signedIn ? (await api<{ notices: AppNotice[] }>('account/notices')).notices.filter((n) => !n.read && !(n.kind.startsWith('approve') && Date.now() - Date.parse(n.createdAt) > 5 * 60_000)) : []);
  }, []);
  useEffect(() => {
    setMounted(true);
    const go = () => { if (!document.hidden) void load().catch(() => {}); };
    go(); const timer = setInterval(go, 10_000);
    window.addEventListener('tentacles:auth-changed', go); window.addEventListener('tentacles:account-event', go); document.addEventListener('visibilitychange', go);
    return () => { clearInterval(timer); window.removeEventListener('tentacles:auth-changed', go); window.removeEventListener('tentacles:account-event', go); document.removeEventListener('visibilitychange', go); };
  }, [load]);
  const read = async (n: AppNotice) => { setList((l) => l.filter((x) => x.id !== n.id)); await api(`account/notices/${n.id}`, { method: 'POST' }); };
  if (!mounted) return null;
  if (approve) return <Dialog title="Подтверждение" onClose={() => setApprove(null)}><ApproveDevice by={{ id: approve }} onClose={() => setApprove(null)} /></Dialog>;
  const n = list[0];
  if (!n) return null;
  const mine = n.kind === 'login' || n.kind === 'password';
  return createPortal(<div data-testid="app-notice" role="alert" className="fixed bottom-20 right-3 z-[84] w-[min(380px,94vw)] space-y-2 rounded-2xl border border-amber-400/50 bg-[#141f33] p-3.5 text-slate-100 shadow-2xl" onPointerDown={(e) => e.stopPropagation()}>
    <div className="flex items-start gap-2"><Bell size={15} className="mt-0.5 shrink-0 text-amber-300" /><b className="flex-1 text-[13px]">{n.title}</b><button type="button" aria-label="Скрыть" onClick={() => { void run(() => read(n)); }} className="rounded p-0.5 text-slate-400 hover:text-white"><X size={14} /></button></div>
    <p className="whitespace-pre-line text-[12px] leading-relaxed text-slate-300">{n.text}</p>
    <div className="flex flex-wrap gap-2">
      {n.kind.startsWith('approve') && n.refId && <button type="button" className={primary} onClick={() => { setApprove(n.refId); void run(() => read(n)); }}>Проверить запрос</button>}
      {n.kind === 'desk' && n.refId && <button type="button" className={primary} disabled={busy} onClick={() => { void run(async () => { await api(`keys/cancel/${n.refId}`, { method: 'POST' }); await read(n); }); }}>Отменить восстановление</button>}
      {n.kind === 'mention' && n.refId && <button type="button" className={primary} onClick={() => { window.dispatchEvent(new CustomEvent('tentacles:open-map', { detail: { id: n.refId } })); void run(() => read(n)); }}>Открыть карту</button>}
      {n.kind === 'desk-new' && <button type="button" className={primary} onClick={() => { window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: 'encryption' } })); void run(() => read(n)); }}>Открыть запрос</button>}
      {mine && <><button type="button" className={secondary} disabled={busy} onClick={() => { void run(() => read(n)); }}>Это я</button>
        <button type="button" className={secondary} disabled={busy} onClick={() => { void (async () => {
          if (!(await confirmAction({ title: 'Это не вы?', text: 'Все остальные устройства выйдут из аккаунта. Затем сразу задайте новый пароль.', confirmText: 'Отключить остальные', danger: true }))) return;
          await run(async () => { await api('account/not-me', { method: 'POST' }); await read(n); window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: 'security' } })); });
        })(); }}>Это не я</button></>}
    </div>
    <Problem>{error}</Problem>
  </div>, document.body);
}
