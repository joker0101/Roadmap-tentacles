'use client';

import dynamic from 'next/dynamic';
import { AccountCabinet } from '@/collab/client/AccountCabinet';
import { QrLoginGate } from '@/collab/client/QrLoginGate';
import { ConfirmHost } from '@/collab/client/Confirm';
import { EmailConfirmationHost } from '@/collab/client/EmailConfirmationHost';
import { KeysHost } from '@/collab/client/KeysHost';

const OriginalEditor = dynamic(() => import('@/legacy/App').then((m) => m.App), { ssr: false, loading: () => <div className="grid h-screen place-items-center text-sm text-slate-400">Загружаем карту…</div> });

export default function HomePage() {
  return <>
    <OriginalEditor />
    <AccountCabinet />
    <QrLoginGate />
    <ConfirmHost />
    <EmailConfirmationHost />
    <KeysHost />
  </>;
}
