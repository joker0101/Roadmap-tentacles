'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Database, LoaderCircle, RefreshCw } from 'lucide-react';
import type { AccountInfo } from '../protocol';
import { api, sendJson } from './api';
import { appLogText, clearAppLog, readAppLog } from './app-log';

/* Вкладки кабинета: «Журнал безопасности» (для всех) и «Бэкапы» (только владелец). */

interface SecurityEvent {
  at: string;
  type: string;
  login?: string | null;
  ip?: string | null;
  device?: string | null;
  detail?: string | null;
}
interface JournalData { scope: 'all' | 'own'; events: SecurityEvent[]; logins: SecurityEvent[] }

interface BackupFile { file: string; sizeBytes: number; createdAt: string }
interface BackupInfo {
  serviceRunning: boolean;
  autoEveryHours: number;
  lastAutoAt: string | null;
  nextAutoAt: string | null;
  databases: BackupFile[];
  attachments: BackupFile[];
}

const EVENT_LABEL: Record<string, { text: string; tone: 'ok' | 'warn' | 'bad' | 'info' }> = {
  login_ok: { text: 'Вход выполнен', tone: 'ok' },
  login_fail: { text: 'Неудачная попытка входа', tone: 'warn' },
  login_blocked: { text: 'Вход заблокирован (5 неудачных попыток)', tone: 'bad' },
  owner_login_ok: { text: 'Вход владельца', tone: 'ok' },
  owner_login_fail: { text: 'Неверный код владельца', tone: 'warn' },
  owner_login_blocked: { text: 'Код владельца заблокирован', tone: 'bad' },
  recover_ok: { text: 'Пароль восстановлен', tone: 'ok' },
  recover_fail: { text: 'Неудачное восстановление пароля', tone: 'warn' },
  settings_changed: { text: 'Изменены настройки входа', tone: 'info' },
  access_denied: { text: 'Попытка доступа к чужой карте', tone: 'bad' },
  encryption_keys: { text: 'Ключи шифрования', tone: 'info' },
  recovery_request: { text: 'Запрос на восстановление доступа', tone: 'warn' },
  recovery_consent: { text: 'Согласие на восстановление', tone: 'warn' },
  recovery_declined: { text: 'Отказ от восстановления', tone: 'info' },
  new_device: { text: 'Вход с нового устройства', tone: 'warn' },
  not_me: { text: '«Это не я»: доступ закрыт', tone: 'bad' },
  sessions_revoked: { text: 'Отключены устройства', tone: 'warn' },
  password_set: { text: 'Задан новый пароль', tone: 'warn' },
  email_changed: { text: 'Сменена почта', tone: 'warn' },
  email_rollback: { text: 'Возвращена прежняя почта', tone: 'warn' },
  recover_code: { text: 'Запрошен код для сброса пароля', tone: 'info' },
  qr_approved: { text: 'Подтверждено новое устройство', tone: 'ok' },
  qr_denied: { text: 'Новое устройство отклонено', tone: 'warn' },
  comment_deleted: { text: 'Удалён комментарий', tone: 'info' },
  owner_key_used: { text: 'Использован ключ владельца', tone: 'bad' },
  recovery_cancelled: { text: 'Восстановление отменено', tone: 'info' },
  recovery_checks: { text: 'Владелец сверил ответы', tone: 'info' },
  recovery_wait_skipped: { text: 'Ожидание пропущено', tone: 'warn' },
  recovery_rejected: { text: 'Восстановление отклонено', tone: 'info' },
  recovery_view_open: { text: 'Владелец открыл просмотр данных', tone: 'bad' },
  recovery_view_close: { text: 'Просмотр данных закрыт', tone: 'warn' },
  recovery_pressed: { text: 'Владелец восстановил доступ', tone: 'warn' },
  recovery_code_sent: { text: 'Отправлен код восстановления', tone: 'warn' },
  recovery_code_used: { text: 'Код восстановления введён', tone: 'warn' },
  recovery_key_saved: { text: 'Владелец сохранил ключ', tone: 'ok' },
  server_encrypt_start: { text: 'Начато шифрование сервера', tone: 'info' },
  server_encrypt_done: { text: 'Сервер зашифрован', tone: 'ok' },
  recovery_escrow_read: { text: 'Владелец открыл копию ключа', tone: 'warn' },
  recovery_done: { text: 'Доступ восстановлен через поддержку', tone: 'warn' },
  recovery_key_created: { text: 'Ключ восстановления сервера', tone: 'warn' },
  ai_content: { text: 'ИИ прочитал содержимое', tone: 'info' },
  backup_run: { text: 'Запущен бэкап', tone: 'info' },
  backup_restore: { text: 'Восстановление из бэкапа', tone: 'warn' },
};
const TONE_CLASS = { ok: 'text-emerald-300', warn: 'text-amber-300', bad: 'text-rose-300', info: 'text-sky-300' };

