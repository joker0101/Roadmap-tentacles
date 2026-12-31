'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import { fitToServerLimits } from '../limits';
import { guardChanges, mergeAfterSend, notifyGuard, quarantineMessage } from '../send-guard';
import { WORKSPACE_STORAGE_KEY } from '@/legacy/utils/mindStorage';
import type { Collaborator, PeerDrag, Member, Profile, Project } from '../protocol';
import { applyChanges, diffDocuments, equal, MergeConflict } from '../merge';
import { newId, type NodeLock } from '../protocol';
import { deviceLabel, osPart } from '../device';
import { api, RequestFailure, sendJson } from './api';
import { store } from './store';
import { applyLockList, getTabClientId, refreshProjectLocks, releaseAllHeldLocks, renewHeldLocks, setActiveLockContext } from './locks';

const WORKSPACE_KEY = WORKSPACE_STORAGE_KEY;
const ACTIVE_KEY = 'tentacles_active_project';
const COARSE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
const baseKey = (id: string) => `tentacles-shared-base:${id}`;
const offlineKey = (id: string) => `tentacles-offline-draft:${id}`;
/** Локальная копия по кнопке «Сохранить локальную копию»: отдельный ключ на каждое сохранение. Перечитка её не трогает. */
export const offlineCopyPrefix = (id: string) => `tentacles-offline-copy:${id}:`;
function getBase(id: string): MindMapDoc | null {
  try { const value = JSON.parse(store.getItem(baseKey(id)) || 'null'); return value?.id === id ? value as MindMapDoc : null; }
  catch { return null; }
}
function setBase(doc: MindMapDoc) { try { store.setItem(baseKey(doc.id), JSON.stringify(doc)); } catch { /* rebuilt from server after restart */ } }
function mapFromBrowser(id: string): MindMapDoc | null {
  try { const ws = JSON.parse(store.getItem(WORKSPACE_KEY) || 'null'); return ws?.maps?.find((map: MindMapDoc) => map.id === id) ?? null; }
  catch { return null; }
}
/** Событие несёт и прежнюю копию: редактор сохранит правки, которые ещё не успел записать в хранилище. */
function replaceBrowserMap(doc: MindMapDoc) {
  try {
    const ws = JSON.parse(store.getItem(WORKSPACE_KEY) || 'null');
    if (!ws || !Array.isArray(ws.maps)) return;
    const baseline: MindMapDoc | null = ws.maps.find((map: MindMapDoc) => map.id === doc.id) ?? null, exists = Boolean(baseline);
    ws.maps = exists ? ws.maps.map((map: MindMapDoc) => map.id === doc.id ? doc : map) : [...ws.maps, doc];
    // Never steal the map the user is looking at — only refresh the shared copy.
    if (!ws.maps.some((map: MindMapDoc) => map.id === ws.activeMapId)) ws.activeMapId = doc.id;
    ws.updatedAt = new Date().toISOString();
    store.setItem(WORKSPACE_KEY, JSON.stringify(ws));
    window.dispatchEvent(new CustomEvent('tentacles:remote-map', { detail: { doc, baseline } }));
  } catch { /* keep local state if browser storage is full */ }
}

