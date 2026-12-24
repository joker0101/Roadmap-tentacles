'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, History, LoaderCircle, Monitor, RotateCcw, Smartphone, Trash2 } from 'lucide-react';
import type { Member, ProjectSummary, Version } from '../protocol';
import { api, copyText, sendJson } from './api';
import { confirmAction } from './Confirm';
import { unmarkDeleted } from './account-sync';
import { publicationUrl, publishMap, rotateMapKey, type Publication } from './secure-maps';

interface ThemeLike { surface: string; border: string; shadow: string; text: string; accent: string; isDark?: boolean }
interface Device { id: string; name: string; createdAt: string; lastSeenAt: string; current: boolean }
interface TrashItem { id: string; title: string; deletedAt: string }
interface Backup { id: string; revision: number; kind: 'auto' | 'manual'; title: string; createdAt: string }

const line = 'w-full rounded-lg border px-2 py-1.5 text-[11px] outline-none';
const button = 'flex w-full items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold disabled:opacity-50';
const caption = 'text-[10px] uppercase tracking-wider opacity-60';
const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

interface Props {
  theme: ThemeLike;
  signedIn: boolean;
  project: ProjectSummary | null;
  members: Member[];
  origin: string;
  onChanged: () => void;
}

/** Devices, phone pairing, recovery key, trash, publishing, backups and roles. Opened from the existing «Друзья» popup. */
export function AccountPanel({ theme, signedIn, project, members, origin, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [devices, setDevices] = useState<Device[]>([]);
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [pub, setPub] = useState<Publication | null>(null);
  const [pubUrl, setPubUrl] = useState('');
  const [backups, setBackups] = useState<Backup[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [canInstall, setCanInstall] = useState(false);
  const [pair, setPair] = useState<{ code: string; expiresAt: string } | null>(null);
  const [recovery, setRecovery] = useState('');
  const [redeemCode, setRedeemCode] = useState('');
  const [recoverKey, setRecoverKey] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [copied, setCopied] = useState(false);
  const projectId = project?.id ?? null;
  const isOwner = project?.role === 'owner';

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось выполнить действие.'); }
    finally { setBusy(false); }
  };

  const loadAccount = useCallback(async () => {
    if (!signedIn) return;
    const [list, bin] = await Promise.all([api<{ devices: Device[] }>('devices'), api<{ projects: TrashItem[] }>('trash')]);
    setDevices(list.devices); setTrash(bin.projects);
  }, [signedIn]);

  const loadProject = useCallback(async () => {
    if (!projectId || !signedIn) { setPub(null); setBackups([]); setVersions([]); return; }
    const [status, copies, history] = await Promise.all([
      api<Publication>(`projects/${projectId}/publish`),
      api<{ backups: Backup[] }>(`projects/${projectId}/backups`),
      api<{ versions: Version[] }>(`projects/${projectId}/history`),
    ]);
    setPub(status); setBackups(copies.backups); setVersions(history.versions ?? []);
  }, [projectId, signedIn]);

  useEffect(() => {
    let alive = true;
    if (!pub?.published) { setPubUrl(''); return; }
    void publicationUrl(origin, pub).then((url) => { if (alive) setPubUrl(url); }, () => { if (alive) setPubUrl(''); });
    return () => { alive = false; };
  }, [pub, origin]);
  useEffect(() => { void run(loadAccount); }, [loadAccount]);
  useEffect(() => { void run(loadProject); }, [loadProject]);
  useEffect(() => {
    const syncInstall = () => setCanInstall(Boolean(typeof window !== 'undefined' && window.__tentaclesInstallPrompt));
    syncInstall();
    window.addEventListener('tentacles:install-ready', syncInstall);
    return () => window.removeEventListener('tentacles:install-ready', syncInstall);
  }, []);

  const revokeDevice = (device: Device) => run(async () => {
    if (!(await confirmAction({ text: `Отключить устройство «${device.name}»? На нём придётся войти заново.`, confirmText: 'Отключить', danger: true }))) return;
    const result = await api<{ current: boolean }>(`devices/${device.id}`, { method: 'DELETE' });
    if (result.current) window.location.reload();
    else await loadAccount();
  });

  const makePairCode = () => run(async () => { setPair(await api<{ code: string; expiresAt: string }>('devices/pair', { method: 'POST' })); });
  const makeRecovery = () => run(async () => {
    if (recovery && !(await confirmAction({ text: 'Создать новый ключ? Старый ключ перестанет работать.', confirmText: 'Создать' }))) return;
    setRecovery((await api<{ key: string }>('recovery/create', { method: 'POST' })).key);
  });
  const redeem = () => run(async () => {
    await api('devices/redeem', sendJson('POST', { code: redeemCode.trim(), deviceName: deviceName.trim() || undefined }));
    window.location.reload();
  });
  const recover = () => run(async () => {
    await api('recovery/restore', sendJson('POST', { key: recoverKey.trim(), deviceName: deviceName.trim() || undefined }));
    window.location.reload();
  });

  const restoreFromTrash = (item: TrashItem) => run(async () => {
    await api(`projects/${item.id}/recover`, { method: 'POST' });
    unmarkDeleted(item.id);
    window.dispatchEvent(new CustomEvent('tentacles:sync-now'));
    setNote(`«${item.title}» возвращена из корзины.`);
    await loadAccount(); onChanged();
  });
  const deleteForever = (item: TrashItem) => run(async () => {
    if (!(await confirmAction({ title: 'Удалить навсегда?', text: `Удалить «${item.title}» навсегда? Это действие нельзя отменить.`, confirmText: 'Удалить навсегда', danger: true }))) return;
    await api(`projects/${item.id}?permanent=1`, { method: 'DELETE' });
    await loadAccount();
  });

  const publish = () => run(async () => { setCopied(false); setPub(await publishMap(projectId!, pub)); setNote('Карта опубликована. Ссылка доступна только для чтения.'); });
  const unpublish = () => run(async () => { setPub(await api<Publication>(`projects/${projectId}/publish`, { method: 'DELETE' })); setNote('Публикация снята, старая ссылка больше не работает.'); });
  const copyLink = async () => {
    if (!pub?.token) return;
    try { if (!pubUrl) throw new Error(); await copyText(pubUrl); setCopied(true); } catch { setError('Не удалось скопировать ссылку.'); }
  };

  const snapshot = () => run(async () => {
    await api(`projects/${projectId}/backups`, { method: 'POST' });
    setNote('Резервная копия создана.'); await loadProject();
  });
  const restoreBackup = (copy: Backup) => run(async () => {
    if (!(await confirmAction({ text: 'Восстановить карту из этой копии? Текущее состояние сохранится в истории.', confirmText: 'Восстановить' }))) return;
    const saved = await api<{ revision: number }>(`projects/${projectId}/backups/${copy.id}/restore`, { method: 'POST' });
    setNote('Карта восстановлена из резервной копии.');
    window.dispatchEvent(new CustomEvent('tentacles:shared-revision', { detail: { projectId, revision: saved.revision } }));
    await loadProject(); onChanged();
  });

  const restoreVer = (ver: Version) => run(async () => {
    if (!project) return;
    if (!(await confirmAction({ text: `Восстановить версию №${ver.revision}? Текущее состояние сохранится в истории.`, confirmText: 'Восстановить' }))) return;
    const saved = await api<{ revision: number }>(`projects/${projectId}/restore`, sendJson('POST', { revision: ver.revision, current: project.revision }));
    setNote(`Восстановлена версия №${ver.revision} как №${saved.revision}.`);
    window.dispatchEvent(new CustomEvent('tentacles:shared-revision', { detail: { projectId, revision: saved.revision } }));
    await loadProject(); onChanged();
  });

  const installApp = () => run(async () => {
    const promptEvent = window.__tentaclesInstallPrompt;
    if (!promptEvent) return;
    await promptEvent.prompt();
    await promptEvent.userChoice;
    window.__tentaclesInstallPrompt = null;
    setCanInstall(false);
  });

  const changeRole = (member: Member, role: 'editor' | 'viewer') => run(async () => {
    await api(`projects/${projectId}/members/${member.id}`, sendJson('PATCH', { role }));
    setNote(`Роль «${member.name}»: ${role === 'editor' ? 'редактор' : 'просмотр'}.`);
    window.dispatchEvent(new CustomEvent('tentacles:refresh-members'));
    onChanged();
  });

  const removeMember = (member: Member) => run(async () => {
    if (!projectId || !(await confirmAction({ title: 'Отозвать доступ?', text: `«${member.name}» больше не откроет эту карту. Ключ карты сменится, старые приглашения перестанут работать.`, confirmText: 'Отозвать', danger: true }))) return;
    await api(`projects/${projectId}/members/${member.id}`, { method: 'DELETE' });
    if (project?.keyVersion) await rotateMapKey(projectId);
    setNote(`Доступ «${member.name}» отозван${project?.keyVersion ? ', ключ карты сменён' : ''}.`);
    window.dispatchEvent(new CustomEvent('tentacles:refresh-members'));
    onChanged();
  });

  const style = { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text };
  const inputStyle = { borderColor: theme.border, background: 'rgba(0,0,0,.2)' };

  return <div className="mt-2 space-y-3 border-t pt-3" style={style}>
    {busy && <div className="flex items-center gap-2 text-[11px]" style={{ color: theme.accent }}><LoaderCircle size={13} className="animate-spin" />Выполняем…</div>}

    {!signedIn && <p className="text-[10px] opacity-70">Войдите в аккаунт, чтобы управлять картами.</p>}

    {signedIn && <div className="space-y-1.5">
      <div className={caption}>Корзина · хранится 30 дней</div>
      {trash.length ? trash.map((item) => <div key={item.id} className="flex items-center gap-1.5 text-[11px]">
        <span className="min-w-0 flex-1 truncate">{item.title}</span>
        <button className="rounded border px-1.5 py-0.5 text-[10px]" style={{ borderColor: theme.border }} onClick={() => { void restoreFromTrash(item); }}>Вернуть</button>
        <button className="rounded p-1 hover:bg-white/10" aria-label="Удалить навсегда" onClick={() => { void deleteForever(item); }}><Trash2 size={12} /></button>
      </div>) : <p className="text-[10px] opacity-60">Корзина пуста.</p>}
    </div>}

    {signedIn && project && <div className="space-y-2 border-t pt-2" style={{ borderColor: theme.border }}>
      <div className={caption}>Открытая карта: {project.title}</div>
      {pub?.published ? <div className="space-y-1.5">
        <input readOnly className={line} style={inputStyle} value={pubUrl || 'Нет ключа, чтобы показать ссылку'} onFocus={(e) => e.target.select()} />
        <div className="flex gap-1.5">
          <button className={button} style={{ borderColor: theme.border }} onClick={() => { void copyLink(); }}><Copy size={13} />{copied ? 'Скопировано' : 'Копировать ссылку'}</button>
          {isOwner && <button className={button} style={{ borderColor: theme.border }} onClick={() => { void publish(); }}>Обновить снимок</button>}
        </div>
        {isOwner && <button className={button} style={{ borderColor: theme.border }} onClick={() => { void unpublish(); }}>Снять с публикации</button>}
        <div className="text-[9px] opacity-60">Опубликовано {pub.publishedAt ? when(pub.publishedAt) : ''} · только для чтения</div>
      </div> : isOwner ? <button className={button} style={{ borderColor: theme.border }} onClick={() => { void publish(); }}>Опубликовать карту (только чтение)</button>
        : <p className="text-[10px] opacity-60">Публиковать карту может владелец.</p>}

      <div className={caption}>Резервные копии · автоматически каждые 6 часов</div>
      <button className={button} style={{ borderColor: theme.border }} onClick={() => { void snapshot(); }}>Создать копию сейчас</button>
      <div className="thin-scroll max-h-24 space-y-1 overflow-y-auto">
        {backups.map((copy) => <div key={copy.id} className="flex items-center gap-1.5 text-[10px]">
          <span className="min-w-0 flex-1 truncate">{when(copy.createdAt)} · №{copy.revision} · {copy.kind === 'auto' ? 'авто' : 'вручную'}</span>
          {isOwner && <button className="rounded border px-1.5 py-0.5 hover:bg-white/10" style={{ borderColor: theme.border }} onClick={() => { void restoreBackup(copy); }}>Восстановить</button>}
        </div>)}
        {!backups.length && <p className="text-[10px] opacity-60">Копий пока нет.</p>}
      </div>

      <div className={`${caption} flex items-center gap-1`}><History size={11} />История версий (последние 80)</div>
      <button className={button} style={{ borderColor: theme.border }} onClick={() => window.dispatchEvent(new CustomEvent('tentacles:open-history'))}>Открыть историю: просмотр и сравнение</button>
      <div className="thin-scroll max-h-28 space-y-1 overflow-y-auto">
        {versions.slice(0, 20).map((ver) => <div key={ver.revision} className="flex items-center gap-1.5 text-[10px]">
          <span className="min-w-0 flex-1 truncate">№{ver.revision} · {ver.authorName} · {when(ver.createdAt)}</span>
          {isOwner && ver.revision !== project.revision && (
            <button className="rounded border px-1.5 py-0.5 hover:bg-white/10" style={{ borderColor: theme.border }} onClick={() => { void restoreVer(ver); }}>Вернуть</button>
          )}
          {ver.revision === project.revision && <span className="text-[9px] text-emerald-400">текущая</span>}
        </div>)}
        {!versions.length && <p className="text-[10px] opacity-60">История пока пуста.</p>}
      </div>

      {isOwner && <>
        <div className={caption}>Роли участников</div>
        <div className="thin-scroll max-h-28 space-y-1 overflow-y-auto">
          {members.filter((m) => m.role !== 'owner').map((member) => <div key={member.id} className="flex items-center gap-1.5 text-[10px]">
            <span className="min-w-0 flex-1 truncate">{member.name}</span>
            <select
              className="rounded border px-1 py-0.5"
              style={{ borderColor: theme.border, backgroundColor: theme.isDark === false ? '#ffffff' : '#141c2b', color: theme.text }}
              value={member.role}
              onChange={(e) => { void changeRole(member, e.target.value as 'editor' | 'viewer'); }}
            >
              <option value="editor">Редактор</option>
              <option value="viewer">Просмотр</option>
            </select>
            <button className="rounded p-1 text-rose-400 hover:bg-white/10" title={`Отозвать доступ: ${member.name}`} aria-label={`Отозвать доступ: ${member.name}`} onClick={() => { void removeMember(member); }}><Trash2 size={12} /></button>
          </div>)}
          {members.every((m) => m.role === 'owner') && <p className="text-[10px] opacity-60">Участников пока нет.</p>}
        </div>
        <p className="text-[9px] leading-relaxed opacity-60">Редактор меняет карту. Просмотр только читает. Приглашения создаются кнопками выше.</p>
      </>}
    </div>}

    {canInstall && (
      <button className={button} style={{ borderColor: theme.accent, color: theme.accent }} onClick={() => { void installApp(); }}>
        <Download size={13} />Установить приложение на экран
      </button>
    )}

    {note && !error && <div className="text-[10px] text-emerald-400">{note}</div>}
    {error && <div className="rounded-lg bg-rose-500/15 p-2 text-[11px] text-rose-300">{error}</div>}
  </div>;
}
