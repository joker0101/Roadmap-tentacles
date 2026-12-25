'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { AlertCircle, Check, ChevronDown, Copy, Eye, LoaderCircle, PencilLine, Server, RefreshCw, Trash2, UserRound, Users, X } from 'lucide-react';
import { mapBadge } from '../map-status';
import type { Collaborator, Directory, InviteRole, Member, Project, ProjectSummary } from '../protocol';
import { WORKSPACE_STORAGE_KEY } from '@/legacy/utils/mindStorage';
import type { MindMapDoc, MindWorkspace } from '@/legacy/types/mindmap';
import { api, copyText, sendJson } from './api';
import { store } from './store';
import { publicOrigin } from '../network';
import { useOriginalSync } from './use-original-sync';
import { AccountPanel } from './AccountPanel';
import { AuthPanel } from './AuthPanel';
import { Avatar } from './Avatar';
import { openAccount } from './AccountCabinet';
import { playSound } from '@/legacy/utils/sound';
import { askRename, confirmAction } from './Confirm';
import { hasUnsentEdits, markDeletedForSync, markSynced, rememberBase } from './account-sync';
import { inviteKeyPart } from './secure-maps';
import { claimInviteKey } from './invite-key';

interface ThemeLike { surface: string; border: string; shadow: string; text: string; accent: string; isDark?: boolean }
type Mode = 'off' | 'gate' | 'lobby';
const LOCAL_KEY = WORKSPACE_STORAGE_KEY;
const ACTIVE_KEY = 'tentacles_active_project';
const inviteToken = () => new URLSearchParams(window.location.hash.slice(1)).get('invite');
const roleName = (role: string) => (role === 'owner' ? 'Владелец' : role === 'editor' ? 'Редактор' : 'Просмотр');

function localWorkspace(): MindWorkspace {
  try {
    const saved = JSON.parse(store.getItem(LOCAL_KEY) || 'null');
    if (saved?.maps?.length) return saved as MindWorkspace;
  } catch { /* ignore */ }
  return { schemaVersion: 4, activeMapId: '', theme: 'europa', maps: [], updatedAt: new Date().toISOString() };
}
function mapFromBrowser(id: string): MindMapDoc | null {
  try { return localWorkspace().maps.find((map) => map.id === id) ?? null; } catch { return null; }
}
function currentMapId() {
  try { return JSON.parse(store.getItem(LOCAL_KEY) || 'null')?.activeMapId ?? null; } catch { return null; }
}