const stamp = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const size = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`);
const caption = 'mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400';
const card = 'rounded-2xl border border-white/10 bg-white/[.03] p-3.5';
const primary = 'flex items-center justify-center gap-1.5 rounded-xl bg-indigo-400 px-4 py-2 text-[12.5px] font-bold text-slate-950 transition-opacity hover:bg-indigo-300 disabled:opacity-50';
const secondary = 'flex items-center justify-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-[12px] font-semibold hover:bg-white/5 disabled:opacity-50';
const danger = 'flex items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-[12.5px] font-bold text-white transition-opacity hover:bg-rose-400 disabled:opacity-40';

function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl bg-white/[.03] px-3 py-3 text-[12px] text-slate-400">{children}</div>;
}

export function JournalTab() {
  const [data, setData] = useState<JournalData | null>(null);
  const [audit, setAudit] = useState<(SecurityEvent & { id: string; actor: string })[] | null>(null);
  /** Сервер пишет в журнал только id карты. Название подставляет это устройство, если у него есть ключ. */
  const [titles, setTitles] = useState<Map<string, string>>(new Map());
  const named = (detail?: string | null) => detail?.replace(/карта ([0-9a-f-]{36})/g, (all, id: string) => (titles.has(id) ? `карта «${titles.get(id)}»` : all));
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData(await api<JournalData>('account/security')); setAudit((await api<{ audit: (SecurityEvent & { id: string; actor: string })[] }>('account/audit')).audit); setTitles(new Map(((await api<{ projects?: Array<{ id: string; title: string }> }>('directory')).projects ?? []).map((p) => [p.id, p.title]))); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось загрузить журнал.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="mb-2 flex items-center justify-between">
          <div className={caption + ' mb-0'}>Последние входы</div>
          <button type="button" onClick={() => void load()} className={secondary + ' !px-2 !py-1 !text-[11px]'}><RefreshCw size={12} />Обновить</button>
        </div>
        {!data && !error && <div className="flex items-center gap-2 text-[12px] text-slate-400"><LoaderCircle size={14} className="animate-spin" />Загружаем…</div>}
        {error && <div className="text-[12px] text-rose-300">{error}</div>}
        {data && (data.logins.length === 0 ? <Empty>Входов пока не было.</Empty> : (
          <div className="thin-scroll max-h-56 overflow-y-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="text-slate-500"><tr><th className="pb-1.5 pr-2 font-semibold">Время</th><th className="pb-1.5 pr-2 font-semibold">Результат</th><th className="pb-1.5 pr-2 font-semibold">IP</th><th className="pb-1.5 font-semibold">Устройство</th></tr></thead>
              <tbody>
                {data.logins.map((e, i) => {
                  const label = EVENT_LABEL[e.type] ?? { text: e.type, tone: 'info' as const };
                  return (
                    <tr key={`${e.at}-${i}`} className="border-t border-white/5 text-slate-300">
                      <td className="py-1.5 pr-2 whitespace-nowrap">{stamp(e.at)}</td>
                      <td className={`py-1.5 pr-2 font-semibold ${TONE_CLASS[label.tone]}`}>{label.text}</td>
                      <td className="py-1.5 pr-2 font-mono text-[10.5px]">{e.ip ?? '—'}</td>
                      <td className="py-1.5 text-slate-400">{e.device || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <div className={card}>
        <div className={caption}>Журнал безопасности · последние 50 событий</div>
        <p className="mb-2.5 text-[11.5px] leading-snug text-slate-400">
          {data?.scope === 'all'
            ? 'Вы владелец сервера: видны события всех пользователей.'
            : 'Здесь только ваши события: входы, смены пароля, почты и логина, попытки доступа к чужим картам.'}
          {' '}Пароли и коды в журнал не записываются.
        </p>
        {data && (data.events.length === 0 ? <Empty>Событий пока нет.</Empty> : (
          <div className="thin-scroll max-h-80 overflow-y-auto">
            <ul className="space-y-1.5">
              {data.events.map((e, i) => {
                const label = EVENT_LABEL[e.type] ?? { text: e.type, tone: 'info' as const };
                return (
                  <li key={`${e.at}-${i}`} className="rounded-lg bg-black/20 px-2.5 py-1.5 text-[11.5px] text-slate-300">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="whitespace-nowrap text-slate-500">{stamp(e.at)}</span>
                      <span className={`font-semibold ${TONE_CLASS[label.tone]}`}>{label.text}</span>
                      {e.login && <span className="text-slate-400">логин: {e.login}</span>}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-slate-500">
                      {[e.ip && `IP ${e.ip}`, e.device, named(e.detail)].filter(Boolean).join(' · ')}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className={card} data-testid="audit-log">
        <div className={caption}>Важные действия · запись нельзя изменить или удалить</div>
        <p className="mb-2.5 text-[11.5px] leading-snug text-slate-400">Входы, пароль, почта, восстановление, просмотр данных владельцем и ключ владельца. База данных не даёт программе править эти записи.</p>
        {audit && (audit.length === 0 ? <Empty>Записей пока нет.</Empty> : <ul className="thin-scroll max-h-80 space-y-1.5 overflow-y-auto">
          {audit.map((e) => { const label = EVENT_LABEL[e.type] ?? { text: e.type, tone: 'info' as const }; return <li key={e.id} className="rounded-lg bg-black/20 px-2.5 py-1.5 text-[11.5px] text-slate-300">
            <div className="flex flex-wrap items-baseline gap-x-2"><span className="whitespace-nowrap text-slate-500">{stamp(e.at)}</span><span className={`font-semibold ${TONE_CLASS[label.tone]}`}>{label.text}</span>{data?.scope === 'all' && e.login && <span className="text-slate-400">{e.login}</span>}</div>
            <div className="mt-0.5 text-[10.5px] text-slate-500">{[e.actor === 'owner' ? 'владелец сервера' : e.actor === 'server' ? 'программа' : null, e.ip && `IP ${e.ip}`, e.device, named(e.detail)].filter(Boolean).join(' · ')}</div></li>; })}
        </ul>)}
      </div>
    </div>
  );
}

export function BackupsTab() {
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState<'' | 'run' | 'restore'>('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [restoreFile, setRestoreFile] = useState<string | null>(null);
  const [word, setWord] = useState('');

  const load = useCallback(async () => {
    try { setInfo(await api<BackupInfo>('account/backups')); setLoadError(''); }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Не удалось загрузить список бэкапов.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const backupNow = async () => {
    setBusy('run'); setMessage(null);
    try {
      const res = await api<{ ok: boolean; message: string }>('account/backups/run', { method: 'POST' });
      setMessage({ ok: res.ok, text: res.message });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Бэкап не создан.' });
    } finally {
      setBusy(''); void load();
    }
  };

  const restore = async () => {
    if (!restoreFile) return;
    setBusy('restore'); setMessage(null);
    try {
      const res = await api<{ ok: boolean; message: string }>('account/backups/restore', sendJson('POST', { file: restoreFile, confirm: word }));
      setMessage({ ok: res.ok, text: res.message });
      if (res.ok) { setRestoreFile(null); setWord(''); }
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Восстановление не выполнено.' });
    } finally {
      setBusy(''); void load();
    }
  };

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className={caption}>Резервное копирование</div>
        <p className="mb-3 text-[11.5px] leading-snug text-slate-400">
          Копия базы (pg_dump) и архив вложений создаются автоматически раз в {info?.autoEveryHours ?? 24} часа.
          Хранятся последние 7 копий каждого вида в папке data/backups.
        </p>
        <div className="mb-3 grid gap-1 text-[11.5px] text-slate-300 sm:grid-cols-2">
          <div>Последний автоматический бэкап: <b>{info?.lastAutoAt ? stamp(info.lastAutoAt) : 'ещё не было'}</b></div>
          <div>Следующий: <b>{info?.nextAutoAt ? stamp(info.nextAutoAt) : '—'}</b></div>
          <div className="sm:col-span-2">
            Служба бэкапов:{' '}
            {info ? (info.serviceRunning
              ? <b className="text-emerald-300">работает</b>
              : <b className="text-rose-300">не запущена — бэкап из кабинета недоступен</b>) : '…'}
          </div>
        </div>
        <button type="button" disabled={busy !== '' || !info?.serviceRunning} onClick={() => void backupNow()} className={primary}>
          {busy === 'run' ? <LoaderCircle size={14} className="animate-spin" /> : <Database size={14} />}
          Сделать бэкап сейчас
        </button>
      </div>

      {message && (
        <div className={`rounded-xl px-3 py-2 text-[12px] ${message.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`} role="status">
          {message.text}
        </div>
      )}
      {loadError && <div className="rounded-xl bg-rose-500/15 px-3 py-2 text-[12px] text-rose-300">{loadError}</div>}

      <div className={card}>
        <div className={caption}>Копии базы данных</div>
        {!info ? <div className="text-[12px] text-slate-400">Загружаем…</div>
          : info.databases.length === 0 ? <Empty>Копий базы пока нет. Нажмите «Сделать бэкап сейчас».</Empty>
            : (
              <ul className="space-y-1.5">
                {info.databases.map((b) => (
                  <li key={b.file} className="rounded-lg bg-black/20 px-2.5 py-2 text-[11.5px] text-slate-300">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{b.file}</span>
                      <span className="text-slate-500">{size(b.sizeBytes)}</span>
                      <button type="button" disabled={busy !== ''} onClick={() => { setRestoreFile(b.file); setWord(''); setMessage(null); }}
                        className={secondary + ' !px-2.5 !py-1 !text-[11px]'}>Восстановить из бэкапа</button>
                    </div>
                    {restoreFile === b.file && (
                      <div className="mt-2 rounded-xl border border-rose-400/40 bg-rose-500/10 p-3">
                        <div className="mb-2 flex items-start gap-2 text-[12px] text-rose-200">
                          <AlertTriangle size={16} className="mt-px shrink-0" />
                          <span>
                            <b>Это удалит текущие данные.</b> Все карты, аккаунты и переписка будут заменены содержимым этой копии.
                            Перед восстановлением программа сама сохранит текущую базу отдельным бэкапом.
                          </span>
                        </div>
                        <label className="mb-1.5 block text-[11px] text-rose-100">Чтобы продолжить, введите слово ВОССТАНОВИТЬ:</label>
                        <div className="flex flex-wrap gap-2">
                          <input value={word} onChange={(e) => setWord(e.target.value)} aria-label="Подтверждение восстановления"
                            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-[12px] text-slate-100 outline-none focus:border-rose-300" />
                          <button type="button" disabled={word.trim() !== 'ВОССТАНОВИТЬ' || busy !== ''} onClick={() => void restore()} className={danger}>
                            {busy === 'restore' ? <LoaderCircle size={13} className="animate-spin" /> : null}Восстановить
                          </button>
                          <button type="button" onClick={() => setRestoreFile(null)} className={secondary}>Отмена</button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
      </div>

      <div className={card}>
        <div className={caption}>Архивы вложений</div>
        {!info ? null : info.attachments.length === 0 ? <Empty>Архивов вложений пока нет.</Empty> : (
          <ul className="space-y-1.5">
            {info.attachments.map((a) => (
              <li key={a.file} className="flex flex-wrap items-center gap-2 rounded-lg bg-black/20 px-2.5 py-1.5 text-[11.5px] text-slate-300">
                <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{a.file}</span>
                <span className="text-slate-500">{size(a.sizeBytes)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2.5 text-[11px] leading-snug text-slate-500">
          Вложения восстанавливаются вручную с компьютера владельца: см. раздел «Бэкапы и восстановление» в INSTRUKCIYA.txt.
        </p>
      </div>
    </div>
  );
}

/** 8.2.7 §5: журнал приложения — только для администратора (вкладка показывается при is_admin). */
export function LogTab() {
  const [entries, setEntries] = useState(() => readAppLog());
  const [note, setNote] = useState('');
  const refresh = () => setEntries(readAppLog());
  const copy = async () => {
    try { await navigator.clipboard.writeText(appLogText(entries)); setNote('Скопировано'); }
    catch { setNote('Не удалось скопировать'); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([appLogText(entries)], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `tentacles-log-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const clear = () => { clearAppLog(); refresh(); setNote('Журнал очищен'); };
  return (
    <div className="space-y-3" data-testid="app-log-tab">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-300">Записей: {entries.length} из 500</span>
        <button type="button" onClick={download} className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-100" data-testid="app-log-download">Скачать TXT</button>
        <button type="button" onClick={copy} className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-100" data-testid="app-log-copy">Копировать</button>
        <button type="button" onClick={clear} className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-100" data-testid="app-log-clear">Очистить</button>
        <button type="button" onClick={refresh} className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-100">Обновить</button>
        {note && <span role="status" className="text-xs text-slate-400">{note}</span>}
      </div>
      <p className="text-xs text-slate-500">Без содержимого карт и текстов. Хранится в этом браузере.</p>
      <pre className="max-h-[50vh] overflow-auto rounded-lg bg-black/40 p-2 text-[11px] leading-snug text-slate-300" data-testid="app-log-view">{entries.length ? appLogText(entries.slice(-200)) : 'Пусто'}</pre>
    </div>
  );
}
