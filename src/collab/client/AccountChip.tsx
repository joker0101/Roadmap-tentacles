'use client';

import { useCallback, useEffect, useState } from 'react';
import { LogIn } from 'lucide-react';
import type { Directory } from '../protocol';
import { api } from './api';
import { Avatar } from './Avatar';
import { openAccount } from './AccountCabinet';

/** Round avatar button: opens the personal cabinet (or the sign-in window when signed out). */
export function AccountChip({ compact = false, className = '' }: { compact?: boolean; className?: string }) {
  const [dir, setDir] = useState<Directory | null>(null);
  const [badge, setBadge] = useState(0);
  const load = useCallback(async () => {
    try {
      const data = await api<Directory>('directory');
      setDir(data);
      if (data.profile) {
        const b = await api<{ unreadReplies: number; openForAdmin: number }>('support/badge').catch(() => null);
        setBadge(b ? b.unreadReplies + b.openForAdmin : 0);
      } else setBadge(0);
    } catch { /* offline */ }
  }, []);
  useEffect(() => {
    void load();
    const onAuth = () => { void load(); };
    window.addEventListener('tentacles:auth-changed', onAuth);
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { window.removeEventListener('tentacles:auth-changed', onAuth); clearInterval(timer); };
  }, [load]);

  const profile = dir?.profile;
  return (
    <button type="button" data-testid="account-chip" onClick={() => openAccount(badge ? 'support' : undefined)} onPointerDown={(e) => e.stopPropagation()}
      title={profile ? 'Личный кабинет: аватарка, пароль, устройства, поддержка' : 'Войти или создать аккаунт'}
      className={`relative flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-900/70 py-0.5 pl-0.5 text-xs font-semibold text-slate-100 backdrop-blur-md transition-colors hover:border-indigo-400/60 ${compact ? 'pr-0.5' : 'pr-2.5'} ${className}`}>
      {profile ? <Avatar id={profile.id} name={profile.name} color={profile.color} avatar={profile.avatar} size={compact ? 24 : 28} />
        : <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-400/25 text-indigo-200"><LogIn size={14} /></span>}
      {!compact && <span className="max-w-[140px] truncate">{profile ? profile.name : 'Войти'}</span>}
      {badge > 0 && <span className="absolute -right-1 -top-1 min-w-[16px] rounded-full bg-rose-500 px-1 text-center text-[9px] font-bold leading-4 text-white">{badge}</span>}
    </button>
  );
}
