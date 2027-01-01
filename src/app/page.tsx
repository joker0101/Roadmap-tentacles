'use client';

import dynamic from 'next/dynamic';
import { AccountCabinet } from '@/collab/client/AccountCabinet';
import { QrLoginGate } from '@/collab/client/QrLoginGate';
import { ConfirmHost } from '@/collab/client/Confirm';
import { EmailConfirmationHost } from '@/collab/client/EmailConfirmationHost';
import { bootStore } from '@/collab/client/store';
import { KeysHost } from '@/collab/client/KeysHost';
import { NoticeHost } from '@/collab/client/NoticeHost';
import { SurveyHost } from '@/collab/client/SurveyModal';
import { LinkHost } from '@/collab/client/LinkHost';

const OriginalEditor = dynamic(async () => {
  // Карты на устройстве зашифрованы: сначала открываем их, потом запускаем редактор.
  await bootStore();
  return (await import('@/legacy/App')).App;
}, { ssr: false, loading: () => <div className="grid h-screen place-items-center text-sm text-slate-400">Загружаем карту…</div> });

export default function HomePage() {
  return <>
    <OriginalEditor />
    <AccountCabinet />
    <QrLoginGate />
    <ConfirmHost />
    <EmailConfirmationHost />
    <KeysHost />
    <NoticeHost />
    <SurveyHost />
    <LinkHost />
  </>;
}