export function useOriginalSync(projectId: string | null, profile: Profile | null, realtime: boolean, onStatus: (text: string) => void) {
  const statusRef = useRef(onStatus); statusRef.current = onStatus;
  const wsRef = useRef<WebSocket | null>(null);
  const selection = useRef<{ nodeId: string | null; x?: number; y?: number; drag?: PeerDrag }>({ nodeId: null });
  const lastSend = useRef(0);
  const membersRef = useRef<Member[]>([]);
  const peersRef = useRef<Collaborator[]>([]);
  const selfRef = useRef('');

  const publishPresence = useCallback((connected: boolean) => {
    const people = new Map(membersRef.current.map((m) => [m.id, m]));
    // Запись на каждое соединение: у одного человека может быть два устройства, у каждого свой курсор.
    const live = connected ? peersRef.current.filter((p) => p.connection !== selfRef.current && people.has(p.id)) : [];
    const peers: Collaborator[] = live.map((p) => ({ ...p, name: people.get(p.id)!.name, color: people.get(p.id)!.color }));
    const seen = new Set(live.map((p) => p.id));
    for (const m of people.values()) if (m.online && m.id !== profile?.id && !seen.has(m.id)) peers.push({ id: m.id, name: m.name, color: m.color, nodeId: m.nodeId ?? null });
    window.dispatchEvent(new CustomEvent('tentacles:presence', { detail: { peers, members: membersRef.current, connected } }));
  }, [profile?.id]);

  const refreshMembers = useCallback(async () => {
    if (!projectId) return;
    try {
      const data = await api<{ members: Member[] }>(`projects/${projectId}/members`);
      const before = membersRef.current;
      const hadSnapshot = before.length > 0;
      for (const m of data.members) {
        const old = before.find((x) => x.id === m.id);
        if (m.id !== profile?.id && hadSnapshot && m.online && !old?.online) {
          window.dispatchEvent(new CustomEvent('tentacles:notice', { detail: { message: `${m.name} подключился к проекту`, tone: 'success' } }));
        }
        if (m.id !== profile?.id && old?.online && !m.online) {
          window.dispatchEvent(new CustomEvent('tentacles:notice', { detail: { message: `${m.name} отключился`, tone: 'info' } }));
        }
      }
      membersRef.current = data.members;
      publishPresence(wsRef.current?.readyState === WebSocket.OPEN);
    } catch { /* presence is advisory */ }
  }, [profile?.id, projectId, publishPresence]);

  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendPresence = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    // Сервер принимает не чаще раза в 30 мс, поэтому последнее положение досылаем с задержкой.
    const wait = 40 - (performance.now() - lastSend.current);
    if (wait > 0) { trailing.current ??= setTimeout(() => { trailing.current = null; sendPresence(); }, wait); return; }
    lastSend.current = performance.now();
    ws.send(JSON.stringify({ type: 'presence', device: osPart(deviceLabel(navigator.userAgent)), ...selection.current }));
  }, []);

  // Always sync editing locks whenever a shared project is open (both WebSocket & HTTP fallback).
  useEffect(() => {
    if (!projectId || !profile) {
      setActiveLockContext(null, null);
      return;
    }
    setActiveLockContext(projectId, profile.id);
    void refreshProjectLocks(projectId);
    const poll = setInterval(() => {
      if (document.hidden) return;
      void refreshProjectLocks(projectId);
    }, COARSE ? 3500 : 2000);
    const renew = setInterval(() => {
      void renewHeldLocks();
    }, 12_000);
    const onPageHide = () => releaseAllHeldLocks(true);
    const onFocus = () => { void refreshProjectLocks(projectId); };
    const onRefreshMembers = () => { void refreshMembers(); };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('focus', onFocus);
    window.addEventListener('tentacles:refresh-members', onRefreshMembers);
    return () => {
      clearInterval(poll);
      clearInterval(renew);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('tentacles:refresh-members', onRefreshMembers);
      releaseAllHeldLocks(false);
    };
  }, [projectId, profile, refreshMembers]);

  useEffect(() => {
    if (!projectId || !profile || !realtime) {
      membersRef.current = []; peersRef.current = []; wsRef.current = null;
      window.dispatchEvent(new CustomEvent('tentacles:presence', { detail: { peers: [], members: [], connected: false } }));
      return;
    }
    let alive = true;
    let delay = 1000;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    const sendInitial = () => sendPresence();
    const beat = async () => {
      if (!alive) return;
      try { await api(`projects/${projectId}/presence`, sendJson('PUT', { nodeId: selection.current.nodeId })); }
      catch { /* Realtime connection can survive one heartbeat timeout. */ }
      await refreshMembers();
      if (alive) heartbeat = setTimeout(beat, COARSE ? 7000 : 4500);
    };
    const onSelect = (event: Event) => {
      selection.current.nodeId = (event as CustomEvent<{ nodeId: string | null }>).detail?.nodeId ?? null;
      sendPresence();
      void api(`projects/${projectId}/presence`, sendJson('PUT', { nodeId: selection.current.nodeId })).then(refreshMembers).catch(() => {});
    };
    const onMove = (event: Event) => {
      const point = (event as CustomEvent<{ x: number; y: number }>).detail;
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
      selection.current.x = point.x; selection.current.y = point.y; sendPresence();
    };
    const onDrag = (event: Event) => {
      const drag = (event as CustomEvent<PeerDrag | null>).detail;
      if (drag) selection.current.drag = drag; else delete selection.current.drag;
      sendPresence();
    };
    // Указатель ушёл с карты, вкладка скрыта — курсор у остальных исчезает.
    const onLeave = () => { delete selection.current.x; delete selection.current.y; sendPresence(); };
    const onHidden = () => { if (document.hidden) onLeave(); };
    const connect = () => {
      if (!alive) return;
      const url = new URL(`/realtime/${projectId}`, window.location.origin);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(url); wsRef.current = ws;
      ws.onopen = () => { delay = 1000; publishPresence(true); sendInitial(); void refreshMembers(); };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'hello') { selfRef.current = String(msg.connection); publishPresence(true); }
          else if (msg.type === 'comments') window.dispatchEvent(new CustomEvent('tentacles:comments', { detail: { nodeId: msg.nodeId } }));
          else if (msg.type === 'peers') peersRef.current = msg.peers as Collaborator[];
          else if (msg.type === 'peer') {
            const peer = msg.peer as Collaborator;
            peersRef.current = [...peersRef.current.filter((p) => p.connection !== peer.connection), peer];
          } else if (msg.type === 'revision') {
            window.dispatchEvent(new CustomEvent('tentacles:shared-revision', { detail: { projectId, revision: msg.revision } }));
          } else if (msg.type === 'members') {
            void refreshMembers();
          } else if (msg.type === 'locks') {
            void refreshProjectLocks(projectId);
          }
          if (msg.type === 'peers' || msg.type === 'peer') publishPresence(true);
        } catch { /* ignore malformed or future realtime packets */ }
      };
      ws.onerror = () => ws.close();
      ws.onclose = (event) => {
        // Закрытие прежнего соединения приходит с задержкой и не должно отменять новое.
        if (wsRef.current !== ws && wsRef.current) return;
        wsRef.current = null; publishPresence(false);
        if (!alive || event.code === 1008) return;
        reconnect = setTimeout(connect, delay); delay = Math.min(delay * 2, 15000);
      };
    };
    window.addEventListener('tentacles:selection', onSelect);
    window.addEventListener('tentacles:pointer-world', onMove);
    window.addEventListener('tentacles:drag', onDrag);
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    document.addEventListener('visibilitychange', onHidden);
    void refreshMembers(); void beat(); connect();
    return () => {
      alive = false; clearTimeout(reconnect); clearTimeout(heartbeat);
      window.removeEventListener('tentacles:selection', onSelect); window.removeEventListener('tentacles:pointer-world', onMove);
      window.removeEventListener('tentacles:drag', onDrag); delete selection.current.drag;
      document.documentElement.removeEventListener('pointerleave', onLeave); window.removeEventListener('blur', onLeave); document.removeEventListener('visibilitychange', onHidden);
      wsRef.current?.close(); wsRef.current = null; membersRef.current = []; peersRef.current = [];
      window.dispatchEvent(new CustomEvent('tentacles:presence', { detail: { peers: [], members: [], connected: false } }));
    };
  }, [projectId, profile, realtime, publishPresence, refreshMembers, sendPresence]);

  useEffect(() => {
    if (!projectId || !profile) return;
    let alive = true;
    let busy = false;
    let timer: ReturnType<typeof setInterval>;
    let revision = 0;
    let base = getBase(projectId);
    let pendingOperation = '';
    // Пауза: конфликт или отказ сервера. Синхронизация стоит до действия пользователя (баннер), а не навсегда.
    let conflict = false;
    let lastRaw = '';
    let lastLocal: MindMapDoc | null = null;
    let lastDiffRaw = '';
    let lastDiffRev = 0;

    const sync = async () => {
      if (!alive || busy || conflict) return;
      busy = true;
      try {
        let remote = await api<Project | null>(revision ? `projects/${projectId}?since=${revision}` : `projects/${projectId}`);
        if (!alive) return;
        if (!remote && !revision) return;
        if (remote) {
          const local = mapFromBrowser(projectId);
          if (!base) {
            base = remote.document; setBase(base);
            // Без общей базы старую копию нельзя принять за правку: берём версию сервера.
            if (local && Date.parse(local.updatedAt) < Date.parse(remote.document.updatedAt)) { replaceBrowserMap(remote.document); revision = remote.revision; return; }
          }
          if (remote.revision > revision) {
            if (local && base && !equal(local, base) && remote.role !== 'viewer') {
              const merged = applyChanges(remote.document, diffDocuments(base, local));
              replaceBrowserMap(merged);
            } else if (!local || !base || equal(local, base) || remote.role === 'viewer') replaceBrowserMap(remote.document);
            revision = remote.revision; base = remote.document; setBase(base);
            if (revision > 1) statusRef.current('Изменения карты загружены');
          } else if (!revision) revision = remote.revision;
        }
        if (!base) return;
        // Only re-parse / re-diff the (large) workspace when it actually changed:
        // this keeps phones smooth instead of deep-comparing 166 nodes every tick.
        const raw = store.getItem(WORKSPACE_KEY) ?? '';
        if (raw !== lastRaw) { lastRaw = raw; lastLocal = mapFromBrowser(projectId); }
        let current = lastLocal;
        if (!current) return;
        // 8.2.6 §1: текст длиннее серверного лимита обрезаем в самой карте (а не только в отправке), иначе правка повторялась бы каждый проход.
        const fit = fitToServerLimits(current);
        if (fit.changed) {
          current = fit.doc; lastLocal = fit.doc; replaceBrowserMap(fit.doc);
          notifyGuard('Текст длиннее лимита сервера обрезан (узел — до 600 символов, заметка — до 14000).', 'info');
        }
        if (raw === lastDiffRaw && revision === lastDiffRev && !pendingOperation) return;
        lastDiffRaw = raw; lastDiffRev = revision;
        const guard = guardChanges(diffDocuments(base, current), base);
        if (guard.quarantined.length) notifyGuard(quarantineMessage(guard.quarantined));
        const changes = guard.send;
        const sentBase = base;
        // 8.2.6 §1: часть правок не ушла (карантин или остаток сверх 900) — локальную карту нельзя затереть ответом сервера.
        const leftover = guard.quarantined.length > 0 || guard.deferred > 0;
        if (changes.length) {
          if (remote?.role === 'viewer') {
            replaceBrowserMap(remote.document); base = remote.document; setBase(base);
            statusRef.current('Режим просмотра — правки не отправляются на сервер.'); return;
          }
          pendingOperation ||= newId();
          statusRef.current('Сохраняем изменения для участников…');
          const saved = await api<Project>(`projects/${projectId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'x-client-id': getTabClientId() },
            body: JSON.stringify({ operationId: pendingOperation, label: 'Изменена карта', changes }),
          });
          if (!alive) return;
          pendingOperation = '';
          // Пока запрос шёл, пользователь мог править дальше: переносим эти правки на ответ сервера, их отправит следующий проход.
          const now = mapFromBrowser(projectId) ?? current;
          // Неотправленное тоже остаётся в next: разница от базы отправки покрывает и его.
          const next = mergeAfterSend(saved.document, sentBase, current, now, leftover);
          revision = saved.revision; base = saved.document; setBase(base);
          if (!equal(next, now)) replaceBrowserMap(next);
          if (leftover) {
            // Следующий проход должен заново посчитать разницу: иначе кэш diff скроет отложенные правки.
            lastDiffRaw = '';
            statusRef.current('Часть изменений отправлена; остальное уйдёт при следующем проходе.');
          } else {
            store.removeItem(offlineKey(projectId));
            statusRef.current('Все изменения сохранены на сервере');
          }
        }
      } catch (error) {
        if (!alive) return;
        if (error instanceof RequestFailure && error.status === 423) {
          pendingOperation = '';
          // 8.09: правка не принята (карта занята) — сбрасываем кэш diff, чтобы следующий проход отправил её повторно.
          lastDiffRaw = '';
          const locks = Array.isArray(error.details.locks) ? (error.details.locks as NodeLock[]) : null;
          if (locks) applyLockList(projectId, locks);
          const doc = error.details.projectDocument as MindMapDoc | undefined;
          if (doc) {
            base = doc;
            setBase(base);
            replaceBrowserMap(doc);
          } else {
            void refreshProjectLocks(projectId);
          }
          window.dispatchEvent(new CustomEvent('tentacles:notice', { detail: { message: error.message, tone: 'info' } }));
          statusRef.current(error.message);
        } else if (error instanceof MergeConflict || (error instanceof RequestFailure && error.status === 409)) {
          // Конфликт слияния: пауза и баннер. Локальная копия остаётся на устройстве до решения пользователя.
          conflict = true;
          const serverProject = error instanceof RequestFailure ? error.details.project as Project | undefined : undefined;
          if (serverProject) { revision = serverProject.revision; base = serverProject.document; setBase(base); }
          pauseSync('conflict', 'Конфликт: кто-то изменил ту же часть карты. Ваши правки сохранены на этом устройстве.');
        } else if (error instanceof RequestFailure && error.status === 428) {
          pauseSync('paused', error.message);
        } else if (error instanceof RequestFailure && [401, 403, 404].includes(error.status)) {
          store.removeItem(ACTIVE_KEY);
          statusRef.current('Доступ к общей карте недоступен. Обновите список общих карт.');
        } else if (error instanceof RequestFailure && error.status === 413) {
          // Постоянная ошибка: повторять автоматически бессмысленно, ждём действия пользователя.
          pauseSync('paused', 'Сервер отклонил правку: она слишком большая (413). Разбейте изменения и нажмите «Повторить».');
        } else {
          const status = error instanceof RequestFailure ? error.status : 0;
          // Черновик сохраняем при любой ошибке: правка не теряется, пока её не примет сервер или пользователь не решит иначе.
          const saveDraft = () => {
            const local = mapFromBrowser(projectId);
            if (!local) return;
            try { store.setItem(offlineKey(projectId), JSON.stringify({ savedAt: new Date().toISOString(), baseRevision: revision, document: local })); }
            catch { /* browser storage full: the main workspace copy still holds the edits */ }
          };
          // 8.09 · хвост 8.08: постоянная ошибка клиента (400, 405, 410, 422…) повторами не лечится — ждём решения пользователя.
          // Временные (0 нет сети, 408 таймаут, 429 лимит, 5xx) — повторяем сами: черновик остаётся в очереди.
          const permanent = status >= 400 && status < 500 && ![408, 429].includes(status);
          if (permanent) {
            saveDraft();
            const reason = error instanceof RequestFailure && error.message ? `: ${error.message}` : '';
            pauseSync('paused', `Сервер отклонил правку (ошибка ${status})${reason}. Правки сохранены на этом устройстве — «Повторить», «Перечитать» или «Сохранить локальную копию».`);
          } else {
            const text = status === 0 ? 'Нет связи с сервером.'
              : status === 408 ? 'Сервер не ответил вовремя.'
              : `Сервер ответил ошибкой ${status}.`;
            statusRef.current(`${text} Правки сохранены на этом устройстве и отправятся, когда сервер ответит.`);
            saveDraft();
          }
        }
      } finally { busy = false; }
    };

    /** Ставит синхронизацию на паузу и показывает баннер с действиями (SyncBanner). */
    const pauseSync = (kind: 'conflict' | 'paused', message: string) => {
      conflict = true;
      statusRef.current(message);
      window.dispatchEvent(new CustomEvent('tentacles:sync-paused', { detail: { projectId, kind, message } }));
    };
    const resume = () => {
      conflict = false;
      window.dispatchEvent(new CustomEvent('tentacles:sync-resumed', { detail: { projectId } }));
    };
    // Баннер: «Повторить» — снять паузу и отправить снова.
    const onRetry = (event: Event) => { if ((event as CustomEvent<{projectId:string}>).detail?.projectId !== projectId) return; resume(); void sync(); };
    // Баннер: «Сохранить локальную копию» — копия уже в черновике; теперь сервер перечитывается.
    // «Перечитать сервер» — берём версию сервера целиком, локальные несохранённые правки заменяются.
    const onReload = async (event: Event) => {
      if ((event as CustomEvent<{projectId:string}>).detail?.projectId !== projectId) return;
      try {
        const fresh = await api<Project>(`projects/${projectId}`);
        if (!alive || !fresh) return;
        replaceBrowserMap(fresh.document); base = fresh.document; setBase(base); revision = fresh.revision;
        lastRaw = ''; lastDiffRaw = ''; store.removeItem(offlineKey(projectId));
        resume(); statusRef.current('Карта перечитана с сервера.');
      } catch (error) {
        pauseSync('paused', error instanceof RequestFailure ? `Не удалось перечитать карту: ${error.message}` : 'Не удалось перечитать карту.');
      }
    };
    const onSaveCopy = (event: Event) => {
      if ((event as CustomEvent<{projectId:string}>).detail?.projectId !== projectId) return;
      const local = mapFromBrowser(projectId);
      if (!local) { statusRef.current('Локальных правок для копии нет.'); return; }
      const savedAt = new Date().toISOString();
      try { store.setItem(`${offlineCopyPrefix(projectId)}${savedAt}`, JSON.stringify({ savedAt, baseRevision: revision, document: local })); }
      catch { statusRef.current('Не удалось сохранить локальную копию: в хранилище браузера нет места. Правки пока остаются в карте.'); return; }
      statusRef.current('Локальная копия сохранена на этом устройстве, зашифрована. Перечитка её не удаляет. Вернуть в карту: «Восстановить копию».');
      window.dispatchEvent(new CustomEvent('tentacles:offline-copy-saved', { detail: { projectId, savedAt } }));
    };
    // Баннер: «Восстановить копию» — последняя локальная копия возвращается в карту и уходит на сервер как обычные правки.
    const onRestoreCopy = (event: Event) => {
      if ((event as CustomEvent<{projectId:string}>).detail?.projectId !== projectId) return;
      const latest = store.keys(offlineCopyPrefix(projectId)).at(-1);
      let copy: MindMapDoc | null = null;
      try { copy = latest ? (JSON.parse(store.getItem(latest) || 'null') as { document?: MindMapDoc } | null)?.document ?? null : null; } catch { copy = null; }
      if (!copy || copy.id !== projectId) { statusRef.current('Локальная копия не найдена.'); return; }
      const fitted = fitToServerLimits(copy);
      replaceBrowserMap(fitted.doc);
      if (fitted.changed) window.dispatchEvent(new CustomEvent('tentacles:notice', { detail: { message: 'Длинные тексты в копии обрезаны до норм сервера', tone: 'info' } }));
      lastRaw = ''; lastDiffRaw = '';
      resume();
      statusRef.current('Локальная копия возвращена в карту. Сохраняем на сервер.');
      window.dispatchEvent(new CustomEvent('tentacles:offline-copy-restored', { detail: { projectId } }));
      void sync();
    };
    window.addEventListener('tentacles:sync-retry', onRetry);
    window.addEventListener('tentacles:sync-reload', onReload);
    window.addEventListener('tentacles:sync-save-copy', onSaveCopy);
    window.addEventListener('tentacles:sync-restore-copy', onRestoreCopy);
    const onRevision = (event: Event) => { if ((event as CustomEvent<{projectId:string}>).detail?.projectId === projectId) void sync(); };
    const onFocus = () => { void sync(); };
    window.addEventListener('tentacles:shared-revision', onRevision); window.addEventListener('focus', onFocus); window.addEventListener('online', onFocus);
    void sync(); timer = setInterval(() => { void sync(); }, COARSE ? 2600 : 1800);
    return () => {
      alive = false; clearInterval(timer);
      window.removeEventListener('tentacles:shared-revision', onRevision); window.removeEventListener('focus', onFocus); window.removeEventListener('online', onFocus);
      window.removeEventListener('tentacles:sync-retry', onRetry); window.removeEventListener('tentacles:sync-reload', onReload); window.removeEventListener('tentacles:sync-save-copy', onSaveCopy); window.removeEventListener('tentacles:sync-restore-copy', onRestoreCopy);
    };
  }, [projectId, profile]);
}