export function BoardSyncButton({ theme }: { theme: ThemeLike }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('off');
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ url: string; role: InviteRole } | null>(null);
  const [copied, setCopied] = useState(false);
  const [saveLabel, setSaveLabel] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const [account, setAccount] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');

  const onPresence = useCallback((event: Event) => {
    const detail = (event as CustomEvent<{ peers?: Collaborator[]; members?: Member[] }>).detail;
    setMembers(detail?.members ?? []);
  }, []);

  const load = useCallback(async () => {
    try { const data = await api<Directory>('directory'); setDirectory(data); return data; }
    catch (e) { setError(e instanceof Error ? e.message : 'Сервер недоступен.'); return null; }
  }, []);

  const loadPublicUrl = useCallback(async () => {
    try {
      const data = await api<{ url: string | null }>('public-url');
      const origin = publicOrigin(data.url);
      setPublicUrl(origin);
      return origin;
    } catch { setPublicUrl(null); return null; }
  }, []);

  const openProject = useCallback(async (id: string) => {
    setLoading(true); setError('');
    try {
      const project = await api<Project>(`projects/${id}`);
      const workspace = localWorkspace();
      const local = workspace.maps.find((m) => m.id === id);
      const dirty = local && hasUnsentEdits(local);
      const doc = dirty ? local : project.document;
      workspace.maps = local ? workspace.maps.map((m) => (m.id === id ? doc : m)) : [...workspace.maps, doc];
      workspace.activeMapId = id;
      workspace.updatedAt = new Date().toISOString();
      store.setItem(LOCAL_KEY, JSON.stringify(workspace));
      store.setItem(ACTIVE_KEY, id);
      if (!dirty) rememberBase(project.document);
      setActiveId(id);
      markSynced([id]);
      setSaveLabel('Карта открыта.');
      window.dispatchEvent(new CustomEvent('tentacles:enter-editor', { detail: { workspace } }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось открыть карту.'); }
    finally { setLoading(false); }
  }, []);

  /** Приглашение в открытую карту. Карта остаётся вашей; «ОБЩАЯ» появится, когда друг присоединится. */
  const shareCurrentMap = useCallback(async (role: InviteRole, email?: string) => {
    if (!currentMapId()) { setError('Откройте карту, в которую хотите пригласить.'); return; }
    setLoading(true); setError('');
    try {
      let data = await api<Directory>('directory');
      if (!data.projects.some((p) => p.id === currentMapId())) {
        // Карта ещё не дошла до сервера: отправляем её приватной копией прямо сейчас.
        await new Promise<void>((done) => { window.dispatchEvent(new CustomEvent('tentacles:sync-now', { detail: { done } })); setTimeout(done, 60_000); });
        data = await api<Directory>('directory');
      }
      setDirectory(data);
      const project = data.projects.find((p) => p.id === currentMapId());
      if (!project) throw new Error('Карта пока только на этом устройстве. Проверьте связь и шифрование в кабинете.');
      if (project.role !== 'owner') throw new Error('Приглашать может только владелец карты.');
      await api<Project>(`projects/${project.id}`);
      const base = publicUrl ?? (await loadPublicUrl()) ?? window.location.origin;
      const mail = email?.trim();
      const result = await api<{ token: string }>(`projects/${project.id}/invites`, sendJson('POST', { role, hours: 168, email: mail || undefined }));
      setInvite({ url: `${base}/#invite=${result.token}${await inviteKeyPart(project.id)}`, role }); setCopied(false);
      if (mail) setInviteEmail('');
      setSaveLabel(mail ? `Приглашение отправлено на ${mail}. Ключа карты в письме нет: друг получит его, когда вы будете в сети.` : `Ссылка в карту «${project.title}» готова. Скопируйте её для друга.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось создать приглашение.'); }
    finally { setLoading(false); }
  }, [loadPublicUrl, publicUrl]);

  const openGate = useCallback(async () => {
    setOpen(true); setError(''); setLoading(true);
    const data = await load();
    if (data?.profile) {
      setDirectory(data);
      const saved = store.getItem(ACTIVE_KEY);
      const chosen = data.projects.find((p) => p.id === saved) ?? null;
      setMode('lobby');
      if (chosen) setActiveId(chosen.id);
    } else setMode('gate');
    const url = await loadPublicUrl();
    if (url) setPublicUrl(url);
    setLoading(false);
  }, [load, loadPublicUrl]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as globalThis.Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  useEffect(() => {
    window.addEventListener('tentacles:presence', onPresence);
    const onAuth = () => { void load(); };
    const onSelected = (event: Event) => {
      const pid = (event as CustomEvent<{ projectId?: string }>).detail?.projectId;
      if (pid) {
        setActiveId(pid);
        setMode('lobby');
        void load();
      }
    };
    const onDeleted = (event: Event) => {
      const pid = (event as CustomEvent<{ projectId?: string }>).detail?.projectId;
      if (!pid) return;
      setActiveId((cur) => (cur === pid ? null : cur));
      void load();
    };
    const onActive = (event: Event) => {
      const pid = (event as CustomEvent<{ projectId: string | null }>).detail?.projectId ?? null;
      setActiveId(pid); setInvite(null);
      if (pid) { setMode('lobby'); void load(); }
    };
    window.addEventListener('tentacles:active-project', onActive);
    window.addEventListener('tentacles:project-deleted', onDeleted);
    window.addEventListener('tentacles:auth-changed', onAuth); window.addEventListener('tentacles:maps-changed', onAuth);
    window.addEventListener('tentacles:shared-selected', onSelected);
    return () => {
      window.removeEventListener('tentacles:presence', onPresence);
      window.removeEventListener('tentacles:auth-changed', onAuth); window.removeEventListener('tentacles:maps-changed', onAuth);
      window.removeEventListener('tentacles:shared-selected', onSelected);
      window.removeEventListener('tentacles:project-deleted', onDeleted);
      window.removeEventListener('tentacles:active-project', onActive);
    };
  }, [load, onPresence]);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    void (async () => {
      if (inviteToken()) { setOpen(true); setMode('gate'); void loadPublicUrl(); return; }
      const data = await api<Directory>('directory').catch(() => null);
      if (!data?.profile) return;
      setDirectory(data);
      // Новая версия всегда показывает стартовый экран и не открывает предыдущий проект автоматически.
      const saved = store.getItem(ACTIVE_KEY);
      if (saved && !data.projects.some((p) => p.id === saved)) store.removeItem(ACTIVE_KEY);
      // The open shared map must keep syncing after a reload (phone, QR login, second tab).
      else if (saved) { setActiveId(saved); setMode('lobby'); }
      const url = await loadPublicUrl(); if (url) setPublicUrl(url);
    })();
  }, [loadPublicUrl, openProject]);

  const enter = async () => {
    setLoading(true); setError('');
    try {
      const token = inviteToken();
      const response = await api<{ projectId?: string } & Directory>(
        token ? 'join' : 'bootstrap',
        sendJson('POST', token ? { token, name: name.trim() || 'Участник' } : { name: name.trim() || 'Автор карты', code, seed: false })
      );
      await claimInviteKey();
      window.history.replaceState(null, '', window.location.pathname);
      setDirectory(response); setMode('lobby');
      window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
      if (token && response.projectId) { await openProject(response.projectId); setOpen(false); return; }
      const chosen = response.projects[0];
      if (chosen) { await openProject(chosen.id); return; }
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось войти.'); }
    finally { setLoading(false); }
  };

  const copy = async () => {
    if (!invite) return;
    try { await copyText(invite.url); setCopied(true); playSound('copy'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось скопировать.'); }
  };
  const syncNow = async () => {
    setLoading(true); setError(''); setSaveLabel('Синхронизируем карты с сервером…');
    await new Promise<void>((done) => { window.dispatchEvent(new CustomEvent('tentacles:sync-now', { detail: { done } })); setTimeout(done, 60_000); });
    const data = await load();
    if (data) setSaveLabel(`Готово. Карт на сервере: ${data.projects.length}`);
    setLoading(false);
  };
  const deleteProject = async (project: ProjectSummary) => {
    if (project.role !== 'owner') return;
    if (!(await confirmAction({ title: 'В корзину?', text: `Переместить карту «${project.title}» в корзину? Её можно вернуть в течение 30 дней.`, confirmText: 'В корзину', danger: true }))) return;
    try {
      await api(`projects/${project.id}`, { method: 'DELETE' });
      markDeletedForSync(project.id);
      window.dispatchEvent(new CustomEvent('tentacles:sync-now'));
      if (activeId === project.id) { store.removeItem(ACTIVE_KEY); setActiveId(null); }
      setDirectory(await api<Directory>('directory'));
      setSaveLabel(`Проект «${project.title}» перемещён в корзину на 30 дней.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось удалить проект.'); }
  };

  useOriginalSync(activeId, directory?.profile ?? null, Boolean(directory?.realtime), setSaveLabel);

  const style: CSSProperties = { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text, boxShadow: theme.shadow };
  const panel: CSSProperties = { ...style, backgroundColor: theme.isDark === false ? '#ffffff' : '#141c2b' };
  const projects: ProjectSummary[] = directory?.projects ?? [];
  // Сбой виден на кнопке, без открытого меню: нет связи, таймаут, ошибка сервера, конфликт, отказ.
  const failed = /Нет связи|не ответил|ошибкой|Конфликт|отклонил|Не удалось|Доступ к общей/.test(saveLabel);
  const online = members.filter((m) => m.online).length;

  return <div className="relative" ref={root} onPointerDown={(e) => e.stopPropagation()}>
    <button title="Совместная работа с друзьями" aria-label="Совместная работа с друзьями" onClick={() => { if (open) setOpen(false); else void openGate(); }}
      className="flex h-7 max-w-[200px] items-center gap-1.5 rounded-full border px-2 text-xs font-semibold transition-colors hover:bg-sky-500/15" style={style}>
      {directory?.profile ? <Avatar id={directory.profile.id} name={directory.profile.name} color={directory.profile.color} avatar={directory.profile.avatar} size={20} /> : <Users size={13} style={{ color: theme.accent }} className="shrink-0" />}<span className="hidden sm:inline">Друзья</span>
      {directory?.profile && <span className="hidden truncate font-normal opacity-75 2xl:inline">· {directory.profile.name}</span>}
      {online > 0 && <span className="rounded-full bg-emerald-500/20 px-1.5 text-[9px] text-emerald-300">{online}</span>}
      {failed && <span data-testid="sync-status" className="hidden max-w-[150px] truncate text-[10px] text-amber-400 md:inline">{saveLabel}</span>}
      <ChevronDown size={12} className="shrink-0 opacity-60" />
    </button>
    {open && <div className="animate-pop-in thin-scroll absolute left-0 mt-2 z-50 max-h-[calc(100vh-110px)] w-[min(340px,calc(100vw-24px))] overflow-y-auto rounded-2xl border p-3 text-xs" style={panel}>
      <div className="mb-2 flex items-center justify-between"><strong className="text-[12px]">Совместная работа</strong><button className="rounded p-1 hover:bg-white/10" aria-label="Закрыть" onClick={() => setOpen(false)}><X size={14} /></button></div>
      {loading && <div className="flex items-center gap-2 py-3" style={{ color: theme.accent }}><LoaderCircle size={15} className="animate-spin" />Подключаемся…</div>}
      {!loading && mode === 'gate' && <div className="space-y-2">
        <p className="text-[11px] leading-relaxed opacity-75">Войдите в свой аккаунт, чтобы работать с друзьями. Аккаунт создаётся по ссылке-приглашению, а владелец сервера входит кодом из окна запуска.</p>
        <AuthPanel accent={theme.accent} isDark={theme.isDark !== false} inviteToken={inviteToken()} onDone={(res) => { void (async () => {
          setDirectory(res); setMode('lobby');
          if (res.projectId) { await openProject(res.projectId); setOpen(false); return; }
          setDirectory(res);
        })(); }} />
      </div>}
      {!loading && mode === 'lobby' && <div className="space-y-2">
        {directory?.profile && <div className="flex items-center gap-2 text-[11px]"><Avatar id={directory.profile.id} name={directory.profile.name} color={directory.profile.color} avatar={directory.profile.avatar} size={26} /><span className="opacity-75">Вы вошли как</span><strong style={{ color: theme.accent }}>{directory.profile.name}</strong></div>}
        <div className="text-[10px] uppercase tracking-wider opacity-60">Карты на сервере</div>
        {projects.map((p) => <div key={p.id} className="flex items-center gap-1"><button className="flex min-w-0 flex-1 items-center justify-between rounded-lg border px-2 py-1.5 text-left" style={{ borderColor: activeId === p.id ? theme.accent : theme.border }} onClick={() => { void openProject(p.id); }}><span className="flex min-w-0 items-center gap-1.5"><Server size={13} style={{ color: p.color }} className="shrink-0" /><span className="truncate">{p.title}</span><span className="shrink-0 rounded-full bg-indigo-400/20 px-1.5 py-px text-[9px] font-bold text-indigo-300">{mapBadge(p)}</span></span><span className="shrink-0 text-[10px] opacity-60">{activeId === p.id ? 'открыта · ' : ''}{roleName(p.role)}{p.memberCount ? ` · ${p.memberCount}` : ''}</span></button>{p.role !== 'viewer' && <button className="rounded p-1 opacity-70 hover:opacity-100" title="Переименовать" aria-label={`Переименовать карту ${p.title}`} onClick={() => { void askRename(p.id, p.title); }}><PencilLine size={13} /></button>}{p.role === 'owner' && <button className="rounded p-1 text-rose-400" title={`Удалить карту ${p.title}`} aria-label={`Удалить карту ${p.title}`} onClick={() => { void deleteProject(p); }}><Trash2 size={13} /></button>}</div>)}
        {!projects.length && <p className="text-[11px] opacity-70">Карт на сервере пока нет. Новая карта сохраняется здесь сама.</p>}
        <div className="space-y-1.5 rounded-xl border p-2" style={{ borderColor: theme.border }}>
          <div className="text-[10px] uppercase tracking-wider opacity-60">Пригласить в открытую карту</div>
          <p className="text-[10px] leading-snug opacity-70">Карта хранится на сервере зашифрованной и видна только вам. Общей она станет, когда друг перейдёт по ссылке. Ключ карты находится в ссылке после знака #, на сервер он не уходит.</p>
          <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="Почта друга — отправить письмом (необязательно)" className="w-full rounded-lg border px-2 py-1.5 text-[11px] outline-none" style={{ borderColor: theme.border, background: 'rgba(0,0,0,.2)' }} />
          <div className="flex gap-1.5">
            <button className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-1 py-1.5" style={{ borderColor: theme.border }} onClick={() => { void shareCurrentMap('editor', inviteEmail); }}><PencilLine size={13} />Редактор</button>
            <button className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-1 py-1.5" style={{ borderColor: theme.border }} onClick={() => { void shareCurrentMap('viewer', inviteEmail); }}><Eye size={13} />Просмотр</button>
          </div>
          {invite && <div className="space-y-1"><input readOnly className="w-full rounded border px-1.5 py-1 text-[10px]" style={{ borderColor: theme.border, background: 'rgba(0,0,0,.2)' }} value={invite.url} onFocus={(e) => e.target.select()} /><button className="flex w-full items-center justify-center gap-1 rounded-lg py-1.5 font-bold" style={{ background: theme.accent, color: '#0b0b12' }} onClick={() => { void copy(); }}>{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? 'Ссылка скопирована' : 'Скопировать приглашение'}</button></div>}
        </div>
        <button className="flex w-full items-center justify-center gap-1 rounded-lg border px-2 py-1.5" style={{ borderColor: theme.border }} onClick={() => { void syncNow(); }}><RefreshCw size={13} />Синхронизировать сейчас</button>
        <button className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-bold" style={{ background: theme.accent, color: '#0b0b12' }} onClick={() => { setOpen(false); openAccount(); }}><UserRound size={13} />Мой кабинет: аватар, пароль, устройства (QR)</button>
        <button className="flex w-full items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold" style={{ borderColor: theme.border }} onClick={() => setAccount((v) => !v)}>Корзина, публикация, версии и роли</button>
        {account && <AccountPanel theme={theme} signedIn project={projects.find((p) => p.id === activeId) ?? null} members={members} origin={publicUrl ?? (typeof window !== 'undefined' ? window.location.origin : '')} onChanged={() => { void load(); }} />}
        {activeId && <div className="space-y-1.5 border-t pt-2" style={{ borderColor: theme.border }}>
          <div className="text-[10px] uppercase tracking-wider opacity-60">Участники открытой карты</div>
          {members.length ? <div className="max-h-24 space-y-1 overflow-y-auto">{members.map((member) => <div key={member.id} className="flex items-center gap-1.5 text-[10px]"><span className="relative"><Avatar id={member.id} name={member.name} color={member.color} avatar={member.avatar} size={18} /><span className={`absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full ${member.online ? 'bg-emerald-400' : 'bg-slate-500'}`} /></span><span className="truncate font-semibold">{member.name}{member.id === directory?.profile?.id ? ' (вы)' : ''}</span><span className="ml-auto opacity-60">{member.online ? (member.nodeId ? `на: ${mapFromBrowser(activeId)?.nodes[member.nodeId]?.text ?? 'карте'}` : 'в сети') : 'не в сети'}</span><span className="opacity-50">{roleName(member.role)}</span></div>)}</div> : <p className="text-[10px] opacity-60">Пока нет участников.</p>}
          {!publicUrl && typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname) && <div className="rounded-lg border p-2 text-[10px] leading-relaxed text-amber-300" style={{ borderColor: theme.border }}>Внешний туннель ещё запускается — приглашение создаст локальную ссылку, пока туннель не готов.</div>}
          {saveLabel && <div className={`flex items-center gap-1 text-[10px] ${failed ? 'text-amber-400' : 'text-emerald-400'}`}>{failed ? <AlertCircle size={12} /> : <Check size={12} />}{saveLabel}</div>}
        </div>}
      </div>}
      {error && <div className="mt-2 rounded-lg bg-rose-500/15 p-2 text-[11px] text-rose-300">{error}</div>}
    </div>}
  </div>;
}
