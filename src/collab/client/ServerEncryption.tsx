'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Copy, Lock, ShieldCheck, X } from 'lucide-react';
import { api, copyText } from './api';
import { body, caption, card, primary, Problem, secondary, Spin, useAction } from './EncryptionTab';
import { confirmRecoverySaved, createRecoveryKey } from './keyring';

interface State {
  running: boolean; step: string; done: number; total: number; error: string | null; waitingOwners: number; encryptedAt: string | null; key: { version: number; saved: boolean } | null;
  counts: { maps: number; mapsSealed: number; chats: number; chatsSealed: number; users: number; usersRecoverable: number; openArchives: number; support: number };
}
type Stage = 'closed' | 'warning' | 'work' | 'key';

/** Владелец: «Зашифровать» → ответственность → миграция → ключ словами. Ключ показывается один раз. */
export function ServerEncryption() {
  const [state, setState] = useState<State | null>(null);
  const [stage, setStage] = useState<Stage>('closed');
  const [onlyKey, setOnlyKey] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const load = useCallback(async () => { const s = await api<State>('keys/encrypt-server'); setState(s); return s; }, []);
  useEffect(() => { void run(async () => { await load(); }); }, [load, run]);
  useEffect(() => {
    if (!state?.running) return;
    const timer = setInterval(() => { void load().catch(() => {}); }, 1200);
    return () => clearInterval(timer);
  }, [state?.running, load]);
  // Слова есть только в памяти этой вкладки: случайно закрыть её нельзя.
  useEffect(() => {
    if (!phrase) return;
    const stop = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, [phrase]);
  const started = useRef(false);
  useEffect(() => { if (stage === 'work' && started.current && state && !state.running) setStage('key'); }, [stage, state]);

  if (!state) return <Problem>{error}</Problem>;
  const active = Boolean(state.encryptedAt) && !state.running && state.counts.maps === state.counts.mapsSealed && state.counts.chats === state.counts.chatsSealed;
  const ready = () => run(async () => {
    const phraseMade = onlyKey || !state.key?.saved;
    if (phraseMade) { setPhrase(await createRecoveryKey()); setCopied(false); setSaved(false); }
    if (onlyKey) { setStage('key'); await load(); return; }
    setStage('work'); started.current = false;
    try { setState(await api<State>('keys/encrypt-server', { method: 'POST' })); started.current = true; }
    catch (e) { setStage(phraseMade ? 'key' : 'warning'); throw e; }
  });
  const close = () => run(async () => {
    if (phrase) await confirmRecoverySaved();
    setPhrase(''); setStage('closed'); await load();
    window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
    window.dispatchEvent(new CustomEvent('tentacles:keys-changed'));
    window.dispatchEvent(new CustomEvent('tentacles:sync-now'));
  });
  const canClose = !phrase || (copied && saved);

  return <div className={card} data-testid="server-encryption">
    <div className={`${caption} flex items-center gap-1.5`}><ShieldCheck size={13} />Шифрование сервера · только владелец</div>
    {active ? <p className="text-[13px] font-bold text-emerald-300"><Check size={14} className="mr-1 inline" />Сервер зашифрован</p>
      : <div className="flex gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[12.5px] font-semibold text-amber-200"><AlertTriangle size={15} className="mt-0.5 shrink-0" />Шифрование сервера не активировано</div>}
    <p className={body}>Карты: {state.counts.mapsSealed} из {state.counts.maps}. Чаты: {state.counts.chatsSealed} из {state.counts.chats}. Пользователей, которым можно помочь ключом: {state.counts.usersRecoverable} из {state.counts.users}.</p>
    {state.counts.usersRecoverable < state.counts.users && <p className="text-[11px] text-slate-400">Остальным нужно один раз войти: тогда появится копия их ключа.</p>}
    {state.key && !state.key.saved && !phrase && <p className="text-[12px] font-semibold text-rose-300">Ключ создан, но вы не подтвердили, что сохранили его. Если слов у вас нет, создайте новый ключ.</p>}
    <div className="flex flex-wrap gap-2">
      {!active && <button type="button" data-testid="encrypt-server" className={primary} disabled={busy || state.running} onClick={() => { setOnlyKey(false); setStage('warning'); }}>{state.running ? <Spin /> : <Lock size={14} />}{state.running ? `Шифруем: ${state.step}` : 'Зашифровать'}</button>}
      {state.key && <button type="button" className={secondary} disabled={busy || state.running} onClick={() => { setOnlyKey(true); setStage('warning'); }}>Создать новый ключ</button>}
    </div>
    {stage === 'closed' && <Problem>{error || state.error}</Problem>}

    {stage !== 'closed' && createPortal(<div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 p-3" role="dialog" aria-modal="true" aria-label="Шифрование сервера" onPointerDown={(e) => e.stopPropagation()}>
      <div className="thin-scroll max-h-[94vh] w-full max-w-xl space-y-3 overflow-y-auto rounded-2xl border border-indigo-400/40 bg-[#0f1a2c] p-5 text-slate-100 shadow-2xl">
        {stage === 'warning' && <>
          <h2 className="text-base font-bold">{onlyKey ? 'Новый ключ владельца' : 'Вы отвечаете за ключ'}</h2>
          <div className="space-y-2 text-[13px] leading-relaxed text-slate-300">
            {onlyKey ? <p>Прежние слова перестанут подходить. Копия ключа каждого пользователя обновится, когда он войдёт. До этого помочь ему новым ключом нельзя.</p> : <>
              <p>Все карты, чаты и файлы на сервере станут шифртекстом. Перед началом программа сама сделает копию базы.</p>
              <p>Опубликованные ссылки перестанут работать, их нужно будет создать заново. Не выключайте сервер до конца работы.</p>
              <p>Прежние бэкапы и копия, которую программа сделает сейчас, останутся открытыми. Когда убедитесь, что всё работает, удалите их сами.</p></>}
            {(onlyKey || !state.key?.saved) && <p>В конце вы увидите ключ: 24 слова. Он нужен, чтобы вернуть доступ пользователю, потерявшему всё. На сервере ключа нет, второй раз его не покажут, и восстановить его нельзя.</p>}
            <p>Кто знает ключ и имеет доступ к серверу, тот может прочитать данные всех пользователей.</p>
          </div>
          <Problem>{error}</Problem>
          <div className="flex gap-2"><button type="button" className={primary} disabled={busy} onClick={() => { void ready(); }}>{busy && <Spin />}Готов!</button><button type="button" className={secondary} onClick={() => setStage('closed')}>Отмена</button></div>
        </>}
        {stage === 'work' && <div className="space-y-3 py-4 text-center" role="status">
          <h2 className="text-base font-bold">Шифруем сервер</h2><p className="text-[13px]">{state.step || 'Начинаем'}</p>
          <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-indigo-400 transition-all" style={{ width: `${state.total ? Math.round((state.done / state.total) * 100) : 4}%` }} /></div>
          <p className="text-[11.5px] text-slate-400">Не закрывайте вкладку: после этого появится ключ.</p>
        </div>}
        {stage === 'key' && <>
          <div className="flex items-start gap-2"><h2 className="flex-1 text-lg font-bold">{onlyKey ? 'Новый ключ создан' : error || state.error ? 'Шифрование не закончено' : 'Сервер зашифрован!'}</h2>
            <button type="button" aria-label="Закрыть" data-testid="owner-key-close" disabled={!canClose || busy} title={canClose ? 'Закрыть' : 'Скопируйте ключ и поставьте галочку'} onClick={() => { void close(); }} className="rounded-lg p-1.5 hover:bg-white/10 disabled:opacity-25"><X size={18} /></button></div>
          <Problem>{error || state.error}</Problem>
          {!onlyKey && state.waitingOwners > 0 && <p className={body}>У {state.waitingOwners} карт старая история версий ещё открыта: её закроет владелец карты кнопкой «Зашифровать мои карты».</p>}
          {phrase ? <>
            <p className="rounded-xl border-2 border-amber-400 bg-amber-400/15 p-3 text-[16px] font-bold leading-snug text-amber-100">Сделайте ДВЕ копии ключа на разных носителях и храните в РАЗНЫХ местах. Одна копия — единственная точка отказа: при её потере восстановление пользователей станет невозможным.</p>
            <ol data-testid="owner-key-words" onCopy={(e) => { const all = window.getSelection()?.containsNode(e.currentTarget.lastElementChild!, true) && window.getSelection()?.containsNode(e.currentTarget.firstElementChild!, true); if (all) { e.preventDefault(); e.clipboardData.setData('text/plain', phrase); setCopied(true); setCopyError(''); } }} className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/15 bg-black/30 p-3 font-mono text-[13px] sm:grid-cols-4">{phrase.split(' ').map((w, i) => <li key={i}><span className="mr-1.5 text-slate-500">{i + 1}.</span>{w}</li>)}</ol>
            <button type="button" className={primary} onClick={() => { setCopyError(''); void copyText(phrase).then(() => setCopied(true), () => setCopyError('Браузер запретил копирование. Выделите слова мышью и нажмите Ctrl+C.')); }}><Copy size={14} />{copied ? 'Скопировано' : 'Скопировать в буфер'}</button>
            <Problem>{copyError}</Problem>
            <label className="flex gap-2 text-[13px]"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />Я сохранил ключ в двух экземплярах в разных местах</label>
            <p className="text-[11.5px] text-slate-400">Окно закроется, когда вы скопируете ключ и поставите галочку. После этого ключ больше не показывается. Не храните его на этом сервере.</p>
          </> : <p className={body}>Ключ владельца прежний: слова, которые вы сохранили раньше, действуют.</p>}
        </>}
      </div>
    </div>, document.body)}
  </div>;
}
