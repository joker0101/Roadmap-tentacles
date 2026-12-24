'use client';

import { useEffect, useState } from 'react';
import { BellRing, Download } from 'lucide-react';
import { primary, Problem, secondary, useAction } from './EncryptionTab';
import { disablePush, enablePush, iosNeedsInstall, isInstalled, pushStatus, type PushStatus } from './push';

const PUSH_TEXT: Record<PushStatus, string> = {
  on: 'Включены. Когда вас упомянут, придёт сообщение «Вас упомянули» без имени, названия карты и текста.',
  off: 'Когда вас упомянут, придёт сообщение «Вас упомянули» без имени, названия карты и текста.',
  blocked: 'Уведомления запрещены в настройках браузера. Разрешите их для этого сайта и откройте раздел снова.',
  'needs-install': 'На iPhone и iPad уведомления работают после добавления программы на экран «Домой».',
  unsupported: 'Этот браузер не поддерживает уведомления. Нужен вход по HTTPS и современный браузер.',
};

/** Установка на экран и уведомления: настройки именно этого браузера. */
export function ThisDevice() {
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [push, setPush] = useState<PushStatus | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    const sync = () => { setCanInstall(Boolean(window.__tentaclesInstallPrompt)); setInstalled(isInstalled()); };
    sync(); window.addEventListener('tentacles:install-ready', sync);
    void run(async () => setPush(await pushStatus()));
    return () => window.removeEventListener('tentacles:install-ready', sync);
  }, [run]);
  const install = () => run(async () => {
    const ask = window.__tentaclesInstallPrompt; if (!ask) return;
    await ask.prompt(); await ask.userChoice;
    window.__tentaclesInstallPrompt = null; setCanInstall(false);
  });
  return <section data-testid="this-device" className="space-y-4 rounded-2xl border border-white/10 bg-white/[.03] p-4">
    <h3 className="text-[13px] font-bold">Это устройство</h3>
    <div className="flex flex-wrap items-center gap-3"><Download size={17} className="text-cyan-300" /><div className="min-w-[200px] flex-1 text-[12px] leading-relaxed text-slate-300"><b className="block text-slate-100">Установить как приложение</b>
      {installed ? 'Программа уже открыта как приложение.' : canInstall ? 'Откроется в отдельном окне, значок появится на экране.' : iosNeedsInstall() ? 'В Safari нажмите «Поделиться», затем «На экран Домой».' : 'В меню браузера выберите «Установить приложение» или «Добавить на главный экран».'}</div>
      {canInstall && !installed && <button type="button" data-testid="install-app" className={primary} disabled={busy} onClick={() => { void install(); }}>Установить</button>}</div>
    <div className="flex flex-wrap items-center gap-3"><BellRing size={17} className="text-cyan-300" /><div className="min-w-[200px] flex-1 text-[12px] leading-relaxed text-slate-300"><b className="block text-slate-100">Уведомления об упоминаниях</b><span data-testid="push-status" data-state={push ?? ''}>{push ? PUSH_TEXT[push] : 'Проверяем…'}</span></div>
      {push === 'off' && <button type="button" data-testid="push-on" className={primary} disabled={busy} onClick={() => { void run(async () => setPush(await enablePush())); }}>Включить</button>}
      {push === 'on' && <button type="button" data-testid="push-off" className={secondary} disabled={busy} onClick={() => { void run(async () => setPush(await disablePush())); }}>Выключить</button>}</div>
    <Problem>{error}</Problem>
  </section>;
}
