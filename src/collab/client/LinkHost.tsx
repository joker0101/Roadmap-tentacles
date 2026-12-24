'use client';

import { useEffect, useState } from 'react';
import { api, sendJson } from './api';
import { ApproveDevice } from './ApproveDevice';
import { AuthPanel } from './AuthPanel';
import { primary, Problem, secondary, useAction } from './EncryptionTab';
import { Dialog } from './KeysHost';

const LINKS = {
  'not-me': { title: 'Это были не вы?', text: 'Мы отключим пароль и все устройства. Потом зададите новый пароль: кодом из письма, секретным словом или через поддержку.', button: 'Это не я, закрыть доступ' },
  'email-undo': { title: 'Вернуть прежнюю почту?', text: 'Прежняя почта вернётся. Пароль и все устройства отключим, чтобы тот, кто сменил почту, не вошёл снова.', button: 'Вернуть почту' },
  'confirm-email': { title: 'Подтвердить почту?', text: 'Этот адрес станет почтой вашего аккаунта. На прежний придёт письмо, по которому смену можно отменить 48 часов.', button: 'Подтвердить' },
  'cancel-recovery': { title: 'Отменить восстановление?', text: 'Запрос закроется, владелец сервера не сможет его продолжить. Ваш пароль и данные не изменятся.', button: 'Отменить восстановление' },
} as const;
type Kind = keyof typeof LINKS;
const FIXED = ['approve', 'recover-code', ...Object.keys(LINKS)];

/** Ссылки из писем и QR. Действие выполняется по кнопке: почтовый сканер, открывший ссылку, ничего не изменит. */
export function LinkHost() {
  const [link, setLink] = useState<{ kind: string; value: string } | null>(null);
  const [done, setDone] = useState('');
  const [login, setLogin] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    const read = () => {
      const hash = new URLSearchParams(window.location.hash.slice(1)), kind = FIXED.find((k) => hash.has(k));
      if (!kind) return;
      setDone(''); setLogin(null); setLink({ kind, value: hash.get(kind)! });
      window.history.replaceState(null, '', window.location.pathname);
      void api<{ signedIn: boolean }>('auth/status').then((s) => setSignedIn(s.signedIn), () => setSignedIn(false));
    };
    read(); window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  if (!link) return null;
  const close = () => setLink(null);
  const recover = login ?? (link.kind === 'recover-code' ? link.value : null);
  if (recover !== null) return <Dialog title="Вход в ТЕНТАКЛИ" onClose={close}>{done && <p className="text-[12.5px]">{done}</p>}<AuthPanel accent="#818cf8" recoverLogin={link.kind === 'recover-code' ? recover : undefined} initialTab="forgot" onDone={() => { window.location.replace('/'); }} /></Dialog>;
  if (link.kind === 'approve') return <Dialog title="Вход на другом устройстве" onClose={close}>
    {signedIn === null ? <p className="text-[13px]">Загружаем…</p> : signedIn ? <ApproveDevice by={{ token: link.value }} onClose={close} />
      : <div className="space-y-3 text-[13px] leading-relaxed"><p>На этом устройстве вы не вошли, поэтому подтвердить вход отсюда нельзя.</p><p>Откройте ссылку там, где вы уже вошли, или войдите на новом устройстве паролем.</p><button type="button" className={secondary} onClick={close}>Закрыть</button></div>}
  </Dialog>;
  const kind = link.kind as Kind, info = LINKS[kind];
  return <Dialog title={info.title} onClose={close}>
    {done ? <><p className="text-[13px] leading-relaxed">{done}</p><button type="button" className={primary} onClick={close}>Закрыть</button></> : <>
      <p className="text-[13px] leading-relaxed text-slate-300">{info.text}</p>
      <div className="flex gap-2"><button type="button" className={primary} disabled={busy} onClick={() => { void run(async () => {
        const r = await api<{ login?: string | null; sentTo?: string | null; emailMasked?: string | null }>(`auth/link/${kind}`, sendJson('POST', { token: link.value }));
        window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
        if (kind === 'not-me' || kind === 'email-undo') { setDone(`Доступ закрыт.${r.sentTo ? ` Код для нового пароля отправлен на ${r.sentTo}.` : ''} Задайте новый пароль: «Не могу войти».`); setLogin(r.login ?? ''); return; }
        setDone(kind === 'confirm-email' ? `Почта ${r.emailMasked ?? ''} подтверждена.` : 'Запрос закрыт. Если вы его не отправляли, смените пароль.');
      }); }}>{info.button}</button><button type="button" className={secondary} onClick={close}>Не сейчас</button></div>
      <Problem>{error}</Problem>
    </>}
  </Dialog>;
}
