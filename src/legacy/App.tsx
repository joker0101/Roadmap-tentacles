import { useUserPrefs } from '@/collab/client/use-user-prefs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  ChevronDown,
  FileCode2,
  FileDown,
  FoldHorizontal,
  FolderOpen,
  House,
  HelpCircle,
  Image as ImageIcon,
  Info,
  Maximize,
  Maximize2,
  Minimize,
  Minus,
  Network,
  Palette,
  PencilLine,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Split,
  Trash2,
  Undo2,
  UnfoldHorizontal,
  Volume2,
  VolumeX,
  X,
  CalendarClock,
  CalendarDays,
  ChartGantt,
  History,
  Crosshair,
  Brain,
  Globe,
  Settings2,
  Grid3x3,
} from 'lucide-react';
import { isSoundMuted, playSound, setSoundMuted } from './utils/sound';
import { buildPresetMap, createBlankMap, type PresetId } from './data/buildMindMaps';
import {
  BRANCH_COLORS,
  BranchColorId,
  LayoutMode,
  MapAppearance,
  MindMapDoc,
  MindNode,
  MindWorkspace,
  NodeSide,
  NodeStatus,
  QuickFilter,
  type NodeAttachment,
  CustomIcon,
  MAX_DEPTH,
  TASK_STATUS_CYCLE,
  THEMES,
  uid,
  SwayPrefs,
} from './types/mindmap';
import {
  computeFilterHighlight,
  addCenter,
  addChildNode,
  addSiblingNode,
  canAddChild,
  deleteNodeSubtree,
  duplicateNodeSubtree,
  reorderSibling,
  setBranchCollapsedDeep,
  isStickerNode,
} from './utils/mindOps';
import {
  computeWorkspaceLayout,
  computeWorkspaceStats,
  percentOf,
  readiness,
  getResolvedColor,
} from './utils/mindLayout';
import {
  LocalFileHandle,
  WORKSPACE_STORAGE_KEY,
  loadWorkspace,
  normalizeWorkspace,
  openJsonWithPicker,
  saveJsonAs,
  saveJsonToHandle,
  saveWorkspace,
} from './utils/mindStorage';
import { ContextMenu } from './components/ContextMenu';
import { EuropaLogo } from './components/EuropaLogo';
import { FloatingNodeBar } from './components/FloatingNodeBar';
import { PhoneDock } from './components/PhoneDock';
import { PhoneMoreSheet, PhoneSheetHead } from './components/PhoneSheet';
import { usePhoneLayout, usePortrait } from './utils/phoneLayout';
import { Camera, MindCanvas } from './components/MindCanvas';
import { NotePopover } from './components/NotePopover';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StylePanel } from './components/StylePanel';
import { getAppearance, getLayoutMode, MAP_LAYOUTS } from './utils/mapAppearance';
import { placeDraggedNode } from './utils/dragLayout';
import { useSnapGrid } from './utils/snapGrid';
import { fileToAttachment, MAX_RAW_FILE, pickFiles } from './utils/attachments';
import { MAX_MODEL_BYTES, type Member } from '@/collab/protocol';
import { modelFormat } from '@/collab/model-format';
import { uploadAttachment } from '@/collab/client/files';
import { AiAssist } from './components/AiAssist';
import { addTreeNodes, applyAiActions } from './utils/aiActions';
import { type AiAction, AI_TEXTS_LIMIT, dropEcho, type TaskTreeItem } from '@/collab/ai-actions';
import type { Graph } from '@/collab/ai-text';
import { AiBuild, type BuildKind, type BuildResult } from './components/AiBuild';
import { addLinks, attachGraph, attachGraphReport, attachList, attachSticker, mapFromGraphReport, stickerItemsFrom } from './utils/aiBuild';
import { AiChat } from './components/AiChat';
import { requestNewTaskFocus } from './components/NodeTasks';
import { IconDialog, type IconPick, type IconTarget } from './components/IconPicker';
import { SelectionTranslator, TranslateDialog, type MapTranslation, type TranslateTarget } from './components/Translate';
import { SelectionToolbar, setSelectionHandlers, type SelectionTarget } from './components/SelectionToolbar';
import { showTranslation, shownText } from '@/collab/client/ai';
import { setAiScope, type AiScope } from '@/collab/client/ai';
import { CalendarView } from './components/CalendarView';
import { CommandPalette, type PaletteItem } from './components/CommandPalette';
import { GanttView } from './components/GanttView';
import { buildTemplate } from './data/mapTemplates';
import { HistoryWindow } from '@/collab/client/HistoryWindow';
import { readAllComments } from '@/collab/client/comments';
import { DeadlinePanel } from './components/DeadlinePanel';
import { dueItems } from '@/collab/calendar';
import { extractVideoLinks, type VideoLink } from './utils/videoEmbeds';
import { CustomIconEditor } from './components/CustomIconEditor';
import { StartScreen } from './components/StartScreen';
import { BoardSyncButton } from '@/collab/client/BoardSyncButton';
import { ChatDrawer } from '@/collab/client/ChatDrawer';
import { ServerStatus } from '@/collab/client/ServerStatus';
import { SyncBanner } from '@/collab/client/SyncBanner';
import { aiNodeTitle, TASK_TEXT_MAX } from '@/collab/ai-text';
import { AccountChip } from '@/collab/client/AccountChip';
import type { Collaborator, Directory, NodeLock, Project, ProjectSummary as SharedProjectSummary } from '@/collab/protocol';
import { mapKeyVersion, api, exportDocument, type ExportFormat, RequestFailure, sendJson } from '@/collab/client/api';
import { newId } from '@/collab/protocol';
import { acquireNodeLock, getForeignLock, getForeignLockInSubtree, lockBlockedMessage, releaseNodeLock, type LockSnapshot } from '@/collab/client/locks';
import { diffDocuments, equal, rebase } from '@/collab/merge';
import { store as deviceStore } from '@/collab/client/store';
import { confirmAction } from '@/collab/client/Confirm';
import { hasUnsentEdits, markDeletedForSync, rememberBase, syncAccountMaps, wasDeletedHere, wasOnServer } from '@/collab/client/account-sync';
import { mapBadge } from '@/collab/map-status';
import { applySync } from '@/collab/sync-merge';
import { renameMap, repairTitle, tieTitle } from '@/collab/rename';
import { useAccountEvents } from '@/collab/client/account-events';
import { askRename } from '@/collab/client/Confirm';
import { Confetti } from './components/Confetti';
import { useProjectParty } from './utils/useProjectParty';
import { ProjectSummary } from './components/ProjectSummary';
import { resolveCollisions } from './utils/collisionLayout';
import { logEvent } from '@/collab/client/app-log';

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
  canUndo?: boolean;
}

type TopMenu = 'none' | 'maps' | 'file' | 'theme' | 'more';

const MAX_HISTORY = 60;
const EMPTY_WORKSPACE: MindWorkspace = { schemaVersion: 4, activeMapId: '', theme: 'europa', maps: [], updatedAt: new Date(0).toISOString() };
/** Отмена действий относится только к открытой карте: остальные карты могла обновить синхронизация. */
function withMapFrom(current: MindWorkspace, snapshot: MindWorkspace): MindWorkspace {
  const map = snapshot.maps.find((m) => m.id === current.activeMapId);
  return map ? { ...current, maps: current.maps.map((m) => (m.id === map.id ? { ...map, updatedAt: m.updatedAt } : m)), updatedAt: new Date().toISOString() } : current;
}
const EDITOR_SESSION_KEY = 'tentacles_editor_session';

const DIRECTORY_CACHE_KEY = 'tentacles_directory_cache_v1';
interface DirectoryCache { projects: SharedProjectSummary[]; signedIn: boolean }

/** Последний список карт с сервера. Читается синхронно при монтировании, чтобы стартовый экран после F5 не был пустым до ответа API. */
function readDirectoryCache(): DirectoryCache | null {
  try {
    const raw = deviceStore.getItem(DIRECTORY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DirectoryCache>;
    return Array.isArray(parsed.projects) ? { projects: parsed.projects, signedIn: Boolean(parsed.signedIn) } : null;
  } catch {
    return null;
  }
}

function writeDirectoryCache(cache: DirectoryCache) {
  try { deviceStore.setItem(DIRECTORY_CACHE_KEY, JSON.stringify(cache)); } catch { /* private mode */ }
}

/** 8.2.0 · 4C-1: отступы под видимые шапку и нижнюю панель телефона. На десктопе панели нет — прежние 104/68. */
function fitInsets(): { top: number; bottom: number } {
  const dock = document.querySelector<HTMLElement>('.phone-dock');
  if (!dock || getComputedStyle(dock).display === 'none') return { top: 104, bottom: 68 };
  const header = document.querySelector<HTMLElement>('.top-header');
  const headerBottom = header && getComputedStyle(header).display !== 'none' ? header.getBoundingClientRect().bottom : 0;
  return { top: Math.ceil(headerBottom) + 12, bottom: Math.ceil(window.innerHeight - dock.getBoundingClientRect().top) + 12 };
}

/** 8.2.0 · 4D: центр зума кнопок «+/−» и «NN%» — центр контейнера холста (координаты относительно контейнера), не центр окна. */
function canvasCenter(): { x: number; y: number } {
  const el = document.querySelector<HTMLElement>('[data-testid="mind-canvas"]');
  if (!el) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const r = el.getBoundingClientRect();
  return { x: r.width / 2, y: r.height / 2 };
}

/** 8.2.7 п.1: смена раскладки; при входе в «В обе стороны» сторона ветвей сбрасывается. */
function layoutWith(m: MindMapDoc, mode: LayoutMode): MindMapDoc {
  if (mode !== 'balanced' || !m.nodes[m.rootId]) return { ...m, layout: mode };
  const nodes = { ...m.nodes };
  for (const id of m.nodes[m.rootId].children) {
    const n = nodes[id];
    if (n && n.side !== undefined) {
      const rest: Partial<typeof n> = { ...n };
      delete rest.side;
      nodes[id] = rest as typeof n;
    }
  }
  return { ...m, layout: mode, nodes };
}

export function App() {
  const [initialLoaded] = useState(loadWorkspace);
  const [inviteToken, setInviteToken] = useState<string | null>(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.hash.slice(1)).get('invite') : null
  );
  // Обновление страницы (F5) в той же вкладке возвращает в открытую карту, а не на стартовый экран.
  // Признак «я в редакторе» живёт в sessionStorage (только эта вкладка), поэтому новая вкладка
  // и новый запуск по-прежнему открывают стартовое окно. Invite-ссылка всегда открывает его.
  const [restoredSession] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (new URLSearchParams(window.location.hash.slice(1)).get('invite')) return false;
    try {
      return sessionStorage.getItem(EDITOR_SESSION_KEY) === '1' && (initialLoaded?.maps?.length ?? 0) > 0;
    } catch {
      return false;
    }
  });
  const [startScreenOpen, setStartScreenOpen] = useState(!restoredSession);
  // Список карт стартует из кэша (localStorage), а не из пустого массива: карточки видны сразу после F5.
  const [directoryCache] = useState<DirectoryCache | null>(() => (typeof window === 'undefined' ? null : readDirectoryCache()));
  const [sharedProjects, setSharedProjects] = useState<SharedProjectSummary[]>(() => directoryCache?.projects ?? []);
  const [signedIn, setSignedIn] = useState(() => directoryCache?.signedIn ?? false);
  const [directoryLoaded, setDirectoryLoaded] = useState(false);

  const refreshDirectory = useCallback(async () => {
    try {
      const dir = await api<Directory>('directory');
      setSharedProjects(dir.projects ?? []);
      setSignedIn(Boolean(dir.profile));
      writeDirectoryCache({ projects: dir.projects ?? [], signedIn: Boolean(dir.profile) });
      return dir;
    } catch {
      /* offline / server unavailable */
      return null;
    } finally {
      setDirectoryLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refreshDirectory();
    const onAuth = () => { void refreshDirectory(); };
    const onSharedSelected = () => { void refreshDirectory(); };
    const onHash = () => {
      const tok = new URLSearchParams(window.location.hash.slice(1)).get('invite');
      if (tok) {
        setInviteToken(tok);
        setStartScreenOpen(true);
      }
    };
    window.addEventListener('tentacles:auth-changed', onAuth);
    window.addEventListener('tentacles:shared-selected', onSharedSelected);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('tentacles:auth-changed', onAuth);
      window.removeEventListener('tentacles:shared-selected', onSharedSelected);
      window.removeEventListener('hashchange', onHash);
    };
  }, [refreshDirectory]);

  useEffect(() => {
    if (startScreenOpen) void refreshDirectory();
  }, [startScreenOpen, refreshDirectory]);

  const [store, setStore] = useState<{
    workspace: MindWorkspace;
    past: MindWorkspace[];
    future: MindWorkspace[];
    batch?: { key: string; at: number };
  }>(() => ({
    workspace: initialLoaded ?? EMPTY_WORKSPACE,
    past: [],
    future: [],
  }));
  const { workspace, past: historyPast, future: historyFuture } = store;
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const setWorkspace = useCallback(
    (
      next: MindWorkspace | ((prev: MindWorkspace) => MindWorkspace),
      clearHistory = false,
      recordHistory = false
    ) => {
      setStore((s) => ({
        workspace: typeof next === 'function' ? next(s.workspace) : next,
        past: clearHistory ? [] : recordHistory ? [...s.past.slice(-(MAX_HISTORY - 1)), s.workspace] : s.past,
        future: clearHistory || recordHistory ? [] : s.future,
      }));
    },
    []
  );

  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 8.10: Ctrl-выделение нескольких узлов (основной узел — selectedId).
  const [multiIds, setMultiIds] = useState<string[]>([]);
  const [customIconNodeId, setCustomIconNodeId] = useState<string | null>(null);
  const [canvasMenu, setCanvasMenu] = useState<{ x: number; y: number; world: { x: number; y: number } } | null>(null);
  const pointerWorldRef = useRef<{ x: number; y: number } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null);
  const [noteOpenId, setNoteOpenId] = useState<string | null>(null);
  const [linkFromId, setLinkFromId] = useState<string | null>(null);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    id: string;
    x: number;
    y: number;
    /** 8.08: меню открыто долгим нажатием на касании. */
    touch?: boolean;
  } | null>(null);

  const [topMenu, setTopMenu] = useState<TopMenu>('none');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [newMapTitle, setNewMapTitle] = useState('');
  const [addingMap, setAddingMap] = useState(false);

  const [fileHandle, setFileHandle] = useState<LocalFileHandle | null>(null);
  const [linkedFileName, setLinkedFileName] = useState<string | null>(null);
  const [hasUnsavedFile, setHasUnsavedFile] = useState(false);
  const [fontTick, setFontTick] = useState(0);
  const savedFileRef = useRef<string | null>(null);

  const [toast, setToast] = useState<ToastState | null>(null);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [nodeLocks, setNodeLocks] = useState<NodeLock[]>([]);
  const [mapMembers, setMapMembers] = useState<Member[]>([]);
  const [deadlinesOpen, setDeadlinesOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [ganttOpen, setGanttOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [aiNodeId, setAiNodeId] = useState<string | null>(null);
  /** 8.08: общее окно «ИИ предлагает — человек применяет». nodeId — куда вставить, без него — новая карта. */
  const [buildAi, setBuildAi] = useState<{ kind: BuildKind; nodeId?: string; auto?: boolean } | null>(null);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [iconNodeId, setIconNodeId] = useState<string | null>(null);
  /** 8.2.6 §2 (пакет): выделенные узлы, на которые применяется иконка (пусто — только iconNodeId). */
  const [iconTargetIds, setIconTargetIds] = useState<string[]>([]);
  const [translating, setTranslating] = useState<TranslateTarget | null>(null);
  /** Узел, который надо показать, когда откроется его карта (щелчок в календаре). */
  const [goTo, setGoTo] = useState<{ mapId: string; nodeId: string } | null>(null);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [lockIdentity, setLockIdentity] = useState<{ profileId: string | null; clientId: string } | null>(null);
  const presenceThrottle = useRef<{ at: number; timer: ReturnType<typeof setTimeout> | null; pending: Collaborator[] | null }>({ at: 0, timer: null, pending: null });
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isFirstRender = useRef(true);
  const pendingFitRef = useRef(true);
  const fitLayoutRef = useRef<unknown>(null);
  const pendingPinRef = useRef<{ id: string; screenX: number; screenY: number } | null>(null);
  const pendingRevealIdRef = useRef<string | null>(null);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  const activeMap = useMemo(() => {
    // A sync pass or deleting the last map can briefly produce an empty list.
    // Keep rendering safe while the repair effect below restores a workspace.
    const map = workspace.maps.find((m) => m?.id === workspace.activeMapId) ?? workspace.maps[0];
    return map ?? createBlankMap('Новый проект');
  }, [workspace]);

  useEffect(() => {
    if (workspace.maps.length > 0 || startScreenOpen) return;
    // Empty workspace is a valid start-screen state. Do not invent a map and
    // do not let account sync upload it automatically.
    setStartScreenOpen(true);
    try { deviceStore.removeItem(WORKSPACE_STORAGE_KEY); } catch { /* ignore */ }
  }, [workspace.maps.length, startScreenOpen]);

  const theme = THEMES[workspace.theme] ?? THEMES.europa;
  // Visual style is a personal preference stored per map in this browser; it is
  // never sent to collaborators. Only `layout` (spatial arrangement) is shared.
  const [localStyle, setLocalStyle] = useState<Partial<MapAppearance & SwayPrefs>>({});
  useEffect(() => {
    try { setLocalStyle(JSON.parse(deviceStore.getItem(`tentacles-style:${activeMap.id}`) || '{}') as Partial<MapAppearance & SwayPrefs>); }
    catch { setLocalStyle({}); }
  }, [activeMap.id]);
  const setStyle = useCallback((patch: Partial<MapAppearance & SwayPrefs>) => {
    logEvent('info', 'app', 'style-change', Object.keys(patch).join(','));
    setLocalStyle((prev) => {
      const next = { ...prev, ...patch };
      try { deviceStore.setItem(`tentacles-style:${activeMap.id}`, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, [activeMap.id]);
  // 8.09 П5: личный фон (только у вас) перекрывает фон карты; общий фон документа не меняется.
  const personal = useUserPrefs();
  // 8.10: «Выровнять задачи автоматически» — одно действие для панели стиля и верхней панели.
  const alignTasksAuto = () => {
    pendingFitRef.current = true;
    updateActiveMap((m) => ({ ...m, nodes: Object.fromEntries(Object.entries(m.nodes).map(([id, n]) => [id, { ...n, offset: undefined, layoutOffsets: undefined }])) }), true);
    showToast('Задачи выровнены. Ctrl+Z отменяет изменение.', 'success');
  };
  const appearance = useMemo(() => ({ ...getAppearance(activeMap), ...localStyle, background: personal.background ?? getAppearance(activeMap).background }) as MapAppearance, [activeMap, localStyle, personal.background]);
  const layoutMode = getLayoutMode(activeMap);
  const previousMode = useRef(layoutMode);
  // Restrict low-power mode to touch/mobile devices so 4-core desktops keep live tentacles & animated center octopus.
  const lowPower = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 960,
    []
  );
  const [soundMuted, setSoundMutedState] = useState(isSoundMuted);
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  // 8.2.7: музыка удалена из приложения; старый ключ настроек больше не нужен.
  useEffect(() => { try { localStorage.removeItem('tentacles-music-v1'); } catch { /* приватный режим */ } }, []);
  const toggleSound = useCallback(() => {
    setSoundMutedState((m) => { const next = !m; setSoundMuted(next); if (!next) playSound('toggle'); return next; });
  }, []);
  const toggleFullscreen = useCallback(() => {
    playSound('fullscreen');
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastState['tone'] = 'info', canUndo = false) => {
      if (tone === 'error') playSound('error');
      else if (tone === 'success') playSound('save');
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      const id = Date.now();
      setToast({ id, message, tone, canUndo });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, canUndo ? 5000 : 2800);
    },
    []
  );

  // Keep the original editor fully local-first, while applying remote project
  // snapshots from the collaboration bridge without treating them as local undo.
  useEffect(() => {
    const onRemoteMap = (event: Event) => {
      const { doc: incoming, baseline } = (event as CustomEvent<{ doc: MindMapDoc; baseline: MindMapDoc | null }>).detail;
      if (!incoming?.id) return;
      // Apply the incoming document in place — never hijack the screen the user is on
      // (opening a shared project is handled by handleOpenSharedProject / enter-editor).
      setStore((s) => {
        const idx = s.workspace.maps.findIndex((m) => m.id === incoming.id);
        const doc = idx >= 0 && baseline ? rebase(incoming, baseline, s.workspace.maps[idx]) : incoming;
        if (idx >= 0 && equal(s.workspace.maps[idx], doc)) return s;
        const maps = idx >= 0 ? s.workspace.maps.map((m, i) => (i === idx ? doc : m)) : [...s.workspace.maps, doc];
        return { ...s, workspace: { ...s.workspace, maps, updatedAt: doc.updatedAt } };
      });
    };
    const onEnterEditor = (event: Event) => {
      const ws = (event as CustomEvent<{ workspace?: MindWorkspace }>).detail?.workspace;
      if (ws?.maps?.length) {
        pendingFitRef.current = true;
        setStore({ workspace: ws, past: [], future: [] });
        setStartScreenOpen(false);
      }
    };
    const onPresence = (event: Event) => {
      const detail = (event as CustomEvent<{ peers?: Collaborator[]; members?: Member[] }>).detail;
      const peers = detail?.peers ?? [];
      const team = detail?.members ?? [];
      setMapMembers((old) => (JSON.stringify(old.map((m) => [m.id, m.name, m.role])) === JSON.stringify(team.map((m) => [m.id, m.name, m.role])) ? old : team));
      const t = presenceThrottle.current;
      const now = performance.now();
      // Курсоры приходят до 25 раз в секунду; карту перерисовываем реже, движение сглаживает CSS.
      if (now - t.at > 100) { t.at = now; setCollaborators(peers); return; }
      t.pending = peers;
      if (!t.timer) t.timer = setTimeout(() => { t.timer = null; t.at = performance.now(); if (t.pending) setCollaborators(t.pending); t.pending = null; }, 100);
    };
    const onNotice = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; tone?: ToastState['tone'] }>).detail;
      if (!detail?.message) return;
      if (/подключил/.test(detail.message)) playSound('join');
      else if (/отключил|вышел/.test(detail.message)) playSound('leave');
      showToast(detail.message, detail.tone ?? 'info');
    };
    window.addEventListener('tentacles:remote-map', onRemoteMap);
    window.addEventListener('tentacles:enter-editor', onEnterEditor);
    const onLocks = (event: Event) => {
      const detail = (event as CustomEvent<LockSnapshot>).detail;
      if (!detail) return;
      setNodeLocks(detail.locks ?? []);
      setLockIdentity({ profileId: detail.profileId, clientId: detail.clientId });
    };
    window.addEventListener('tentacles:presence', onPresence);
    window.addEventListener('tentacles:locks', onLocks);
    window.addEventListener('tentacles:notice', onNotice);
    return () => {
      window.removeEventListener('tentacles:remote-map', onRemoteMap);
      window.removeEventListener('tentacles:enter-editor', onEnterEditor);
      window.removeEventListener('tentacles:presence', onPresence);
      window.removeEventListener('tentacles:locks', onLocks);
      window.removeEventListener('tentacles:notice', onNotice);
    };
  }, [showToast]);

  // ===== Account sync: the server is the source of truth for this profile's maps, =====
  // ===== so the PC, the phone and any other browser always show the same cards.   =====
  const mapsSignature = workspace.maps.map((m) => m.id).join('|');
  const liveProjectRef = useRef<string | null>(null);
  const syncJobRef = useRef<Promise<void> | null>(null);
  const blockedNoteRef = useRef('');
  // Общая для всех проходов отметка: карта, созданная во время синхронизации, уходит на сервер сразу после неё.
  const againRef = useRef(false);
  useAccountEvents(signedIn);
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    let recheck: ReturnType<typeof setTimeout> | undefined;
    const pass = async (force: boolean) => {
      const outcome = await syncAccountMaps(workspaceRef.current, liveProjectRef.current, force);
      if (outcome.put.length || outcome.remove.length) {
        // Результат накладывается на текущее состояние и сразу сохраняется: F5 не может его потерять.
        const next = applySync(workspaceRef.current, outcome, rebase);
        saveWorkspace(next);
        workspaceRef.current = next;
        setStore((s) => ({ ...s, workspace: applySync(s.workspace, outcome, rebase) }));
      }
      if (outcome.blocked && outcome.blocked !== blockedNoteRef.current) showToast(outcome.blocked, 'info');
      blockedNoteRef.current = outcome.blocked ?? '';
      await refreshDirectory();
      window.dispatchEvent(new CustomEvent('tentacles:maps-changed'));
    };
    const run = (force = false): Promise<void> => {
      if (syncJobRef.current) { againRef.current = true; return syncJobRef.current.then(() => (force ? run(true) : undefined)); }
      const job = pass(force).catch(() => { /* офлайн: карты остаются в локальном кэше */ }).finally(() => {
        syncJobRef.current = null;
        if (againRef.current) { againRef.current = false; if (alive) void run(); else window.dispatchEvent(new CustomEvent('tentacles:account-event', { detail: { kind: 'refresh' } })); }
      });
      syncJobRef.current = job;
      return job;
    };
    void run();
    const wake = () => { void run(); };
    const onSyncNow = (event: Event) => {
      const done = (event as CustomEvent<{ done?: () => void } | null>).detail?.done;
      void run(true).finally(() => done?.());
    };
    const onEvent = (event: Event) => { const { kind } = (event as CustomEvent<{ kind: string }>).detail; if (kind === 'refresh' || kind.startsWith('map_')) { clearTimeout(recheck); recheck = setTimeout(wake, 150); } };
    window.addEventListener('tentacles:account-event', onEvent);
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    window.addEventListener('tentacles:keys-unlocked', wake);
    window.addEventListener('tentacles:sync-now', onSyncNow);
    const timer = window.setInterval(() => { if (!document.hidden) void run(); }, 45_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
      clearTimeout(recheck);
      window.removeEventListener('tentacles:account-event', onEvent);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('tentacles:keys-unlocked', wake);
      window.removeEventListener('tentacles:sync-now', onSyncNow);
    };
  }, [signedIn, mapsSignature, refreshDirectory, showToast]);

  // Другая вкладка создала карту: добавляем её сюда, иначе следующее автосохранение этой вкладки её затрёт.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== WORKSPACE_STORAGE_KEY || !event.newValue) return;
      const other = loadWorkspace();
      if (!other) return;
      setStore((s) => {
        const have = new Set(s.workspace.maps.map((m) => m.id));
        const extra = other.maps.filter((m) => !have.has(m.id) && !wasDeletedHere(m.id));
        return extra.length ? { ...s, workspace: { ...s.workspace, maps: [...s.workspace.maps, ...extra] } } : s;
      });
    };
    // Ключ открыли уже после запуска: возвращаем карты, которые лежали на устройстве зашифрованными.
    const onUnlocked = (event: Event) => {
      const maps = (event as CustomEvent<{ maps: MindMapDoc[] }>).detail.maps;
      setStore((s) => {
        const have = new Set(s.workspace.maps.map((m) => m.id));
        const extra = maps.filter((m) => !have.has(m.id));
        return extra.length ? { ...s, workspace: normalizeWorkspace({ ...s.workspace, maps: [...s.workspace.maps, ...extra] }) } : s;
      });
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('tentacles:maps-unlocked', onUnlocked);
    return () => { window.removeEventListener('storage', onStorage); window.removeEventListener('tentacles:maps-unlocked', onUnlocked); };
  }, []);

  // Открытая карта, у которой есть серверная копия, синхронизируется вживую; остальные — фоновым проходом.
  const liveProjectId = !startScreenOpen && sharedProjects.some((p) => p.id === activeMap.id) ? activeMap.id : null;
  liveProjectRef.current = liveProjectId;
  const aiScope = useMemo<AiScope>(() => ({ id: activeMap.id, projectId: liveProjectId }), [activeMap.id, liveProjectId]);
  useEffect(() => { setAiScope(aiScope); }, [aiScope]);
  // Вышли из карты: последняя правка (например, новое название) уходит сразу, а не со следующим проходом.
  const leftRef = useRef<string | null>(null);
  useEffect(() => {
    if (leftRef.current && leftRef.current !== liveProjectId) window.dispatchEvent(new CustomEvent('tentacles:account-event', { detail: { kind: 'refresh' } }));
    leftRef.current = liveProjectId;
  }, [liveProjectId]);
  useEffect(() => {
    if (startScreenOpen || (!signedIn && !directoryLoaded)) return;
    try {
      if (liveProjectId) deviceStore.setItem('tentacles_active_project', liveProjectId);
      else deviceStore.removeItem('tentacles_active_project');
    } catch { /* private mode */ }
    window.dispatchEvent(new CustomEvent('tentacles:active-project', { detail: { projectId: liveProjectId } }));
    setCommentCounts({});
    if (!liveProjectId) return;
    let alive = true;
    const count = () => { void api<{ counts: Record<string, number> }>(`projects/${liveProjectId}/comments`).then((r) => { if (alive) setCommentCounts(r.counts); }, () => {}); };
    count();
    window.addEventListener('tentacles:comments', count);
    return () => { alive = false; window.removeEventListener('tentacles:comments', count); };
  }, [liveProjectId, startScreenOpen, signedIn, directoryLoaded]);

  // Trigger a clean single re-measure once webfonts finish loading
  useEffect(() => {
    let mounted = true;
    document.fonts?.ready.then(() => {
      if (mounted) setFontTick((t) => t + 1);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // 8.2.7 п.7: чертёж меряет узлы моноширинным шрифтом. Он подгружается лениво, поэтому после загрузки
  // раскладку пересчитываем: иначе превью и итог отпускания считались бы по разным ширинам текста.
  const blueprintStyle = activeMap ? getAppearance(activeMap).style === 'blueprint' : false;
  useEffect(() => {
    if (!blueprintStyle || !document.fonts?.load) return;
    let alive = true;
    void Promise.all([document.fonts.load('400 14px "JetBrains Mono"'), document.fonts.load('600 14px "JetBrains Mono"')])
      .catch(() => undefined)
      .then(() => { if (alive) setFontTick((t) => t + 1); });
    return () => { alive = false; };
  }, [blueprintStyle]);

  // Запоминаем, находится ли пользователь в редакторе (для восстановления после F5).
  useEffect(() => {
    try { sessionStorage.setItem(EDITOR_SESSION_KEY, startScreenOpen ? '0' : '1'); } catch { /* private mode */ }
  }, [startScreenOpen]);

  // Локальный кэш сохраняется всегда, в том числе со стартового экрана.
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const saved = saveWorkspace(workspace);
    if (!saved) showToast('Браузеру не хватило места для вложений — сохраните карту в JSON-файл', 'error');
    if (linkedFileName) setHasUnsavedFile(JSON.stringify(workspace) !== savedFileRef.current);
  }, [workspace, linkedFileName, showToast]);

  useEffect(() => {
    if (!canvasMenu) return;
    const close = () => setCanvasMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', onKey); };
  }, [canvasMenu]);



  // Close top dropdowns on outside pointerdown
  useEffect(() => {
    if (topMenu === 'none') return;
    const onDown = () => {
      setTopMenu('none');
      setAddingMap(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [topMenu]);

  // Sync HTML background class / title
  useEffect(() => {
    document.title = `${activeMap.title} — ТЕНТАКЛИ`;
    document.documentElement.classList.toggle('dark', theme.isDark);
  }, [activeMap.title, theme.isDark]);

  // Compute task stats, filter highlight, and full IOctopus layout
  const stats = useMemo(
    () => computeWorkspaceStats(activeMap),
    [activeMap.nodes, activeMap.rootId, activeMap.centers]
  );

  const filterInfo = useMemo(
    () => computeFilterHighlight(activeMap, searchQuery, quickFilter),
    [activeMap, searchQuery, quickFilter]
  );

  const layout = useMemo(() => {
    void fontTick;
    return resolveCollisions(computeWorkspaceLayout(
      activeMap,
      stats,
      filterInfo.active ? filterInfo.ancestors : undefined,
      appearance
    ), activeMap);
  }, [activeMap, stats, filterInfo, fontTick, appearance]);

  // Fit map cleanly into viewport
  const fitToScreen = useCallback(
    (targetLayout = layout, maxZoom = 1.04) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const padX = vw < 640 ? 28 : 68;
      const { top: padTop, bottom: padBot } = fitInsets();
      const availW = Math.max(200, vw - padX * 2);
      const availH = Math.max(200, vh - padTop - padBot);
      const b = targetLayout.bounds;
      const scale = Math.min(maxZoom, Math.min(availW / b.width, availH / b.height));
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      setCamera({
        zoom: scale,
        x: vw / 2 - cx * scale,
        y: padTop + availH / 2 - cy * scale,
      });
    },
    [layout]
  );

  useEffect(() => {
    if (previousMode.current === layoutMode) return;
    previousMode.current = layoutMode;
    fitToScreen();
  }, [layoutMode, fitToScreen]);

  // Run pending fit / pin / reveal after layout updates
  useEffect(() => {
    // 8.2.0 · 4C-1: «вписать» запускает только смена раскладки. Выбор узла (касание) отложенную вписку не выполняет:
    // иначе прикосновение приближало карту, если вписка была поставлена действием без смены раскладки.
    const layoutChanged = fitLayoutRef.current !== layout;
    fitLayoutRef.current = layout;
    if (pendingFitRef.current) {
      pendingFitRef.current = false;
      if (layoutChanged) {
        fitToScreen(layout);
        return;
      }
    }

    if (pendingPinRef.current) {
      const { id, screenX, screenY } = pendingPinRef.current;
      pendingPinRef.current = null;
      const ln = layout.nodes[id];
      if (ln) {
        setCamera((prev) => {
          const newSx = (ln.x + ln.width / 2) * prev.zoom + prev.x;
          const newSy = ln.lineY * prev.zoom + prev.y;
          return {
            ...prev,
            x: prev.x + (screenX - newSx),
            y: prev.y + (screenY - newSy),
          };
        });
      }
    }

    if (pendingRevealIdRef.current) {
      const id = pendingRevealIdRef.current;
      pendingRevealIdRef.current = null;
      const ln = layout.nodes[id];
      if (ln) {
        setCamera((prev) => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const marginX = 96;
          const marginY = 96;
          const sx1 = ln.x * prev.zoom + prev.x;
          const sx2 = (ln.x + ln.width) * prev.zoom + prev.x;
          const sy1 = ln.y * prev.zoom + prev.y;
          const sy2 = (ln.y + ln.height) * prev.zoom + prev.y;
          let dx = 0;
          let dy = 0;
          if (sx1 < marginX) dx = marginX - sx1;
          else if (sx2 > vw - marginX) dx = vw - marginX - sx2;
          if (sy1 < marginY) dy = marginY - sy1;
          else if (sy2 > vh - marginY) dy = vh - marginY - sy2;
          if (dx === 0 && dy === 0) return prev;
          return { ...prev, x: prev.x + dx, y: prev.y + dy };
        });
      }
    }
  }, [layout, fitToScreen, selectedId]);

  // Refit slightly when fonts settle on very first view
  useEffect(() => {
    if (fontTick === 1) {
      fitToScreen(layout);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontTick]);

  const pinNode = useCallback(
    (id: string) => {
      const ln = layout.nodes[id];
      if (!ln) return;
      const c = cameraRef.current;
      pendingPinRef.current = {
        id,
        screenX: (ln.x + ln.width / 2) * c.zoom + c.x,
        screenY: ln.lineY * c.zoom + c.y,
      };
    },
    [layout]
  );

  // Update active map atomically with optional Undo snapshot (React 19 StrictMode safe)
  const updateActiveMap = useCallback(
    (updater: (prev: MindMapDoc) => MindMapDoc, recordHistory = true, batchKey?: string) => {
      const now = Date.now();
      setStore((s) => {
        const cur =
          s.workspace.maps.find((m) => m.id === s.workspace.activeMapId) ?? s.workspace.maps[0];
        const next = tieTitle(cur, updater(cur));
        if (next === cur) return s;
        const isContinuation = batchKey && s.batch?.key === batchKey && now - s.batch.at < 650;
        return {
          workspace: {
            ...s.workspace,
            updatedAt: new Date().toISOString(),
            maps: s.workspace.maps.map((m) => (m.id === cur.id ? next : m)),
          },
          past: recordHistory && !isContinuation ? [...s.past.slice(-(MAX_HISTORY - 1)), s.workspace] : s.past,
          future: recordHistory ? [] : s.future,
          batch: batchKey ? { key: batchKey, at: now } : undefined,
        };
      });
    },
    []
  );

  const [snapOn, setSnapOn] = useSnapGrid();
  /** 8.2.0 этап 4Б: телефон (портрет и ландшафт с тачем) — шапка, нижняя панель и листы. */
  const phone = usePhoneLayout();
  const portraitNow = usePortrait();
  // 8.08 · п.8: оверлеи не перекрывают друг друга.
  // Заметка и стиль-панель — обе справа: открытие одной закрывает другую.
  useEffect(() => { if (topMenu === 'theme' && noteOpenId) setNoteOpenId(null); }, [topMenu]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (noteOpenId && topMenu === 'theme') setTopMenu('none'); }, [noteOpenId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Телефон в портрете: сроки (слева, на всю ширину) не вместе с заметкой и стилем; колонка инструментов сворачивается.
  const phonePortrait = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px) and (orientation: portrait)').matches;
  useEffect(() => {
    if (!deadlinesOpen || !phonePortrait()) return;
    setNoteOpenId(null); setTopMenu('none');
  }, [deadlinesOpen]);
  useEffect(() => { if (noteOpenId && deadlinesOpen && phonePortrait()) setDeadlinesOpen(false); }, [noteOpenId]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleUndo = useCallback(() => {
    setEditingId(null);
    // 8.2.5: звук только когда есть что отменить.
    if (historyPast.length) playSound('undo');
    setStore((s) => {
      if (s.past.length === 0) return s;
      const previous = s.past[s.past.length - 1];
      return {
        workspace: withMapFrom(s.workspace, previous),
        past: s.past.slice(0, -1),
        future: [s.workspace, ...s.future.slice(0, MAX_HISTORY - 1)],
      };
    });
  }, [historyPast.length, historyFuture.length]);

  const handleRedo = useCallback(() => {
    setEditingId(null);
    if (historyFuture.length) playSound('redo');
    setStore((s) => {
      if (s.future.length === 0) return s;
      const next = s.future[0];
      return {
        workspace: withMapFrom(s.workspace, next),
        past: [...s.past.slice(-(MAX_HISTORY - 1)), s.workspace],
        future: s.future.slice(1),
      };
    });
  }, [historyPast.length, historyFuture.length]);

  // Editing locks: first editor wins until release or expiry.
  const ensureUnlocked = useCallback((id: string): boolean => {
    const foreign = getForeignLock(id);
    if (foreign) {
      showToast(lockBlockedMessage(foreign, lockIdentity?.profileId), 'info');
      return false;
    }
    return true;
  }, [lockIdentity?.profileId, showToast]);

  /** Переименование из любого места: список слева, стартовый экран, кабинет, «Друзья». */
  const renameAnywhere = useCallback(async (id: string, title: string) => {
    try {
      if (!workspaceRef.current.maps.some((m) => m.id === id)) {
        const project = await api<Project>(`projects/${id}`);
        const changes = diffDocuments(project.document, renameMap(project.document, title));
        if (changes.length) await api(`projects/${id}`, sendJson('PATCH', { operationId: newId(), label: 'Карта переименована', changes }));
      } else {
        const map = workspaceRef.current.maps.find((m) => m.id === id)!;
        if (id === liveProjectRef.current && !ensureUnlocked(map.rootId)) return;
        const next = { ...workspaceRef.current, maps: workspaceRef.current.maps.map((m) => (m.id === id ? renameMap(m, title) : m)) };
        workspaceRef.current = next;
        saveWorkspace(next);
        setStore((s) => ({ ...s, workspace: { ...s.workspace, maps: s.workspace.maps.map((m) => (m.id === id ? renameMap(m, title) : m)) } }));
      }
      window.dispatchEvent(new CustomEvent('tentacles:account-event', { detail: { kind: 'refresh' } }));
    } catch (e) { showToast(e instanceof Error ? e.message : 'Не удалось переименовать карту', 'error'); }
  }, [ensureUnlocked, showToast]);
  useEffect(() => {
    const onRename = (event: Event) => { const { id, title } = (event as CustomEvent<{ id: string; title: string }>).detail; void renameAnywhere(id, title); };
    window.addEventListener('tentacles:rename-map', onRename);
    return () => window.removeEventListener('tentacles:rename-map', onRename);
  }, [renameAnywhere]);
  // Карты, где центр переименовали в прежней версии программы: название догоняет центр при открытии.
  const canRepair = !startScreenOpen && directoryLoaded && sharedProjects.find((p) => p.id === activeMap.id)?.role !== 'viewer';
  useEffect(() => { if (canRepair) updateActiveMap(repairTitle, false); }, [canRepair, activeMap.id, updateActiveMap]);

  const startLockedEdit = useCallback((id: string) => {
    if (!ensureUnlocked(id)) return;
    window.dispatchEvent(new CustomEvent('tentacles:selection', { detail: { nodeId: id } }));
    setSelectedId(id);
    setEditingId(id);
    void acquireNodeLock(id).then((res) => {
      if (!res.ok) {
        setEditingId((cur) => (cur === id ? null : cur));
        showToast(res.message || 'Ветка занята другим участником', 'info');
      }
    });
  }, [ensureUnlocked, showToast]);

  const releaseNodeIfIdle = useCallback((id: string, nextNoteId?: string | null, nextIconId?: string | null) => {
    const nId = nextNoteId === undefined ? noteOpenId : nextNoteId;
    const iId = nextIconId === undefined ? customIconNodeId : nextIconId;
    if (nId !== id && iId !== id) releaseNodeLock(id);
  }, [customIconNodeId, noteOpenId]);

  const toggleNoteForNode = useCallback((id: string) => {
    if (noteOpenId === id) {
      setNoteOpenId(null);
      if (editingId !== id && customIconNodeId !== id) releaseNodeLock(id);
      return;
    }
    // Занятую ветку можно открыть: заметка только для чтения, комментарии работают.
    const prev = noteOpenId;
    setSelectedId(id);
    setNoteOpenId(id);
    if (prev && prev !== id && editingId !== prev && customIconNodeId !== prev) releaseNodeLock(prev);
    void acquireNodeLock(id).then((res) => {
      if (!res.ok) {
        showToast(res.message || 'Ветка занята другим участником', 'info');
      }
    });
  }, [customIconNodeId, editingId, noteOpenId, showToast]);

  const openCustomIconForNode = useCallback((id: string) => {
    if (!ensureUnlocked(id)) return;
    setCustomIconNodeId(id);
    void acquireNodeLock(id).then((res) => {
      if (!res.ok) {
        setCustomIconNodeId((cur) => (cur === id ? null : cur));
        showToast(res.message || 'Ветка занята другим участником', 'info');
      }
    });
  }, [ensureUnlocked, showToast]);

  // Node mutations
  /** 8.2.6 §2: все выделенные узлы (основной + Ctrl-выделение), которые есть в карте. */
  const selectionIds = useMemo(() => {
    if (!selectedId) return [] as string[];
    const extra = multiIds.filter((id) => id !== selectedId && Boolean(activeMap.nodes[id]));
    return activeMap.nodes[selectedId] ? [selectedId, ...extra] : extra;
  }, [selectedId, multiIds, activeMap]);
  const selectionTargets = useMemo<IconTarget[] | undefined>(() => (selectionIds.length > 1
    ? selectionIds.map((id) => ({ id, text: activeMap.nodes[id]?.text ?? '' })) : undefined), [selectionIds, activeMap]);
  /** Иконки для нескольких узлов — одна правка карты (один Ctrl+Z). */
  const patchIcons = useCallback((picks: IconPick[]) => {
    logEvent('info', 'app', 'icon-set', picks.length > 1 ? `узлов: ${picks.length}` : '');
    const allowed = picks.filter((p) => ensureUnlocked(p.id));
    if (!allowed.length) return;
    // 8.2.7 §2: звук только если иконка реально сменилась.
    if (allowed.some((p) => { const t = activeMap.nodes[p.id]; return t && !(t.icon === p.icon && !t.customIcon && t.customSvg === p.customSvg); })) playSound('icon');
    updateActiveMap((m) => {
      const nodes = { ...m.nodes }; let changed = false;
      for (const p of allowed) {
        const t = nodes[p.id];
        if (!t || (t.icon === p.icon && !t.customIcon && t.customSvg === p.customSvg)) continue;
        // 8.2.7 §3: иконка из каталога и SVG из ИИ взаимно исключают друг друга.
        nodes[p.id] = { ...t, icon: p.icon, customIcon: undefined, customSvg: p.customSvg }; changed = true;
      }
      return changed ? { ...m, nodes, updatedAt: new Date().toISOString() } : m;
    }, true);
  }, [activeMap, ensureUnlocked, updateActiveMap]);
  /** Открыть галерею иконок для узла; если узел в выделении — для всего выделения. */
  const openIconFor = useCallback((id: string) => {
    setIconTargetIds(selectionIds.length > 1 && selectionIds.includes(id) ? selectionIds : []);
    setIconNodeId(id);
  }, [selectionIds]);
  const patchNode = useCallback(
    (id: string, patch: Partial<MindNode>, recordHistory = true, batchKey?: string) => {
      const onlyCollapse = Object.keys(patch).length === 1 && 'collapsed' in patch;
      if (!onlyCollapse && !ensureUnlocked(id)) return;
      updateActiveMap((m) => {
        const target = m.nodes[id];
        if (!target || Object.entries(patch).every(([key, value]) => target[key as keyof MindNode] === value)) return m;
        return {
          ...m,
          nodes: { ...m.nodes, [id]: { ...target, ...patch } },
          updatedAt: new Date().toISOString(),
        };
      }, recordHistory, batchKey);
    },
    [ensureUnlocked, updateActiveMap]
  );

  // Вложения: файлы, картинки и снимки из буфера обмена хранятся в карте.
  // 3D-модели и файлы больше 1,2 МБ сразу уходят на сервер зашифрованными: в кэш браузера они не помещаются.
  const attachOne = useCallback(async (file: File, isPaste = false): Promise<{ attachment?: NodeAttachment; error?: string }> => {
    const model = modelFormat(file.name);
    if (file.size > MAX_MODEL_BYTES) return { error: `«${file.name}» больше 50 МБ. Уменьшите файл и попробуйте снова.` };
    if (file.type.startsWith('image/') || (!model && file.size <= MAX_RAW_FILE)) return fileToAttachment(file, isPaste);
    const mapId = liveProjectRef.current;
    if (!mapId && file.size > MAX_RAW_FILE) return { error: `«${file.name}» больше 1,2 МБ. Войдите в аккаунт, чтобы хранить большие файлы на сервере.` };
    try {
      showToast(model ? `Готовим 3D-модель «${file.name}»…` : `Загружаем «${file.name}»…`, 'info');
      const buffer = await file.arrayBuffer();
      let thumb: string | undefined;
      if (model) {
        const { modelThumbnail } = await import('@/collab/client/three/scene');
        thumb = await modelThumbnail(file.name, buffer);
      }
      if (!mapId) {
        const inline = await fileToAttachment(file, isPaste);
        return inline.attachment ? { attachment: { ...inline.attachment, thumb } } : inline;
      }
      return { attachment: await uploadAttachment(mapId, mapKeyVersion(mapId) > 0, { name: file.name, mime: file.type || 'application/octet-stream', size: file.size, kind: 'file', addedAt: new Date().toISOString(), thumb }, new Uint8Array(buffer)) };
    } catch (e) {
      return { error: e instanceof Error ? `«${file.name}»: ${e.message}` : 'Не удалось добавить файл' };
    }
  }, [showToast]);

  const handleAttachFiles = useCallback(
    async (nodeId: string, files: File[], isPaste = false) => {
      if (!files.length || !activeMap.nodes[nodeId]) return;
      if (!ensureUnlocked(nodeId)) return;
      const added = [];
      const problems = [];
      for (const file of files) {
        const result = await attachOne(file, isPaste);
        if (result.attachment) added.push(result.attachment);
        else if (result.error) problems.push(result.error);
      }
      if (added.length) {
        const existing = activeMap.nodes[nodeId].attachments ?? [];
        patchNode(nodeId, { attachments: [...existing, ...added] }, true);
        setNoteOpenId(nodeId);
        showToast(
          added.length === 1 ? `Прикреплён «${added[0].name}»` : `Прикреплено файлов: ${added.length}`,
          'success'
        );
      }
      if (problems.length) showToast(problems[0], 'error');
    },
      [activeMap.nodes, ensureUnlocked, patchNode, showToast]
  );

  /** Вставленная ссылка на видео становится карточкой с миниатюрой в той же задаче. */
  const handleAttachVideos = useCallback(
    (nodeId: string, links: VideoLink[]) => {
      const node = activeMap.nodes[nodeId];
      if (!node || !links.length) return;
      if (!ensureUnlocked(nodeId)) return;
      const existing = node.videos ?? [];
      const seen = new Set(existing.map((v) => `${v.provider}:${v.id}`));
      const added = links
        .filter((link) => !seen.has(`${link.provider}:${link.id}`))
        .map((link) => ({ ...link, addedAt: new Date().toISOString() }));
      if (!added.length) {
        setNoteOpenId(nodeId);
        return;
      }
      patchNode(nodeId, { videos: [...existing, ...added] }, true);
      setNoteOpenId(nodeId);
      showToast(added.length === 1 ? 'Видео добавлено с миниатюрой' : `Видео добавлено: ${added.length}`, 'success');
    },
      [activeMap.nodes, ensureUnlocked, patchNode, showToast]
  );

  const handlePickAttachments = useCallback(
    async (nodeId: string) => {
      const files = await pickFiles();
      await handleAttachFiles(nodeId, files);
    },
    [handleAttachFiles]
  );

  const handleRemoveAttachment = useCallback(
    (nodeId: string, attachmentId: string) => {
      const node = activeMap.nodes[nodeId];
      if (!node?.attachments) return;
      if (!ensureUnlocked(nodeId)) return;
      patchNode(nodeId, { attachments: node.attachments.filter((a) => a.id !== attachmentId) }, true);
    },
    [activeMap.nodes, patchNode]
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (startScreenOpen || customIconNodeId || editingId || helpOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable || target.closest('[data-testid="chat-drawer"]'))) return;
      const files = Array.from(e.clipboardData?.items ?? [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((file): file is File => Boolean(file));
      const clipboardText = e.clipboardData?.getData('text/plain') ?? '';
      const videos = extractVideoLinks(clipboardText);
      if (!files.length && !videos.length) return;
      e.preventDefault();
      const nodeId = noteOpenId ?? selectedId;
      if (nodeId) {
        if (files.length) void handleAttachFiles(nodeId, files, true);
        if (videos.length) handleAttachVideos(nodeId, videos);
        return;
      }
      // Nothing selected: create a task next to the mouse cursor and attach the clipboard there.
      const world = pointerWorldRef.current ?? { x: 0, y: 0 };
      void createTaskAtPoint(world, files, videos.length ? 'Видео из буфера обмена' : 'Новая задача', videos);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [startScreenOpen, customIconNodeId, editingId, helpOpen, noteOpenId, selectedId, handleAttachFiles, handleAttachVideos]);

  /** «Добавить центр»: independent project/subproject on this map. */
  const createCenterAtPoint = useCallback(
    async (world: { x: number; y: number }, files: File[] = [], text = 'Новый центр') => {
    logEvent('info', 'app', 'center-add');
      const res = addCenter(activeMap, text, { x: world.x, y: world.y });
      let next = res.map;
      const added = [];
      for (const file of files) {
        const r = await attachOne(file, true);
        if (r.attachment) added.push(r.attachment);
        else if (r.error) showToast(r.error, 'error');
      }
      if (added.length) {
        next = { ...next, nodes: { ...next.nodes, [res.newId]: { ...next.nodes[res.newId], attachments: added } } };
      }
      updateActiveMap(() => next, true);
      setSelectedId(res.newId);
      if (files.length) setNoteOpenId(res.newId);
      else { setEditingId(res.newId); setJustCreatedId(res.newId); }
      showToast('Добавлен независимый центр. Связать с другим центром можно кнопкой связи.', 'success');
    },
    [activeMap, showToast, updateActiveMap]
  );

  /** Create a root-level task at a world position (right-click menu / Ctrl+V on empty space). */
  const createTaskAtPoint = useCallback(
    async (world: { x: number; y: number }, files: File[] = [], text = 'Новая задача', videos: VideoLink[] = []) => {
    logEvent('info', 'app', 'node-add-canvas');
      const rootLayout = layout.nodes[activeMap.rootId];
      const side: NodeSide = rootLayout && world.x < rootLayout.x + rootLayout.width / 2 ? 'left' : 'right';
      const res = addChildNode(activeMap, activeMap.rootId, { side, text });
      if (res.map === activeMap) return;
      let placed = res.map;
      if (files.length || videos.length) {
        const added = [];
        for (const file of files) {
          const r = await attachOne(file, true);
          if (r.attachment) added.push(r.attachment);
          else if (r.error) showToast(r.error, 'error');
        }
        const videoItems = videos.map((video) => ({ ...video, addedAt: new Date().toISOString() }));
        placed = {
          ...placed,
          nodes: {
            ...placed.nodes,
            [res.newId]: {
              ...placed.nodes[res.newId],
              ...(added.length ? { attachments: added } : {}),
              ...(videoItems.length ? { videos: videoItems } : {}),
              status: 'todo',
            },
          },
        };
      }
      // Keep the new task where the user pointed instead of the automatic slot.
      const approxWidth = 120;
      placed = placeDraggedNode(placed, res.newId, { x: world.x - approxWidth / 2, y: world.y - 14 }, null, side);
      updateActiveMap(() => placed, true);
      setSelectedId(res.newId);
      if (files.length || videos.length) setNoteOpenId(res.newId);
      else { setEditingId(res.newId); setJustCreatedId(res.newId); }
      showToast(files.length || videos.length ? 'Создана задача с вложением из буфера обмена' : 'Задача добавлена', 'success');
    },
    [activeMap, layout.nodes, showToast, updateActiveMap]
  );

  const handleAddChild = useCallback(
    (parentId: string, side?: NodeSide) => {
    logEvent('info', 'app', 'node-add-child');
      const res = addChildNode(activeMap, parentId, { side });
      if (res.map === activeMap) {
        // «+» на узле последнего уровня ничего не создаёт, и говорим почему.
        if (activeMap.nodes[parentId] && !canAddChild(activeMap.nodes, parentId)) showToast(`Достигнут предел глубины: ${MAX_DEPTH} уровней`, 'error');
        return;
      }
      playSound('add');
      pinNode(parentId);
      updateActiveMap(() => res.map, true);
      setSelectedId(res.newId);
      setEditingId(res.newId);
      setJustCreatedId(res.newId);
      pendingRevealIdRef.current = res.newId;
    },
    [activeMap, pinNode, updateActiveMap]
  );

  const handleAddSibling = useCallback(
    (nodeId: string, position: 'before' | 'after' = 'after') => {
    logEvent('info', 'app', 'node-add-sibling');
      const res = addSiblingNode(activeMap, nodeId, position);
      if (res.map === activeMap) return;
      playSound('sibling');
      pinNode(nodeId);
      updateActiveMap(() => res.map, true);
      setSelectedId(res.newId);
      setEditingId(res.newId);
      setJustCreatedId(res.newId);
      pendingRevealIdRef.current = res.newId;
    },
    [activeMap, pinNode, updateActiveMap]
  );

  const handleCommitEdit = useCallback(
    (id: string, rawText: string) => {
      const cleaned = rawText.trim();
      setEditingId(null);
      if (!cleaned && justCreatedId === id) {
        setJustCreatedId(null);
        const res = deleteNodeSubtree(activeMap, id);
        updateActiveMap(() => res.map, false);
        setSelectedId(res.nextSelectedId);
        releaseNodeIfIdle(id);
        return;
      }
      setJustCreatedId(null);
      if (!cleaned) { releaseNodeIfIdle(id); return; }
      const cur = activeMap.nodes[id];
      if (!cur || cur.text === cleaned) { releaseNodeIfIdle(id); return; }
      playSound('edit');
      patchNode(id, { text: cleaned }, true);
      releaseNodeIfIdle(id);
    },
    [activeMap, justCreatedId, patchNode, releaseNodeIfIdle, updateActiveMap]
  );

  const handleCancelEdit = useCallback(
    (id: string) => {
      setEditingId(null);
      if (justCreatedId === id) {
        setJustCreatedId(null);
        const res = deleteNodeSubtree(activeMap, id);
        updateActiveMap(() => res.map, false);
        setSelectedId(res.nextSelectedId);
      }
      releaseNodeIfIdle(id);
    },
    [activeMap, justCreatedId, releaseNodeIfIdle, updateActiveMap]
  );

  const handleCycleStatus = useCallback(
    (id: string) => {
      const n = activeMap.nodes[id];
      if (!n || id === activeMap.rootId) return;
      if (n.status === 'none') {
        playSound('status');
        patchNode(id, { status: 'todo' });
        return;
      }
      const idx = TASK_STATUS_CYCLE.indexOf(n.status);
      const next = TASK_STATUS_CYCLE[(idx + 1) % TASK_STATUS_CYCLE.length];
      playSound('status');
      patchNode(id, { status: next });
    },
    [activeMap.nodes, activeMap.rootId, patchNode]
  );

  const handleToggleCollapse = useCallback(
    (id: string) => {
      const n = activeMap.nodes[id];
      if (!n || n.children.length === 0) return;
      if (n.parentId === null && !n.collapsed) {
        setQuickFilter('all');
        setSearchQuery('');
        setSearchOpen(false);
      }
      pinNode(id);
      playSound(n.collapsed ? 'expand' : 'collapse');
      patchNode(id, { collapsed: !n.collapsed });
    },
    [activeMap.nodes, patchNode, pinNode]
  );

  const handleDeleteNode = useCallback(
    (id: string) => {
    logEvent('info', 'app', 'node-delete');
      if (id === activeMap.rootId) return;
      const target = activeMap.nodes[id];
      if (!target) return;
      const blocking = getForeignLockInSubtree(activeMap, id);
      if (blocking) {
        showToast(lockBlockedMessage(blocking, lockIdentity?.profileId), 'info');
        return;
      }
      const res = deleteNodeSubtree(activeMap, id);
      if (res.removedCount === 0) return;
      playSound('delete');
      updateActiveMap(() => res.map, true);
      setSelectedId(res.nextSelectedId);
      setEditingId(null);
      if (noteOpenId === id) { setNoteOpenId(null); releaseNodeLock(id); }
      showToast(
        res.removedCount > 1
          ? `Удалена ветка «${target.text}» и ${res.removedCount - 1} подвет.`
          : `Удалена ветка «${target.text}»`,
        'info',
        true
      );
    },
    [activeMap, lockIdentity?.profileId, noteOpenId, showToast, updateActiveMap]
  );

  const handleDuplicateNode = useCallback(
    (id: string) => {
    logEvent('info', 'app', 'node-duplicate');
      if (id === activeMap.rootId) return;
      const res = duplicateNodeSubtree(activeMap, id);
      if (res.map === activeMap) return;
      updateActiveMap(() => res.map, true);
      setSelectedId(res.newId);
      pendingRevealIdRef.current = res.newId;
    },
    [activeMap, updateActiveMap]
  );

  const handlePlaceNode = useCallback(
    (id: string, position: { x: number; y: number }, targetId: string | null, side?: NodeSide, motion?: { x: number; y: number }) => {
    logEvent('info', 'app', 'node-move');
      if (!ensureUnlocked(id)) return;
      playSound('drop');
      updateActiveMap((m) => placeDraggedNode(m, id, position, targetId, side, motion), true);
    },
    [ensureUnlocked, updateActiveMap]
  );

  const handleFlipSide = useCallback(
    (id: string) => {
    logEvent('info', 'app', 'node-flip-side');
      const n = activeMap.nodes[id];
      if (!n?.parentId || activeMap.nodes[n.parentId]?.parentId !== null) return;
      patchNode(id, { side: n.side === 'left' ? 'right' : 'left' }, true);
    },
    [activeMap.nodes, patchNode]
  );

  const handleCompleteLink = useCallback(
    (toId: string) => {
      if (!linkFromId) return;
      if (toId === linkFromId) {
        setLinkFromId(null);
        return;
      }
      const exists = activeMap.links.some(
        (l) =>
          (l.fromId === linkFromId && l.toId === toId) ||
          (l.fromId === toId && l.toId === linkFromId)
      );
      if (!exists) {
        playSound('link');
        const color = getResolvedColor(activeMap.nodes, linkFromId);
        updateActiveMap(
          (m) => ({
            ...m,
            links: [...m.links, { id: uid('lnk'), fromId: linkFromId, toId, color }],
          }),
          true
        );
        showToast('Связь добавлена. Кликните по линии, чтобы подписать.', 'success');
      }
      setLinkFromId(null);
    },
    [activeMap.links, activeMap.nodes, activeMap.rootId, linkFromId, showToast, updateActiveMap]
  );

  const handleDeleteLink = useCallback(
    (id: string) => {
      playSound('unlink');
      updateActiveMap(
        (m) => ({ ...m, links: m.links.filter((l) => l.id !== id) }),
        true
      );
    },
    [updateActiveMap]
  );

  const handleUpdateLinkLabel = useCallback(
    (id: string, label: string) => {
      updateActiveMap(
        (m) => ({
          ...m,
          links: m.links.map((l) => (l.id === id ? { ...l, label } : l)),
        }),
        true, `link-label:${id}`
      );
    },
    [updateActiveMap]
  );

  // Switch layout (balanced vs right horizontal tree)
  // 8.2.7 п.1: сторона ветви (`side`) хранится в узле. Дерево вправо пишет в неё 'right' при перетаскивании,
  // и без сброса «В обе стороны» все ветви оставались справа. Возврат сбрасывает сторону: ветви снова чередуются.
  const toggleLayout = useCallback(() => {
    logEvent('info', 'app', 'layout-change');
    pendingFitRef.current = true;
    playSound('toggle');
    updateActiveMap((m) => layoutWith(m, getLayoutMode(m) === 'balanced' ? 'right' : 'balanced'));
  }, [updateActiveMap]);
  const setLayout = useCallback((mode: LayoutMode) => {
    logEvent('info', 'app', 'layout-change', mode);
    pendingFitRef.current = true;
    playSound('toggle');
    updateActiveMap((m) => layoutWith(m, mode), true);
  }, [updateActiveMap]);

  // Switch map inside workspace
  const switchMap = useCallback(
    (mapId: string) => {
      setWorkspace((ws) => ({ ...ws, activeMapId: mapId }), true);
      setSelectedId(null);
      setEditingId(null);
      setNoteOpenId(null);
      setLinkFromId(null);
      setQuickFilter('all');
      setSearchQuery('');
      setSearchOpen(false);
      setTopMenu('none');
      pendingFitRef.current = true;
    },
    [setWorkspace]
  );

  const handleCreateMap = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const title = newMapTitle.trim() || 'Новая карта';
      const created = createBlankMap(title);
      setWorkspace(
        (ws) => ({
          ...ws,
          activeMapId: created.id,
          maps: [...ws.maps, created],
          updatedAt: new Date().toISOString(),
        }),
        true
      );
      setNewMapTitle('');
      setAddingMap(false);
      setTopMenu('none');
      setSelectedId(created.rootId);
      pendingFitRef.current = true;
    },
    [newMapTitle, setWorkspace]
  );

  const handleDeleteMap = useCallback(
    (mapId: string) => {
      playSound('delete');
      const remaining = workspace.maps.filter((m) => m.id !== mapId);
      if (remaining.length === 0) {
        try { deviceStore.removeItem(WORKSPACE_STORAGE_KEY); } catch { /* ignore */ }
        setWorkspace({ ...workspace, maps: [], activeMapId: '', updatedAt: new Date().toISOString() }, true);
        setStartScreenOpen(true);
        showToast('Карта удалена', 'info');
        return;
      }
      const next: MindWorkspace = {
        ...workspace,
        activeMapId: workspace.activeMapId === mapId ? remaining[0].id : workspace.activeMapId,
        maps: remaining,
        updatedAt: new Date().toISOString(),
      };
      setWorkspace(next, true);
      saveWorkspace(next);
      pendingFitRef.current = true;
      showToast('Карта удалена', 'info');
    },
    [setWorkspace, showToast, workspace]
  );

  /** Показать карту в редакторе. Остальные карты не меняются. */
  const showMap = useCallback((map: MindMapDoc, replace = true) => {
    setStore((s) => {
      const exists = s.workspace.maps.some((m) => m.id === map.id);
      const maps = exists ? (replace ? s.workspace.maps.map((m) => (m.id === map.id ? map : m)) : s.workspace.maps) : [...s.workspace.maps, map];
      const workspaceNext = { ...s.workspace, maps, activeMapId: map.id, updatedAt: new Date().toISOString() };
      saveWorkspace(workspaceNext);
      return { workspace: workspaceNext, past: [], future: [] };
    });
    pendingFitRef.current = true;
    setSelectedId(null); setEditingId(null); setNoteOpenId(null); setLinkFromId(null);
    setQuickFilter('all'); setSearchQuery(''); setSearchOpen(false); setTopMenu('none');
    setStartScreenOpen(false);
  }, []);

  const handleOpenSharedProject = useCallback(
    async (projectId: string) => {
      const local = workspaceRef.current.maps.find((m) => m.id === projectId);
      try {
        const project = await api<Project>(`projects/${projectId}`);
        playSound('open');
        // Неотправленные правки остаются: живая синхронизация сольёт их с версией сервера.
        const dirty = local && hasUnsentEdits(local);
        if (!dirty) rememberBase(project.document);
        showMap(dirty ? local : project.document);
        window.dispatchEvent(new CustomEvent('tentacles:shared-selected', { detail: { projectId } }));
      } catch (err) {
        if (local && err instanceof RequestFailure && (err.status === 0 || err.status >= 500)) {
          showMap(local);
          showToast('Нет связи с сервером. Открыта копия с этого устройства, правки отправятся позже.', 'info');
          return;
        }
        showToast(err instanceof Error ? err.message : 'Не удалось открыть карту', 'error');
      }
    },
    [showMap, showToast]
  );

  /**
   * Единый путь удаления карты (стартовый экран, список карт в редакторе):
   *  • общую карту может удалить только владелец — она уходит в корзину, и у всех участников пропадает;
   *  • свою карту — тоже в корзину на 30 дней (восстановить можно в кабинете → «Корзина»);
   *  • затем карта убирается из этого браузера и не возвращается синхронизацией.
   */
  const deleteMapEverywhere = useCallback(async (mapId: string) => {
    const shared = sharedProjects.find((p) => p.id === mapId);
    const local = workspace.maps.find((m) => m.id === mapId);
    const title = shared?.title ?? local?.title ?? 'карта';
    if (shared && shared.role !== 'owner') {
      showToast('Удалить общую карту может только её владелец. Попросите его удалить карту.', 'info');
      return;
    }
    const isShared = mapBadge(shared) === 'ОБЩАЯ';
    if (!(await confirmAction({
      title: 'Удалить карту?',
      text: !shared
        ? `Карта «${title}» есть только на этом устройстве. Удалить её без возможности вернуть?`
        : isShared
        ? `Переместить карту «${title}» в корзину? Она пропадёт у всех участников. Вернуть можно в течение 30 дней.`
        : `Переместить карту «${title}» в корзину? Вернуть её можно в течение 30 дней.`,
      confirmText: shared ? 'В корзину' : 'Удалить',
      danger: true,
    }))) return;

    if (shared) {
      try {
        await api(`projects/${mapId}`, { method: 'DELETE' });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Не удалось удалить карту', 'error');
        return;
      }
    }
    markDeletedForSync(mapId);
    try { if (deviceStore.getItem('tentacles_active_project') === mapId) deviceStore.removeItem('tentacles_active_project'); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('tentacles:project-deleted', { detail: { projectId: mapId } }));
    if (local) handleDeleteMap(mapId);
    await refreshDirectory();
    showToast(shared ? 'Карта перемещена в корзину. Вернуть её можно в меню «Друзья» → «Корзина».' : 'Карта удалена', 'info');
  }, [handleDeleteMap, refreshDirectory, showToast, sharedProjects, workspace.maps]);

  // File operations
  const handleSaveAs = useCallback(async () => {
    const res = await saveJsonAs(workspace);
    if (res.cancelled) return;
    if (res.handle) {
      savedFileRef.current = JSON.stringify(workspace);
      setFileHandle(res.handle);
      setLinkedFileName(res.filename);
      setHasUnsavedFile(false);
      showToast(`Сохранено в «${res.filename}»`, 'success');
    } else {
      showToast(`Файл «${res.filename}» скачан`, 'success');
    }
  }, [workspace, showToast]);

  const handleSave = useCallback(async () => {
    if (fileHandle) {
      try {
        await saveJsonToHandle(fileHandle, workspace);
        savedFileRef.current = JSON.stringify(workspace);
        setHasUnsavedFile(false);
        showToast(`Записано в «${fileHandle.name}»`, 'success');
        return;
      } catch {
        showToast('Выберите путь для сохранения JSON', 'error');
      }
    }
    await handleSaveAs();
  }, [fileHandle, workspace, handleSaveAs, showToast]);

  const handleOpen = useCallback(async () => {
    const res = await openJsonWithPicker();
    if (res.cancelled) return;
    if (res.error || !res.workspace) {
      showToast(res.error || 'Не удалось открыть файл', 'error');
      return;
    }
    // Карты из файла добавляются к имеющимся. Файл никогда не заменяет карты на устройстве и на сервере.
    const have = new Map(workspaceRef.current.maps.map((m) => [m.id, m]));
    const taken = new Set([...have.keys(), ...sharedProjects.map((p) => p.id)]);
    const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const added: MindMapDoc[] = [];
    let activeId = '';
    for (const map of res.workspace.maps) {
      const mine = have.get(map.id);
      let id = map.id;
      if (!mine || !equal({ ...mine, updatedAt: '' }, { ...map, updatedAt: '' })) {
        id = taken.has(map.id) || !uuidLike.test(map.id) || wasOnServer(map.id) ? newId() : map.id;
        const copy = { ...map, id };
        added.push(mine ? renameMap(copy, `${map.title.slice(0, 107)} (из файла)`) : copy);
      }
      if (map.id === res.workspace.activeMapId) activeId = id;
    }
    const next: MindWorkspace = { ...workspaceRef.current, theme: res.workspace.theme, maps: [...workspaceRef.current.maps, ...added], activeMapId: activeId || added[0]?.id || workspaceRef.current.activeMapId, updatedAt: new Date().toISOString() };
    setWorkspace(next, true);
    savedFileRef.current = JSON.stringify(next);
    saveWorkspace(next);
    setStartScreenOpen(false);
    setFileHandle(res.handle);
    setLinkedFileName(res.handle ? res.filename : null);
    setHasUnsavedFile(false);
    setSelectedId(null);
    setEditingId(null);
    setNoteOpenId(null);
    pendingFitRef.current = true;
    showToast(
      res.converted
        ? `Старая дорожная карта из «${res.filename}» переведена в формат веток`
        : `Открыт файл «${res.filename}»`,
      'success'
    );
  }, [setWorkspace, sharedProjects, showToast]);

  const handleExport = async (format: ExportFormat) => {
    try {
      const wanted = format === 'md' && liveProjectId;
      const comments = wanted ? await readAllComments(liveProjectId).catch(() => undefined) : undefined;
      await exportDocument(activeMap, format, workspace.theme, comments);
      if (wanted && !comments) showToast('Markdown сохранён без комментариев: их не удалось загрузить', 'error');
      else showToast(`Карта сохранена: ${format === 'md' ? 'Markdown' : format.toUpperCase()}`, 'success');
    } catch (e) { showToast(e instanceof Error ? e.message : 'Не удалось сохранить файл', 'error'); }
  };

  const openMapFromStart = useCallback(
    (map: MindMapDoc) => { playSound('preset'); showMap(map); },
    [showMap]
  );

  const handleSelectPreset = useCallback(
    (presetId: PresetId, dates = false) => {
      openMapFromStart(buildPresetMap(presetId, undefined, dates));
    },
    [openMapFromStart]
  );

  const handleCreateFromStart = useCallback(
    (title: string) => {
      openMapFromStart(createBlankMap(title));
    },
    [openMapFromStart]
  );

  /** Убирает с устройства только копии, которые точно есть на сервере. Карты без серверной копии остаются. */
  const handleReset = useCallback(() => {
    playSound('delete');
    const online = new Set(sharedProjects.map((p) => p.id));
    const keep = workspaceRef.current.maps.filter((m) => !online.has(m.id) || hasUnsentEdits(m));
    const next: MindWorkspace = { ...workspaceRef.current, maps: keep, activeMapId: keep[0]?.id ?? '', updatedAt: new Date().toISOString() };
    setWorkspace(next, true);
    saveWorkspace(next);
    setStartScreenOpen(true);
    setSelectedId(null);
    setEditingId(null);
    setNoteOpenId(null);
    setResetConfirmOpen(false);
    showToast(keep.length ? `Кэш очищен. Карт без копии на сервере оставлено: ${keep.length}` : 'Кэш очищен. Карты загрузятся с сервера.', 'info');
  }, [setWorkspace, sharedProjects, showToast]);

  // Arrow-key navigation between visible nodes
  const navigateByArrow = useCallback(
    (key: string) => {
      if (!selectedId) {
        setSelectedId(activeMap.rootId);
        return;
      }
      const ln = layout.nodes[selectedId];
      if (!ln) return;
      const node = ln.node;

      if (layoutMode !== 'balanced' && layoutMode !== 'right') {
        const xAxis = key === 'ArrowLeft' || key === 'ArrowRight';
        const sign = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
        const neighbors = layout.list.map((candidate) => {
          const dx = candidate.x + candidate.width / 2 - ln.x - ln.width / 2;
          const dy = candidate.y + candidate.height / 2 - ln.y - ln.height / 2;
          return { id: candidate.id, along: sign * (xAxis ? dx : dy), across: Math.abs(xAxis ? dy : dx) };
        }).filter((candidate) => candidate.along > 10 && candidate.across < candidate.along * 2.6)
          .sort((a, b) => a.along + a.across * 2.2 - b.along - b.across * 2.2);
        if (neighbors[0]) {
          setSelectedId(neighbors[0].id);
          pendingRevealIdRef.current = neighbors[0].id;
        }
        return;
      }

      const pickMiddle = (ids: string[]) =>
        ids.length > 0 ? ids[Math.floor(ids.length / 2)] : null;

      if (key === 'ArrowRight' || key === 'ArrowLeft') {
        const dir: NodeSide = key === 'ArrowRight' ? 'right' : 'left';
        if (ln.depth === 0) {
          const sideKids = node.children.filter((cid) => layout.nodes[cid]?.side === dir);
          const next = pickMiddle(sideKids);
          if (next) {
            setSelectedId(next);
            pendingRevealIdRef.current = next;
          }
          return;
        }
        if (ln.side === dir) {
          // Go outward to child
          const visibleKids = node.children.filter((cid) => Boolean(layout.nodes[cid]));
          const next = pickMiddle(visibleKids);
          if (next) {
            setSelectedId(next);
            pendingRevealIdRef.current = next;
          } else if (node.children.length > 0 && node.collapsed) {
            handleToggleCollapse(node.id);
          }
        } else if (node.parentId) {
          // Go inward to parent
          setSelectedId(node.parentId);
          pendingRevealIdRef.current = node.parentId;
        }
        return;
      }

      if ((key === 'ArrowUp' || key === 'ArrowDown') && node.parentId) {
        const parent = activeMap.nodes[node.parentId];
        if (!parent) return;
        const siblings = parent.children.filter((cid) => {
          const cln = layout.nodes[cid];
          if (!cln) return false;
          if (ln.depth === 1 && activeMap.layout === 'balanced') {
            return cln.side === ln.side;
          }
          return true;
        });
        const idx = siblings.indexOf(selectedId);
        const nextIdx = key === 'ArrowUp' ? idx - 1 : idx + 1;
        if (nextIdx >= 0 && nextIdx < siblings.length) {
          setSelectedId(siblings[nextIdx]);
          pendingRevealIdRef.current = siblings[nextIdx];
        }
      }
    },
    [selectedId, activeMap, layout, layoutMode, handleToggleCollapse]
  );

  // Global IOctopus keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (startScreenOpen || customIconNodeId) return;
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        ((target instanceof HTMLInputElement && ['text', 'search', 'number', 'url', 'password'].includes(target.type)) ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;
      // Клавиша определяется по месту, поэтому сочетания работают и в русской раскладке.
      const pressed = (letter: string) => e.code === `Key${letter}` || (!e.code && e.key.toLowerCase() === letter.toLowerCase());
      const undoKey = pressed('Z'), redoKey = pressed('Y');
      const dialogOpen = Boolean(document.querySelector('[aria-modal="true"]'));

      if (mod && pressed('S')) {
        e.preventDefault();
        handleSave();
        return;
      }
      if (mod && pressed('F') && !dialogOpen) {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if (e.key === 'Escape') {
        if (topMenu !== 'none') {
          setTopMenu('none');
          return;
        }
        if (linkFromId) {
          setLinkFromId(null);
          return;
        }
        if (helpOpen) {
          setHelpOpen(false);
          return;
        }
        if (resetConfirmOpen) {
          setResetConfirmOpen(false);
          return;
        }
        if (searchOpen && !editingId) {
          setSearchOpen(false);
          setSearchQuery('');
          return;
        }
        if (noteOpenId && !inInput) {
          setNoteOpenId(null);
          return;
        }
        if (!inInput) {
          setSelectedId(null);
        }
        return;
      }

      // Undo/Redo work everywhere except inside text fields, where the browser
      // keeps its own native text history.
      if (!inInput && !dragging && !dialogOpen && mod && undoKey && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (!inInput && !dragging && !dialogOpen && mod && (redoKey || (e.shiftKey && undoKey))) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (inInput || target instanceof HTMLInputElement || target instanceof HTMLSelectElement || editingId || dragging || dialogOpen) return;
      if (mod && pressed('D') && selectedId && selectedId !== activeMap.rootId) {
        e.preventDefault();
        handleDuplicateNode(selectedId);
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        fitToScreen();
        return;
      }

      if (e.key === '?') { setHelpOpen(true); return; }
      if (!mod && !e.altKey && !e.shiftKey && !e.repeat) {
        if (pressed('N')) { e.preventDefault(); handleAddChild(selectedId ?? activeMap.rootId); return; }
        if (pressed('F')) { e.preventDefault(); fitToScreen(); return; }
      }

      if (!selectedId) {
        if (e.key === 'Tab') {
          e.preventDefault();
          handleAddChild(activeMap.rootId, e.shiftKey ? 'left' : 'right');
        }
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        if (selectedId === activeMap.rootId && activeMap.layout === 'balanced') {
          handleAddChild(selectedId, e.shiftKey ? 'left' : 'right');
        } else {
          handleAddChild(selectedId);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleAddSibling(selectedId, e.shiftKey ? 'before' : 'after');
      } else if (e.key === ' ' || e.key === 'F2') {
        e.preventDefault();
        startLockedEdit(selectedId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && multiIds.length > 1) {
        // 8.10: удаление всего Ctrl-набора одним действием (отмена — Ctrl+Z).
        e.preventDefault();
        let m = activeMap;
        let removed = 0;
        for (const id of multiIds) {
          if (id === activeMap.rootId || !m.nodes[id] || getForeignLockInSubtree(m, id)) continue;
          const res = deleteNodeSubtree(m, id);
          if (res.removedCount) { m = res.map; removed += res.removedCount; }
        }
        if (removed) {
          playSound('delete');
          updateActiveMap(() => m, true);
          setSelectedId(activeMap.rootId);
          setEditingId(null);
          showToast(`Удалено узлов: ${multiIds.length}. Ctrl+Z отменяет.`, 'info');
        }
        setMultiIds([]);
      } else if (e.key === 'Escape' && multiIds.length) {
        setMultiIds([]);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedId !== activeMap.rootId) {
          e.preventDefault();
          handleDeleteNode(selectedId);
        }
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        updateActiveMap(
          (m) => reorderSibling(m, selectedId, e.key === 'ArrowUp' ? -1 : 1),
          true
        );
      } else if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        e.preventDefault();
        navigateByArrow(e.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeMap.rootId,
    activeMap.layout,
    editingId,
    multiIds,
    fitToScreen,
    handleAddChild,
    handleAddSibling,
    handleDeleteNode,
    handleDuplicateNode,
    handleRedo,
    handleSave,
    handleUndo,
    helpOpen,
    linkFromId,
    navigateByArrow,
    noteOpenId,
    resetConfirmOpen,
    searchOpen,
    selectedId,
    updateActiveMap,
    dragging,
    topMenu,
    customIconNodeId,
    startScreenOpen,
    startLockedEdit,
  ]);

  // Zoom helpers
  const zoomBy = (factor: number) => {
    const { x: cx, y: cy } = canvasCenter();
    setCamera((prev) => {
      const next = Math.min(4, Math.max(Math.min(.05, prev.zoom), prev.zoom * factor));
      const ratio = next / prev.zoom;
      return { zoom: next, x: cx - (cx - prev.x) * ratio, y: cy - (cy - prev.y) * ratio };
    });
  };

  const rootCollapsed = Boolean(activeMap.nodes[activeMap.rootId].collapsed);

  // Ctrl+K работает на стартовом экране и в карте. Поверх другого окна палитра не открывается.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || !(e.code === 'KeyK' || (!e.code && e.key.toLowerCase() === 'k'))) return;
      e.preventDefault();
      if (!document.querySelector('[aria-modal="true"], [role="alertdialog"]')) setPaletteOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const openAnyMap = useCallback((mapId: string) => {
    if (sharedProjects.some((p) => p.id === mapId)) void handleOpenSharedProject(mapId);
    else { switchMap(mapId); setStartScreenOpen(false); }
  }, [sharedProjects, handleOpenSharedProject, switchMap]);
  useEffect(() => { const open = (e: Event) => { void handleOpenSharedProject((e as CustomEvent<{ id: string }>).detail.id); }; window.addEventListener('tentacles:open-map', open); return () => window.removeEventListener('tentacles:open-map', open); }, [handleOpenSharedProject]);

  useEffect(() => { const open = () => setHistoryOpen(true); window.addEventListener('tentacles:open-history', open); return () => window.removeEventListener('tentacles:open-history', open); }, []);

  // Переход из календаря или диаграммы: показать узел, когда его карта открыта.
  useEffect(() => {
    if (!goTo || startScreenOpen || activeMap.id !== goTo.mapId || !activeMap.nodes[goTo.nodeId]) return;
    const at = layout.nodes[goTo.nodeId];
    if (at) { pendingFitRef.current = false; setCamera((c) => ({ ...c, x: window.innerWidth / 2 - (at.x + at.width / 2) * c.zoom, y: window.innerHeight / 2 - (at.y + at.height / 2) * c.zoom })); }
    setGoTo(null);
    if (noteOpenId !== goTo.nodeId) toggleNoteForNode(goTo.nodeId);
  }, [goTo, startScreenOpen, activeMap, layout, noteOpenId, toggleNoteForNode]);

  const selectedLayout = selectedId ? layout.nodes[selectedId] : null;
  const customIconNode = customIconNodeId ? activeMap.nodes[customIconNodeId] : null;
  const overdueCount = dueItems(activeMap).filter((i) => i.state === 'overdue').length;
  const noteNode = noteOpenId ? activeMap.nodes[noteOpenId] : null;
  const ctxNode = contextMenu ? activeMap.nodes[contextMenu.id] : null;
  const centers = [activeMap.rootId, ...(activeMap.centers ?? [])];
  const projectStats = readiness(centers.map((id) => stats[id]).filter(Boolean));
  const percent = percentOf(projectStats), party = useProjectParty(activeMap.id, percent, !startScreenOpen);

  const pillStyle: React.CSSProperties = {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    boxShadow: theme.shadow,
    color: theme.text,
  };

  const dropdownStyle: React.CSSProperties = {
    backgroundColor: theme.surface,
    borderColor: theme.borderStrong,
    boxShadow: theme.shadow,
    color: theme.text,
  };

  const hoursTotal = Object.values(activeMap.nodes).reduce((sum, n) => sum + (n.hours ?? 0), 0);

  /** Перевод ложится одной правкой: Ctrl+Z возвращает всё сразу. Узлы, которые изменились за время перевода, не трогаем. */
  const applyTranslation = (result: MapTranslation) => {
    const words = (n: MindNode) => JSON.stringify([n.text, n.note ?? '', (n.tasks ?? []).map((t) => [t.id, t.text])]);
    const good = result.nodes.filter(({ id, before }) => activeMap.nodes[id] && words(activeMap.nodes[id]) === words(before) && !getForeignLock(id));
    if (good.length) updateActiveMap((m) => ({ ...m, updatedAt: new Date().toISOString(), nodes: { ...m.nodes, ...Object.fromEntries(good.filter(({ id }) => m.nodes[id]).map(({ id, patch }) => {
      const now = m.nodes[id], texts = new Map(patch.tasks?.map((t) => [t.id, t.text]));
      return [id, { ...now, ...patch, ...(patch.tasks ? { tasks: now.tasks?.map((t) => ({ ...t, text: texts.get(t.id) ?? t.text })) } : {}) }];
    })) } }), true);
    return { applied: good.length, skipped: result.nodes.length - good.length };
  };
  const aiTarget = selectedId && activeMap.nodes[selectedId] ? selectedId : activeMap.rootId;

  // 8.08: «Заменить» на плашке выделения — узел, задача, комментарий (у себя), поле.
  const activeMapRef = useRef(activeMap);
  activeMapRef.current = activeMap;
  useEffect(() => {
    const put = (text: string, part: string, next: string) => (text.includes(part) ? text.replace(part, () => next) : null);
    setSelectionHandlers({
      notice: (text) => showToast(text, 'info'),
      replace: (t: Exclude<SelectionTarget, { kind: 'shown' }>, next: string) => {
        if (t.kind === 'field') return false;
        const nodes = activeMapRef.current.nodes;
        if (t.kind === 'node') {
          const n = nodes[t.nodeId];
          const text = n ? put(n.text, t.text, next) : null;
          if (text === null || !text.trim()) return false;
          patchNode(t.nodeId, { text: text.slice(0, 400) }, true);
          return true;
        }
        if (t.kind === 'task') {
          const n = Object.values(nodes).find((x) => x.tasks?.some((k) => k.id === t.taskId));
          const k = n?.tasks?.find((x) => x.id === t.taskId);
          const text = k ? put(k.text, t.text, next) : null;
          if (!n || text === null || !text.trim()) return false;
          patchNode(n.id, { tasks: n.tasks!.map((x) => (x.id === t.taskId ? { ...x, text: text.slice(0, 500) } : x)) }, true);
          return true;
        }
        const key = `comment:${t.commentId}`;
        const now = shownText(key, t.original) ?? t.original;
        const text = put(now, t.text, next);
        if (text === null) return false;
        showTranslation(key, t.original, text);
        showToast('Комментарий изменён только на этом устройстве: правка чужих сообщений на сервере не предусмотрена.', 'info');
        return true;
      },
    });
    return () => setSelectionHandlers(null);
  }, [patchNode, showToast]);
  const insertAiNode = (answer: string, placement: 'inside' | 'beside' = 'inside') => {
    // Заголовок — из кавычек или первого предложения (aiNodeTitle); прозаическое вступление целиком в заголовок не попадает.
    const { title, note } = aiNodeTitle(answer);
    // 8.08 (п.4): «Рядом с веткой» — узел становится соседом выбранной ветки под её родителем.
    const parentId = placement === 'beside' && activeMap.nodes[aiTarget]?.parentId ? activeMap.nodes[aiTarget].parentId! : aiTarget;
    const res = addChildNode(activeMap, parentId, { text: title });
    if (res.map === activeMap) {
      if (activeMap.nodes[parentId] && !canAddChild(activeMap.nodes, parentId)) showToast(`Достигнут предел глубины: ${MAX_DEPTH} уровней`, 'error');
      return;
    }
    playSound('add'); pinNode(aiTarget);
    updateActiveMap(() => (note ? { ...res.map, nodes: { ...res.map.nodes, [res.newId]: { ...res.map.nodes[res.newId], note } } } : res.map), true);
    showToast(note ? 'Узел добавлен, полный ответ лежит в его описании' : 'Узел добавлен', 'success');
  };
  /** 8.2.4: всё, что создаёт ИИ, — дочерние узлы выбранной ветки (не пункты чеклиста). */
  const addAiNodes = (parentId: string, items: TaskTreeItem[]): boolean => {
    if (!activeMap.nodes[parentId] || !ensureUnlocked(parentId)) return false;
    const r = addTreeNodes(activeMap, parentId, items);
    if (!r.added) { showToast(`Достигнут предел глубины: ${MAX_DEPTH} уровней`, 'error'); return false; }
    playSound('add'); pinNode(parentId);
    updateActiveMap(() => r.map, true);
    showToast(`Добавлено узлов: ${r.added}${r.cut ? ` · пропущено по глубине: ${r.cut}` : ''}, в «${activeMap.nodes[parentId].text.replace(/\s+/g, ' ').slice(0, 40)}»`, 'success');
    return true;
  };
  const insertAiTasks = (tasks: string[]) => {
    const list = tasks.map((t) => t.trim().slice(0, TASK_TEXT_MAX)).filter(Boolean).slice(0, AI_TEXTS_LIMIT).map((text) => ({ text, children: [] }));
    if (list.length) addAiNodes(aiTarget, list);
  };
  /** 8.2.4: действия из ответа ИИ в чате. Возвращает строки отчёта для ленты. */
  const runAiActions = (actions: AiAction[], ctx: { allowDelete: boolean }): string[] => {
    // 8.2.6 §2: все действия ответа — одна правка карты (один Ctrl+Z); выделение и разрешение на удаление передаются явно.
    const r = applyAiActions(activeMap, actions, selectedId ?? null, (id) => ensureUnlocked(id), { selectedIds: multiIds, allowDelete: ctx.allowDelete });
    if (r.map !== activeMap) updateActiveMap(() => r.map, true);
    if (r.calendar) setCalendarOpen(true);
    for (const view of r.views) {
      if (view === 'gantt') setGanttOpen(true);
      else if (view === 'deadlines') setDeadlinesOpen(true);
      else setStartScreenOpen(true);
    }
    return r.log;
  };
  /** 8.2.4: проект «с нуля», созданный ИИ по запросу в чате. */
  const createAiProject = (name: string, graph: Graph) => {
    const made = mapFromGraphReport(name, graph, true);
    showMap(made.map); playSound('preset');
    showToast(`Проект создан: ${made.map.title}${made.cut ? ` · обрезано по глубине ${MAX_DEPTH}: ${made.cut} узл.` : ''}`, 'success');
  };

  const applyBuild = (result: BuildResult) => {
    if (result.kind === 'names') {
      const id = buildAi?.nodeId;
      if (result.picked && id) {
        if (ensureUnlocked(id) && activeMap.nodes[id]) { patchNode(id, { text: result.picked }); showToast('Название узла применено', 'success'); }
      } else if (result.picked) { updateActiveMap((m) => renameMap(m, result.picked!)); showToast('Название карты применено', 'success'); }
      setBuildAi(null); return;
    }
    const target = buildAi?.nodeId;
    if (result.graph && !target) {
      const made = mapFromGraphReport(result.name ?? 'Проект с ИИ', result.graph, result.center);
      showMap(made.map); playSound('preset'); setBuildAi(null);
      showToast(`Карта создана: ${made.map.title}${made.cut ? ` · обрезано по глубине ${MAX_DEPTH}: ${made.cut} узл.` : ''}`, 'success'); return;
    }
    if (!target || !activeMap.nodes[target] || !ensureUnlocked(target)) { setBuildAi(null); return; }
    // 8.2.6 §8: к стикеру ИИ-результат не прикрепляется (стикер — лист).
    if (isStickerNode(activeMap.nodes[target]) && !result.placement) { showToast('К стикеру ветки не прикрепляются', 'error'); setBuildAi(null); return; }
    // 8.08 (п.4): «От ветки» — корни графа становятся соседями узла под его родителем; у центра родителя нет — ветви центра.
    const parentOfTarget = activeMap.nodes[target].parentId;
    const attachTo = result.placement === 'beside' && parentOfTarget ? parentOfTarget : target;
    // Отчёт применения: сколько узлов не создано из-за предела глубины (считаем по текущей карте, как и применяем).
    // 8.2.5: корень, повторяющий название узла, не создаётся: его ветки становятся ветками узла.
    const graph = result.graph && result.kind === 'develop' ? dropEcho(result.graph, activeMap.nodes[target].text) : result.graph;
    const cutDepth = graph ? attachGraphReport(activeMap, attachTo, graph).cut : 0;
    if (graph) updateActiveMap((m) => attachGraph(m, attachTo, graph));
    // 8.2.4: идеи штурма — дочерние узлы (не пункты чеклиста). Стикер штурма — отдельный шаг.
    if (result.texts && result.asSticker) updateActiveMap((m) => attachSticker(m, target, result.texts!));
    else if (result.texts) updateActiveMap((m) => attachList(m, target, result.texts!));
    playSound(result.asSticker ? 'sticker' : 'add'); pinNode(target); setBuildAi(null);
    // 8.10: после ИИ-развития — тост с «Отменить» (Ctrl+Z работает так же).
    // 8.2.6 §8: стикер — отдельный тост, отмена (Ctrl+Z) доступна.
    if (result.asSticker) showToast(`Стикер создан: ${stickerItemsFrom(result.texts ?? []).length} предложений`, 'info', true);
    else showToast(`${result.kind === 'develop' ? 'ИИ добавил ветки и задачи' : 'Добавлено из ИИ'}${cutDepth ? ` · обрезано по глубине ${MAX_DEPTH}: ${cutDepth} узл.` : ''}`, 'success', result.kind === 'develop');
  };
  const paletteItems = (): PaletteItem[] => {
    const icon = (I: typeof Search) => <I className="h-4 w-4" />, out: PaletteItem[] = [];
    const command = (id: string, title: string, I: typeof Search, run: () => void, keys?: string, words?: string) => out.push({ id, group: 'Команды', title, icon: icon(I), run, keys, words });
    if (startScreenOpen) {
      command('new-map', 'Новая карта', Plus, () => window.dispatchEvent(new CustomEvent('tentacles:new-map', { detail: 'blank' })), undefined, 'создать');
      command('template', 'Шаблоны карт', Plus, () => window.dispatchEvent(new CustomEvent('tentacles:new-map', { detail: 'template' })), undefined, 'создать');
    } else {
      command('node', 'Новый узел', Plus, () => handleAddChild(selectedId ?? activeMap.rootId), 'N', 'добавить ветку');
      command('fit', 'Вписать карту в экран', Maximize2, () => fitToScreen(), 'F', 'масштаб');
      if (historyPast.length) command('undo', 'Отменить', Undo2, handleUndo, 'Ctrl+Z');
      if (historyFuture.length) command('redo', 'Вернуть', Redo2, handleRedo, 'Ctrl+Y', 'повторить');
      command('find', 'Найти и подсветить на карте', Search, () => { setSearchOpen(true); setTimeout(() => searchInputRef.current?.focus(), 60); }, 'Ctrl+F', 'поиск');
      command('calendar', 'Календарь', CalendarDays, () => { playSound('open'); setCalendarOpen(true); });
      command('deadlines', 'Сроки', CalendarClock, () => { playSound('open'); setDeadlinesOpen(true); }, undefined, 'дедлайны');
      command('gantt', 'Диаграмма', ChartGantt, () => { playSound('open'); setGanttOpen(true); }, undefined, 'gantt сроки');
      command('ai-chat', 'ИИ-ассистент', Brain, () => setAiChatOpen(true), undefined, 'спросить чат нейросеть');
      command('ai-map', 'Перевести всю карту', Globe, () => setTranslating({ kind: 'map', nodeId: activeMap.rootId }), undefined, 'ии язык перевод');
      if (selectedId && activeMap.nodes[selectedId]) command('ai-node', 'Развить с ИИ', Brain, () => setBuildAi({ kind: 'develop', nodeId: selectedId, auto: true }), undefined, 'дерево подзадачи декомпозиция задачи риски');
      if (selectedId && activeMap.nodes[selectedId]) command('ai-describe', 'Описание и задачи с ИИ', Brain, () => setAiNodeId(selectedId), undefined, 'описание узла задачи из текста');
      command('ai-project', 'Проект с ИИ (новая карта)', Brain, () => setBuildAi({ kind: 'project' }), undefined, 'структура проект план ветки');
      command('ai-gdd', 'GDD с ИИ (новая карта)', Brain, () => setBuildAi({ kind: 'gdd' }), undefined, 'геймдизайн игра механики');
      command('ai-protocol', 'Протокол встречи с ИИ', Brain, () => setBuildAi({ kind: 'protocol' }), undefined, 'встреча решения задачи');
      command('ai-names', 'Подобрать название карты с ИИ', Brain, () => setBuildAi({ kind: 'names' }), undefined, 'имя заголовок');
      if (selectedId && activeMap.nodes[selectedId]) command('ai-names-node', 'Подобрать название узла с ИИ', Brain, () => setBuildAi({ kind: 'names', nodeId: selectedId }), undefined, 'имя узел текст');
      if (selectedId && activeMap.nodes[selectedId]) {
        command('ai-brainstorm', 'Мозговой штурм с ИИ', Brain, () => setBuildAi({ kind: 'brainstorm', nodeId: selectedId }), undefined, 'идеи');
      }
      if (liveProjectId) command('history', 'История версий', History, () => setHistoryOpen(true));
      for (const [id, label] of [['png', 'PNG'], ['svg', 'SVG'], ['pdf', 'PDF'], ['md', 'Markdown'], ['json', 'JSON']] as Array<[ExportFormat, string]>) command(`export-${id}`, `Экспорт в ${label}`, FileDown, () => { void handleExport(id); }, undefined, 'скачать сохранить');
      command('home', 'Начальный экран', FolderOpen, () => setStartScreenOpen(true), undefined, 'все карты');
      command('help', 'Горячие клавиши и подсказки', HelpCircle, () => setHelpOpen(true), '?', 'помощь');
    }
    command('account', 'Личный кабинет', Settings2, () => window.dispatchEvent(new CustomEvent('tentacles:open-account', { detail: { tab: 'profile' } })), undefined, 'аккаунт вход');
    const titles = new Map([...sharedProjects.map((p): [string, string] => [p.id, p.title]), ...workspace.maps.map((m): [string, string] => [m.id, m.title])]);
    for (const [id, title] of titles) if (startScreenOpen || id !== activeMap.id) out.push({ id: `map-${id}`, group: 'Карты', title, icon: icon(FolderOpen), run: () => openAnyMap(id) });
    const maps = startScreenOpen ? workspace.maps : [activeMap, ...workspace.maps.filter((m) => m.id !== activeMap.id)];
    for (const m of maps) for (const n of Object.values(m.nodes)) if (n.id !== m.rootId) out.push({ id: `node-${m.id}-${n.id}`, group: 'Узлы', title: n.text.replace(/\s+/g, ' ') || 'Без названия', hint: m.title, words: [n.note, ...(n.tasks ?? []).map((t) => t.text)].filter(Boolean).join(' '), icon: icon(Crosshair), run: () => { setGoTo({ mapId: m.id, nodeId: n.id }); if (startScreenOpen || m.id !== activeMap.id) openAnyMap(m.id); } });
    return out;
  };
  const palette = paletteOpen && <CommandPalette items={paletteItems()} onClose={closePalette} />;

  if (startScreenOpen) {
    return (
      <>
      {palette}
      <StartScreen
        theme={theme}
        localMaps={workspace.maps}
        sharedProjects={sharedProjects}
        inviteToken={inviteToken}
        onSelectPreset={handleSelectPreset}
        onCreateBlank={handleCreateFromStart}
        onCreateTemplate={(id, title, dates) => openMapFromStart(buildTemplate(id, title, dates))}
        onOpenLocalMap={(mapId) => {
          playSound('open');
          switchMap(mapId);
          setStartScreenOpen(false);
        }}
        onDeleteLocalMap={(mapId) => { void deleteMapEverywhere(mapId); }}
        onOpenSharedProject={(projectId) => {
          void handleOpenSharedProject(projectId);
        }}
        onDeleteSharedProject={(project) => {
          void deleteMapEverywhere(project.id);
        }}
        onImportJson={() => {
          void handleOpen();
        }}
        onOpenNode={(mapId, nodeId) => { setGoTo({ mapId, nodeId }); openAnyMap(mapId); }}
        onRefreshDirectory={async () => { await refreshDirectory(); }}
        signedIn={signedIn || !directoryLoaded}
        onSaveFile={() => { void handleSaveAs(); }}
        onClearInviteHash={() => {
          setInviteToken(null);
          window.history.replaceState(null, '', window.location.pathname);
        }}
      />
      </>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden" style={{ ["--sheet-bg" as string]: theme.isDark ? "#0f1927" : "#ffffff" } as React.CSSProperties}>
      <ProjectSummary
        title={activeMap.title}
        stats={projectStats}
        projects={centers.length}
        hours={hoursTotal}
        theme={theme}
        onOpenHome={() => {
          playSound('open');
          setTopMenu('none');
          setStartScreenOpen(true);
        }}
      />
      {/* Full-screen infinite IOctopus-style canvas */}
      <MindCanvas
        map={activeMap}
        layout={layout}
        stats={stats}
        collaborators={collaborators}
        nodeLocks={nodeLocks}
        commentCounts={commentCounts}
        lockIdentity={lockIdentity}
        onStartDragLock={async (id) => {
          const res = await acquireNodeLock(id);
          if (!res.ok) showToast(res.message || 'Ветка занята другим участником', 'info');
          return res.ok;
        }}
        onEndDragLock={(id) => { releaseNodeIfIdle(id); }}
        onBlockedByLock={(lock) => { showToast(lockBlockedMessage(lock, lockIdentity?.profileId), 'info'); }}
        theme={theme}
        camera={camera}
        onCameraChange={setCamera}
        selectedId={selectedId}
        editingId={editingId}
        hoveredLinkId={hoveredLinkId}
        linkFromId={linkFromId}
        filterInfo={filterInfo}
        cursorScale={1 / camera.zoom}
        appearanceOverride={appearance}
        reduceMotion={lowPower}
        multiIds={multiIds}
        onSelect={(id, additive) => {
          window.dispatchEvent(new CustomEvent('tentacles:selection', { detail: { nodeId: id } }));
          if (additive && id) {
            setMultiIds((prev) => {
              const base = prev.length ? prev : (selectedId ? [selectedId] : []);
              return base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
            });
            return;
          }
          // Тот же пустой набор не пересоздаём: иначе каждое нажатие перерисовывало бы всё приложение (и тормозило перетаскивание).
          setMultiIds((p) => (p.length ? [] : p));
          setSelectedId(id);
          setContextMenu(null);
          setTopMenu('none');
          if (!id) {
            if (noteOpenId) {
              const prev = noteOpenId;
              setNoteOpenId(null);
              if (editingId !== prev && customIconNodeId !== prev) releaseNodeLock(prev);
            }
          } else if (noteOpenId && noteOpenId !== id) {
            toggleNoteForNode(id);
          }
        }}
        onStartEdit={startLockedEdit}
        onCommitEdit={handleCommitEdit}
        onCancelEdit={handleCancelEdit}
        onCycleStatus={handleCycleStatus}
        onToggleCollapse={handleToggleCollapse}
        onAddChild={handleAddChild}
        onPlaceNode={handlePlaceNode}
        onDraggingChange={setDragging}
        onOpenContextMenu={(id, x, y) => { setSelectedId(id); setContextMenu({ id, x, y }); }}
        onLongPress={(id, x, y) => { setSelectedId(id); setCanvasMenu(null); setContextMenu({ id, x, y, touch: true }); }}
        onOpenNote={toggleNoteForNode}
        onCompleteLink={handleCompleteLink}
        onHoverLink={setHoveredLinkId}
        onDeleteLink={handleDeleteLink}
        onUpdateLinkLabel={handleUpdateLinkLabel}
        onCanvasContextMenu={(x, y, world) => { setContextMenu(null); setCanvasMenu({ x, y, world }); }}
        onPointerWorld={(w) => {
          pointerWorldRef.current = w;
          window.dispatchEvent(new CustomEvent('tentacles:pointer-world', { detail: w }));
        }}
      />

      {canvasMenu && (
        <div
          data-testid="canvas-menu"
          className="animate-pop-in fixed z-50 w-[200px] rounded-xl border p-1.5 backdrop-blur-md select-none"
          style={{ left: Math.min(canvasMenu.x, window.innerWidth - 210), top: Math.min(canvasMenu.y, window.innerHeight - 110), ...dropdownStyle }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button type="button" onClick={() => { const w = canvasMenu.world; setCanvasMenu(null); void createCenterAtPoint(w); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-sky-500/15">
            <Plus className="h-3.5 w-3.5" style={{ color: theme.accent }} />
            <span>Добавить центр</span>
          </button>
          <button type="button" data-testid="canvas-menu-ai-project" onClick={() => { setCanvasMenu(null); setBuildAi({ kind: 'project' }); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-sky-500/15">
            <Brain className="h-3.5 w-3.5" style={{ color: theme.accent }} />
            <span>Создать проект с ИИ</span>
          </button>
          <button type="button" onClick={async () => {
            const w = canvasMenu.world; setCanvasMenu(null);
            try {
              const items = await navigator.clipboard.read();
              const files: File[] = [];
              for (const item of items) {
                const type = item.types.find((t) => t.startsWith('image/')) ?? item.types.find((t) => !t.startsWith('text/'));
                if (!type) continue;
                const blob = await item.getType(type);
                files.push(new File([blob], `clipboard.${type.split('/')[1] || 'bin'}`, { type }));
              }
              if (files.length) { void createCenterAtPoint(w, files); return; }
              const text = await navigator.clipboard.readText();
              void createCenterAtPoint(w, [], text.trim() ? text.trim().slice(0, 120) : 'Новый центр');
            } catch {
              showToast('Браузер не дал доступ к буферу — нажмите Ctrl+V на пустом месте', 'info');
            }
          }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-sky-500/15">
            <ClipboardPaste className="h-3.5 w-3.5" style={{ color: theme.textMuted }} />
            <span>Вставить</span>
            <span className="ml-auto font-mono text-[10px]" style={{ color: theme.textMuted }}>Ctrl+V</span>
          </button>
        </div>
      )}

      {/* ===== Floating toolbar above selected branch ===== */}
      {selectedLayout && !editingId && !linkFromId && !dragging && topMenu === 'none' && (
        <FloatingNodeBar
          node={selectedLayout.node}
          isRoot={selectedLayout.depth === 0}
          isLevel1={selectedLayout.depth === 1}
          isBalanced={layoutMode === 'balanced'}
          resolvedColor={selectedLayout.colorId}
          anchorX={(selectedLayout.x + selectedLayout.width / 2) * camera.zoom + camera.x}
          anchorY={selectedLayout.y * camera.zoom + camera.y}
          anchorBottomY={(selectedLayout.y + selectedLayout.height) * camera.zoom + camera.y}
          theme={theme}
          noteOpen={noteOpenId === selectedLayout.id}
          linkModeActive={linkFromId === selectedLayout.id}
          onAddChild={() => handleAddChild(selectedLayout.id)}
          onAddTask={() => startLockedEdit(selectedLayout.id)}
          onAddSibling={() => handleAddSibling(selectedLayout.id, 'after')}
          onAddSiblingBefore={() => handleAddSibling(selectedLayout.id, 'before')}
          onSetStatus={(st: NodeStatus) => patchNode(selectedLayout.id, { status: st })}
          onSetColor={(color: BranchColorId) => patchNode(selectedLayout.id, { color })}
          onSetIcon={(icon) => { playSound('icon'); patchNode(selectedLayout.id, { icon, customIcon: undefined, customSvg: undefined }); }}
          iconTargets={selectionTargets}
          onSetIconMany={patchIcons}
          onDrawIcon={() => openCustomIconForNode(selectedLayout.id)}
          onAttach={() => handlePickAttachments(selectedLayout.id)}
          onToggleNote={() => toggleNoteForNode(selectedLayout.id)}
          onStartLink={() => setLinkFromId(selectedLayout.id)}
          onFlipSide={() => handleFlipSide(selectedLayout.id)}
          onDelete={() => handleDeleteNode(selectedLayout.id)}
          onToggleCollapse={() => handleToggleCollapse(selectedLayout.id)}
        />
      )}

      <div className="top-header" data-testid="top-header" style={pillStyle}>
      {/* 8.2.0 · 4D: телефон — выход на стартовый экран одним нажатием; на десктопе скрыта (CSS). */}
      <button
        type="button"
        data-testid="phone-home"
        className="phone-home"
        aria-label="На стартовый экран"
        title="На стартовый экран"
        onClick={() => setStartScreenOpen(true)}
      >
        <House className="h-5 w-5" aria-hidden="true" />
      </button>
      {/* ===== Top-Left Floating Pill: Map switcher + File + Undo/Redo ===== */}
      <div
        className="top-pill fixed left-3 top-11 z-30 flex items-center gap-1 rounded-full border px-1.5 py-1 backdrop-blur-md select-none sm:left-4 sm:top-12"
        style={pillStyle}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Map switcher */}
        <div className="relative map-wrap">
          <button
            type="button"
            onClick={() => setTopMenu((m) => (m === 'maps' ? 'none' : 'maps'))}
            className="flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-semibold transition-colors hover:bg-sky-500/15"
            title="Переключить или создать карту"
          >
            <EuropaLogo className="h-5 w-5 shrink-0" />
            <span className="max-w-[130px] truncate sm:max-w-[170px]">{activeMap.title}</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </button>

          {topMenu === 'maps' && (
            <div
              className="animate-pop-in absolute left-0 mt-2 w-60 rounded-2xl border p-1.5 backdrop-blur-md phone-sheet"
              style={dropdownStyle}
            >
              <PhoneSheetHead title="Карты" onClose={() => setTopMenu('none')} />
              <div
                className="px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider"
                style={{ color: theme.textMuted }}
              >
                Карты проекта ({workspace.maps.length})
              </div>
              {workspace.maps.map((m) => {
                const isCur = m.id === activeMap.id;
                const count = Object.keys(m.nodes).length - 1;
                return (
                  <div
                    key={m.id}
                    className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition-colors hover:bg-sky-500/15 ${
                      isCur ? 'bg-sky-500/16 font-semibold' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => switchMap(m.id)}
                      className="flex flex-1 items-center gap-2 text-left min-w-0"
                    >
                      <Check
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ opacity: isCur ? 1 : 0, color: theme.accent }}
                      />
                      <span className="min-w-0 truncate">{m.title}</span>
                      <span className="shrink-0 rounded-full bg-indigo-400/20 px-1.5 py-px text-[9px] font-bold text-indigo-300">
                        {mapBadge(sharedProjects.find((p) => p.id === m.id))}
                      </span>
                      <span
                        className="ml-auto font-mono text-[10px] tabular-nums"
                        style={{ color: theme.textMuted }}
                      >
                        {count}
                      </span>
                    </button>
                    {sharedProjects.find((p) => p.id === m.id)?.role !== 'viewer' && (
                      <button type="button" onClick={() => { void askRename(m.id, m.title); }} title="Переименовать" aria-label={`Переименовать карту ${m.title}`} className="ml-1 rounded p-0.5 opacity-60 hover:bg-sky-500/15 hover:opacity-100"><PencilLine className="h-3 w-3" /></button>
                    )}
                    {workspace.maps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => { void deleteMapEverywhere(m.id); }}
                        title="Удалить карту"
                        className="ml-1 rounded p-0.5 text-rose-400 opacity-0 hover:bg-rose-500/15 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}

              <div className="my-1 border-t" style={{ borderColor: theme.border }} />

              {addingMap ? (
                <form onSubmit={handleCreateMap} className="flex items-center gap-1 p-1">
                  <input
                    autoFocus
                    type="text"
                    value={newMapTitle}
                    onChange={(e) => setNewMapTitle(e.target.value)}
                    placeholder="Название карты…"
                    className="flex-1 rounded-lg border bg-transparent px-2 py-1 text-xs focus:outline-none"
                    style={{ borderColor: theme.borderStrong, color: theme.text }}
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-sky-500 px-2 py-1 text-[11px] font-semibold text-slate-950"
                  >
                    OK
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingMap(true)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition-colors hover:bg-sky-500/15"
                  style={{ color: theme.accent }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Новая карта…</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  playSound('open');
                  setTopMenu('none');
                  setStartScreenOpen(true);
                }}
                className="mt-0.5 flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition-colors hover:bg-sky-500/15"
                style={{ color: theme.textMuted }}
              >
                <Sparkles className="h-3.5 w-3.5" style={{ color: theme.accent }} />
                <span>Начальный экран и пресеты…</span>
              </button>
            </div>
          )}
        </div>

        <span className="h-4 w-px" style={{ backgroundColor: theme.border }} />

        <div className="desk-only contents"><BoardSyncButton theme={theme} /></div>
        <ChatDrawer theme={theme} />
        <button type="button" data-testid="ai-chat-open" title="ИИ-ассистент" aria-label="ИИ-ассистент" aria-pressed={aiChatOpen} onClick={() => setAiChatOpen((v) => !v)} className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"><Brain className="h-3.5 w-3.5" style={{ color: theme.accent }} /></button>
        <span className="h-4 w-px" style={{ backgroundColor: theme.border }} />

        {/* File menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setTopMenu((m) => (m === 'file' ? 'none' : 'file'))}
            className="desk-only flex h-7 items-center gap-1 rounded-full px-2 text-xs font-medium transition-colors hover:bg-sky-500/15"
            title={
              linkedFileName
                ? `Привязан файл: ${linkedFileName}`
                : 'Автосохранение в браузере · Ctrl+S — сохранить JSON'
            }
          >
            <Save className="h-3.5 w-3.5" style={{ color: theme.accent }} />
            <span className="hidden sm:inline">Файл</span>
            {linkedFileName && hasUnsavedFile && (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            )}
          </button>

          {topMenu === 'file' && (
            <div
              className="animate-pop-in absolute left-0 mt-2 w-60 rounded-2xl border p-1.5 backdrop-blur-md phone-sheet"
              style={dropdownStyle}
            >
              <PhoneSheetHead title="Файл" onClose={() => setTopMenu('none')} />
              {([['Календарь', <CalendarDays key="i" className="h-3.5 w-3.5 text-cyan-400" />, () => setCalendarOpen(true)], ['Сроки', <CalendarClock key="i" className="h-3.5 w-3.5 text-amber-400" />, () => setDeadlinesOpen(true)], ['Диаграмма', <ChartGantt key="i" className="h-3.5 w-3.5 text-indigo-400" />, () => setGanttOpen(true)], ...(liveProjectId ? [['История версий', <History key="i" className="h-3.5 w-3.5 text-emerald-400" />, () => setHistoryOpen(true)] as [string, React.ReactNode, () => void]] : [])] as Array<[string, React.ReactNode, () => void]>).map(([label, icon, go]) => (
                <button key={label} type="button" onClick={() => { setTopMenu('none'); go(); }} className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs hover:bg-sky-500/15">{icon}{label}</button>
              ))}
              <div className="my-1 border-t" style={{ borderColor: theme.border }} />
              <button
                type="button"
                onClick={() => {
                  setTopMenu('none');
                  handleSave();
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs hover:bg-sky-500/15"
              >
                <span className="flex items-center gap-2">
                  <Save className="h-3.5 w-3.5" style={{ color: theme.accent }} />
                  {linkedFileName ? 'Сохранить в файл' : 'Сохранить JSON…'}
                </span>
                <kbd className="font-mono text-[10px]" style={{ color: theme.textMuted }}>
                  Ctrl+S
                </kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTopMenu('none');
                  handleSaveAs();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs hover:bg-sky-500/15"
              >
                <FileDown className="h-3.5 w-3.5" style={{ color: theme.textMuted }} />
                Сохранить копию JSON…
              </button>
              <button
                type="button"
                onClick={() => {
                  setTopMenu('none');
                  handleOpen();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs hover:bg-sky-500/15"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                Открыть JSON с ПК…
              </button>

              <div className="my-1 border-t" style={{ borderColor: theme.border }} />

              <div className="px-2.5 pb-1 pt-0.5 text-[11px] font-semibold" style={{ color: theme.textMuted }}>Экспорт</div>
              <div className="grid grid-cols-2 gap-0.5" data-testid="export-menu">
                {([['png', 'PNG', 'картинка'], ['svg', 'SVG', 'вектор'], ['pdf', 'PDF', 'страница'], ['md', 'Markdown', 'список'], ['json', 'JSON', 'эта карта']] as Array<[ExportFormat, string, string]>).map(([id, label, hint]) => (
                  <button key={id} type="button" data-testid={`export-${id}`} onClick={() => { setTopMenu('none'); void handleExport(id); }} className="flex items-baseline gap-1.5 rounded-xl px-2.5 py-1.5 text-left text-xs hover:bg-sky-500/15">{label}<span className="text-[10px]" style={{ color: theme.textMuted }}>{hint}</span></button>
                ))}
              </div>

              <div className="my-1 border-t" style={{ borderColor: theme.border }} />

              <button
                type="button"
                onClick={() => {
                  setTopMenu('none');
                  setResetConfirmOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/15"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Очистить кэш карт…
              </button>
            </div>
          )}
        </div>

        {/* Undo / Redo */}
        <div className="hidden items-center sm:flex desk-only">
          <span className="h-4 w-px mr-0.5" style={{ backgroundColor: theme.border }} />
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            title="Отменить (Ctrl+Z)"
            className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            title="Вернуть (Ctrl+Y)"
            className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSnapOn(!snapOn)}
            aria-pressed={snapOn}
            aria-label="Привязка к сетке"
            title={snapOn ? 'Привязка к сетке: включена' : 'Привязка к сетке: выключена'}
            data-testid="snap-toggle"
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 ${snapOn ? 'bg-sky-500/25 text-sky-300' : ''}`}
          >
            <Grid3x3 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* ===== Top-Center Subtle Pill: Search OR Quick Filter ===== */}
      <div
        className={`fixed left-1/2 top-24 z-20 hidden -translate-x-1/2 items-center gap-0.5 rounded-full border px-1.5 py-1 backdrop-blur-md select-none md:flex min-[1680px]:top-12 tp-center${searchOpen ? ' phone-sheet' : ''}`}
        style={pillStyle}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {searchOpen && <PhoneSheetHead title="Поиск" onClose={() => setSearchOpen(false)} />}
        {searchOpen ? (
          <div className="flex h-7 items-center gap-2 px-2">
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: theme.accent }} />
            <input
              ref={searchInputRef}
              autoFocus
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Найти ветку или заметку…"
              className="w-56 bg-transparent text-xs focus:outline-none"
              style={{ color: theme.text }}
            />
            {searchQuery && (
              <span
                className="font-mono text-[10px] tabular-nums"
                style={{ color: theme.textMuted }}
              >
                {filterInfo.matches.size}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchOpen(false);
              }}
              className="rounded-full p-0.5 hover:bg-sky-500/15"
              style={{ color: theme.textMuted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          (
            [
              { id: 'all', label: 'Все' },
              { id: 'active', label: 'В работе' },
              { id: 'done', label: 'Готово' },
              {
                id: 'blocked',
                label: projectStats.blocked > 0 ? `Вопросы (${projectStats.blocked})` : 'Вопросы',
              },
              { id: 'deadlines', label: overdueCount ? `Сроки (${overdueCount})` : 'Сроки' },
              { id: 'calendar', label: 'Календарь' },
              { id: 'gantt', label: 'Диаграмма' },
            ] as Array<{ id: QuickFilter | 'deadlines' | 'calendar' | 'gantt'; label: string }>
          ).map((f) => {
            const active = f.id === 'deadlines' ? deadlinesOpen || quickFilter === 'overdue' || quickFilter === 'soon' : quickFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-label={f.label}
                title={f.label}
                onClick={() => {
                  // 8.2.7: календарь и диаграмма открываются с одним сигналом «open», без «toggle».
                  if (f.id !== 'calendar' && f.id !== 'gantt') playSound('toggle');
                  if (f.id === 'deadlines') { setDeadlinesOpen((v) => !v); return; }
                  if (f.id === 'calendar') { playSound('open'); setCalendarOpen(true); return; }
                  if (f.id === 'gantt') { playSound('open'); setGanttOpen(true); return; }
                  setQuickFilter(f.id);
                  if (f.id !== 'all') {
                    pendingFitRef.current = true;
                  }
                }}
                className="h-7 rounded-full px-2.5 text-[11px] font-medium transition-colors"
                style={{
                  backgroundColor: active
                    ? f.id === 'done'
                      ? 'rgba(52, 211, 153, 0.2)'
                      : f.id === 'blocked'
                      ? 'rgba(251, 113, 133, 0.2)'
                      : `${theme.accent}24`
                    : 'transparent',
                  color: active
                    ? f.id === 'done'
                      ? theme.isDark
                        ? '#6ee7b7'
                        : '#047857'
                      : f.id === 'blocked'
                      ? theme.isDark
                        ? '#fda4af'
                        : '#be123c'
                      : theme.accent
                    : theme.textMuted,
                }}
              >
                {f.id === 'calendar' ? <CalendarDays className="h-3.5 w-3.5" /> : f.id === 'gantt' ? <ChartGantt className="h-3.5 w-3.5" /> : f.label}
              </button>
            );
          })
        )}
      </div>

      {/* ===== Top-Right Floating Pill: Search + Layout + Theme + Help ===== */}
      <div
        className="top-pill fixed right-3 top-11 z-30 flex items-center gap-0.5 rounded-full border px-1.5 py-1 backdrop-blur-md select-none sm:right-4 sm:top-12"
        style={pillStyle}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <AccountChip compact className="mr-1 border-0 bg-transparent ph-account" />
        <button
          type="button"
          onClick={() => {
            setSearchOpen((o) => !o);
            requestAnimationFrame(() => searchInputRef.current?.focus());
          }}
          title="Поиск на карте (Ctrl+F)"
          className="hidden h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 md:flex ph-search"
          style={{ color: searchOpen ? theme.accent : theme.text }}
        >
          <Search className="h-3.5 w-3.5" />
        </button>

        {/* 8.08: на телефоне индикатор сервера и полный экран прячутся, чтобы обе верхние панели помещались в ширину */}
        <div className="desk-only"><ServerStatus theme={theme} /></div>
        <SyncBanner />
        <div className="desk-only contents">
        <span className="mx-0.5 h-4 w-px max-[767px]:hidden" style={{ backgroundColor: theme.border }} />

        {/* Balanced vs Right-tree toggle */}
        <button
          type="button"
          onClick={toggleLayout}
          title={
            layoutMode === 'balanced'
              ? 'Карта в обе стороны. Переключить на дерево вправо'
              : 'Вернуться к карте в обе стороны'
          }
          className="flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors hover:bg-sky-500/15"
        >
          {layoutMode === 'balanced' ? (
            <>
              <Split className="h-3.5 w-3.5 rotate-90" style={{ color: theme.accent }} />
              <span className="hidden lg:inline">Карта</span>
            </>
          ) : (
            <>
              <Network className="h-3.5 w-3.5" style={{ color: theme.accent }} />
              <span className="hidden lg:inline">{MAP_LAYOUTS.find((l) => l.id === layoutMode)?.label ?? 'Карта'}</span>
            </>
          )}
        </button>

        {/* Theme switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setTopMenu((m) => (m === 'theme' ? 'none' : 'theme'))}
            title="Стили и оформление карты"
            aria-label="Стили и оформление карты"
            className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
          >
            <Palette className="h-3.5 w-3.5" />
          </button>

        </div>

        <button
          type="button"
          onClick={alignTasksAuto}
          title="Выровнять задачи автоматически"
          aria-label="Выровнять задачи автоматически"
          data-testid="top-align-tasks"
          className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={toggleSound}
          title={soundMuted ? 'Включить звук действий' : 'Выключить звук действий'}
          aria-label={soundMuted ? 'Включить звук' : 'Выключить звук'}
          aria-pressed={!soundMuted}
          className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
          style={{ color: soundMuted ? theme.textMuted : theme.accent }}
        >
          {soundMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Выйти из полноэкранного режима' : 'Развернуть на весь экран'}
          aria-label={isFullscreen ? 'Выйти из полноэкранного режима' : 'Развернуть на весь экран'}
          className="flex h-7 w-7 max-[767px]:hidden items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
        >
          {isFullscreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          title="Подсказки и горячие клавиши (?)"
          className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
        </div>
      </div>
      </div>{/* /top-header */}

      {topMenu === 'theme' && (
        <StylePanel
          theme={theme}
          appearance={appearance}
          personalBackground={personal.background}
          sharedBackground={getAppearance(activeMap).background}
          onPersonalBackground={personal.save}
          layoutMode={layoutMode}
          onLayout={setLayout}
          onTheme={(id) => { if (id !== theme.id) { playSound('toggle'); setWorkspace((ws) => ({ ...ws, theme: id }), false, true); } }}
          onChange={(patch) => {
            if (patch.fontScale !== undefined) pinNode(activeMap.rootId);
            playSound('toggle');
            // Фон — общий для карты; стиль, палитра и шевеление ветвей — личные (8.2.7 §3).
            const { background, ...own } = patch;
            if (background) updateActiveMap((m) => (getAppearance(m).background === background ? m : { ...m, appearance: { ...getAppearance(m), background }, updatedAt: new Date().toISOString() }), true);
            if (Object.keys(own).length) setStyle(own);
          }}
          onResetPositions={alignTasksAuto}
          onClose={() => setTopMenu('none')}
        />
      )}

      {/* 8.2.0 этап 4Б: нижняя панель телефона и лист «Ещё» (портрет — 5 пунктов, ландшафт — 8). */}
      {phone && (
        <PhoneDock
          theme={theme}
          portrait={portraitNow}
          onAddBranch={() => handleAddChild(selectedId && activeMap.nodes[selectedId] ? selectedId : activeMap.rootId)}
          onAddTask={() => startLockedEdit(selectedId && activeMap.nodes[selectedId] ? selectedId : activeMap.rootId)}
          onAi={() => setAiChatOpen(true)}
          onChat={() => window.dispatchEvent(new CustomEvent('tentacles:open-chat'))}
          onCalendar={() => setCalendarOpen(true)}
          onGantt={() => setGanttOpen(true)}
          onStyle={() => setTopMenu('theme')}
          onMore={() => setTopMenu((m) => (m === 'more' ? 'none' : 'more'))}
        />
      )}
      {phone && topMenu === 'more' && (
        <PhoneMoreSheet
          theme={theme}
          primary={portraitNow ? [
            { id: 'calendar', label: 'Календарь', icon: <CalendarDays size={20} />, onClick: () => { setTopMenu('none'); playSound('open'); setCalendarOpen(true); } },
            { id: 'gantt', label: 'Диаграмма', icon: <ChartGantt size={20} />, onClick: () => { setTopMenu('none'); playSound('open'); setGanttOpen(true); } },
            { id: 'style', label: 'Стили', icon: <Palette size={20} />, onClick: () => setTopMenu('theme') },
          ] : []}
          actions={[
            { id: 'undo', label: 'Отменить', icon: <Undo2 size={18} />, onClick: () => handleUndo() },
            { id: 'redo', label: 'Вернуть', icon: <Redo2 size={18} />, onClick: () => handleRedo() },
            { id: 'snap', label: 'Привязка к сетке', icon: <Grid3x3 size={18} />, active: snapOn, onClick: () => setSnapOn(!snapOn) },
            { id: 'align', label: 'Выровнять задачи', icon: <RotateCcw size={18} />, onClick: () => { setTopMenu('none'); alignTasksAuto(); } },
            { id: 'layout', label: layoutMode === 'balanced' ? 'Дерево вправо' : 'Карта в обе стороны', icon: <Split size={18} />, onClick: () => toggleLayout() },
            { id: 'deadlines', label: 'Сроки', icon: <CalendarClock size={18} />, onClick: () => { setTopMenu('none'); setDeadlinesOpen(true); } },
            { id: 'file', label: 'Файл и экспорт', icon: <Save size={18} />, onClick: () => setTopMenu('file') },
            { id: 'sound', label: soundMuted ? 'Включить звук' : 'Выключить звук', icon: soundMuted ? <VolumeX size={18} /> : <Volume2 size={18} />, onClick: () => toggleSound() },
            { id: 'fullscreen', label: isFullscreen ? 'Выйти из полного экрана' : 'Полный экран', icon: isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />, onClick: () => toggleFullscreen() },
            { id: 'help', label: 'Подсказки и клавиши', icon: <HelpCircle size={18} />, onClick: () => { setTopMenu('none'); setHelpOpen(true); } },
          ]}
          onClose={() => setTopMenu('none')}
        />
      )}

      {/* ===== Bottom-Left Contextual IOctopus Tip ===== */}
      <div className="desk-only pointer-events-none fixed bottom-3 left-3 z-20 hidden max-w-[65vw] sm:bottom-4 sm:left-4 sm:block">
        {linkFromId ? (
          <div
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-medium backdrop-blur-md"
            style={{ color: theme.isDark ? '#fde68a' : '#92400e' }}
          >
            <span>Кликните по другой ветке, чтобы связать</span>
            <button
              type="button"
              onClick={() => setLinkFromId(null)}
              className="underline opacity-80 hover:opacity-100"
            >
              Отмена
            </button>
          </div>
        ) : (
          <div
            className="rounded-full border px-3 py-1 text-[11px] backdrop-blur-sm transition-opacity"
            style={{
              backgroundColor: theme.isDark
                ? 'rgba(11, 20, 32, 0.65)'
                : 'rgba(255, 255, 255, 0.72)',
              borderColor: theme.border,
              color: theme.textMuted,
            }}
          >
            {editingId
              ? 'Enter / Tab — сохранить · Shift+Enter — новая строка · Esc — отмена'
              : selectedId
              ? 'Tab — ветка · Enter — ниже · Пробел / 2×клик — текст · Del — удалить · ПКМ — меню'
              : 'Тяните фон — двигать · Колёсико — масштаб · 1 клик — выбрать · 2 клика — текст · Тяните ветку — перенести'}
          </div>
        )}
      </div>

      {/* ===== Bottom-Right Floating Pill: Collapse/Expand + Zoom + Fit ===== */}
      <div
        className={`phone-zoom fixed bottom-3 right-3 z-20 flex items-center gap-0.5 rounded-full border px-1.5 py-1 backdrop-blur-md select-none sm:bottom-4 sm:right-4${selectedLayout ? ' phone-zoom-off' : ''}`}
        style={pillStyle}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => handleToggleCollapse(activeMap.rootId)}
          title={rootCollapsed ? 'Развернуть все ветки' : 'Свернуть все ветки'}
          className="desk-only flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
        >
          {!rootCollapsed ? (
            <FoldHorizontal className="h-3.5 w-3.5" />
          ) : (
            <UnfoldHorizontal className="h-3.5 w-3.5" />
          )}
        </button>

        <span className="h-4 w-px" style={{ backgroundColor: theme.border }} />

        <button
          type="button"
          onClick={() => zoomBy(0.84)}
          title="Отдалить"
          className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setCamera((prev) => {
            const { x: cx, y: cy } = canvasCenter();
            const ratio = 1 / prev.zoom;
            return { zoom: 1, x: cx - (cx - prev.x) * ratio, y: cy - (cy - prev.y) * ratio };
          })}
          title="Сбросить масштаб до 100%"
          className="min-w-[44px] rounded-full px-1 py-1 text-center font-mono text-[11px] font-medium tabular-nums hover:bg-sky-500/15"
        >
          {Math.round(camera.zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1.19)}
          title="Приблизить"
          className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <span className="h-4 w-px" style={{ backgroundColor: theme.border }} />

        <button
          type="button"
          onClick={() => fitToScreen()}
          title="Вписать всю карту (Ctrl+0)"
          className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* ===== Lightweight floating Note Popover ===== */}
      {deadlinesOpen && !startScreenOpen && <DeadlinePanel map={activeMap} theme={theme} members={mapMembers} filter={quickFilter}
        onFilter={(f) => { setQuickFilter(f); if (f !== 'all') pendingFitRef.current = true; }}
        onSelect={(id) => { setSelectedId(id); if (noteOpenId !== id) toggleNoteForNode(id); }}
        onDate={(nodeId, taskId, dueAt) => { const n = activeMap.nodes[nodeId]; if (n) patchNode(nodeId, taskId ? { tasks: n.tasks?.map((t) => (t.id === taskId ? { ...t, dueAt } : t)) } : { dueAt }); }}
        onCalendar={() => setCalendarOpen(true)}
        onClose={() => { setDeadlinesOpen(false); if (quickFilter === 'overdue' || quickFilter === 'soon') setQuickFilter('all'); }} />}

      {calendarOpen && <CalendarView maps={[activeMap]} onClose={() => setCalendarOpen(false)} onOpen={(mapId, nodeId) => { setCalendarOpen(false); setGoTo({ mapId, nodeId }); }} />}
      {party.on && (() => { const c = layout.nodes[activeMap.rootId]; return <Confetti key={party.on} x={c ? (c.x + c.width / 2) * camera.zoom + camera.x : window.innerWidth / 2} y={c ? (c.y + c.height / 2) * camera.zoom + camera.y : window.innerHeight / 2} onDone={party.end} />; })()}
      {palette}
      {ganttOpen && <GanttView map={activeMap} onClose={() => setGanttOpen(false)} onOpen={(nodeId) => { setGanttOpen(false); setGoTo({ mapId: activeMap.id, nodeId }); }} />}
      {historyOpen && liveProjectId && (() => { const p = sharedProjects.find((x) => x.id === liveProjectId); return p && <HistoryWindow project={p} onClose={() => setHistoryOpen(false)} />; })()}
      {aiNodeId && activeMap.nodes[aiNodeId] && <AiAssist node={activeMap.nodes[aiNodeId]} map={activeMap} scope={aiScope} onAddNodes={(tree) => addAiNodes(aiNodeId, tree)} onNote={(text) => { if (!ensureUnlocked(aiNodeId)) return false; const n = activeMap.nodes[aiNodeId]; patchNode(aiNodeId, { note: [n.note?.trimEnd(), text].filter(Boolean).join('\n\n') }); return true; }} onClose={() => setAiNodeId(null)} />}
      {buildAi && (buildAi.nodeId ? activeMap.nodes[buildAi.nodeId] : true) && <AiBuild key={`${buildAi.kind}-${buildAi.nodeId ?? 'map'}`} kind={buildAi.kind} node={buildAi.nodeId ? activeMap.nodes[buildAi.nodeId] : undefined} map={activeMap} initial={buildAi.kind === 'names' ? (buildAi.nodeId ? activeMap.nodes[buildAi.nodeId]?.text ?? '' : activeMap.title) : ''} scope={aiScope} auto={Boolean(buildAi.auto)} onApply={applyBuild} onClose={() => setBuildAi(null)} />}
      {aiChatOpen && <AiChat key={activeMap.id} map={activeMap} scope={aiScope} selectedId={selectedId ?? null} target={activeMap.nodes[aiTarget].text.replace(/\s+/g, ' ')} onNode={insertAiNode} onTasks={insertAiTasks} onActions={runAiActions} onProject={createAiProject} onClose={() => setAiChatOpen(false)} />}
      {iconNodeId && activeMap.nodes[iconNodeId] && <IconDialog value={activeMap.nodes[iconNodeId].icon} nodeText={activeMap.nodes[iconNodeId].text} theme={theme} onClose={() => setIconNodeId(null)}
        targets={iconTargetIds.length > 1 ? iconTargetIds.map((id) => ({ id, text: activeMap.nodes[id]?.text ?? '' })) : undefined}
        onSelectMany={(picks) => { patchIcons(picks); setIconNodeId(null); }}
        onSelect={(icon) => { playSound('icon'); patchNode(iconNodeId, { icon, customIcon: undefined, customSvg: undefined }); setIconNodeId(null); }} onDrawCustom={() => { setIconNodeId(null); openCustomIconForNode(iconNodeId); }}
        nodeId={iconNodeId} hasSvg={Boolean(activeMap.nodes[iconNodeId].customSvg)} />}
      {translating && (translating.kind === 'map' || activeMap.nodes[translating.nodeId]) && <TranslateDialog key={activeMap.id} map={activeMap} target={translating} scope={aiScope} onApply={applyTranslation} onClose={() => setTranslating(null)} />}
      {signedIn && <SelectionTranslator />}
      <SelectionToolbar />

      {noteNode && (
        <NotePopover
          key={noteNode.id}
          node={noteNode}
          readOnly={nodeLocks.some((l) => l.nodeId === noteNode.id) && Boolean(getForeignLock(noteNode.id))}
          projectId={liveProjectId}
          members={mapMembers}
          me={lockIdentity?.profileId ?? null}
          theme={theme}
          accentColor={(() => {
            const cid = getResolvedColor(activeMap.nodes, noteNode.id);
            const def = BRANCH_COLORS[cid] ?? BRANCH_COLORS.cyan;
            return theme.isDark ? def.lineDark : def.lineLight;
          })()}
          onUpdate={(patch) => patchNode(noteNode.id, patch, true, patch.kind !== undefined ? undefined : `note:${noteNode.id}:${Object.keys(patch).join()}`)}
          onAttach={() => handlePickAttachments(noteNode.id)}
          onAi={() => setBuildAi({ kind: 'develop', nodeId: noteNode.id, auto: true })}
          onIcon={() => openIconFor(noteNode.id)}
          onRemoveAttachment={(attachmentId) => handleRemoveAttachment(noteNode.id, attachmentId)}
          onClose={() => {
            const closing = noteNode.id;
            setNoteOpenId(null);
            if (editingId !== closing && customIconNodeId !== closing) releaseNodeLock(closing);
          }}
        />
      )}

      {/* ===== Right-Click Context Menu ===== */}
      {contextMenu && ctxNode && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          node={ctxNode}
          isRoot={ctxNode.id === activeMap.rootId}
          isLevel1={ctxNode.parentId === activeMap.rootId}
          isBalanced={layoutMode === 'balanced'}
          theme={theme}
          onClose={() => setContextMenu(null)}
          onEdit={() => startLockedEdit(ctxNode.id)}
          onAddChild={() => handleAddChild(ctxNode.id)}
          onAddSibling={() => handleAddSibling(ctxNode.id, 'after')}
          onAddSiblingBefore={() => handleAddSibling(ctxNode.id, 'before')}
          onAttach={() => handlePickAttachments(ctxNode.id)}
          onSetStatus={(st) => patchNode(ctxNode.id, { status: st })}
          onToggleNote={() => toggleNoteForNode(ctxNode.id)}
          onStartLink={() => setLinkFromId(ctxNode.id)}
          onFlipSide={() => handleFlipSide(ctxNode.id)}
          onToggleCollapse={() => handleToggleCollapse(ctxNode.id)}
          onCollapseSubtree={() => {
            pinNode(ctxNode.id);
            updateActiveMap((m) => setBranchCollapsedDeep(m, ctxNode.id, true));
          }}
          onExpandSubtree={() => {
            pinNode(ctxNode.id);
            updateActiveMap((m) => setBranchCollapsedDeep(m, ctxNode.id, false, 99));
          }}
          onDuplicate={() => handleDuplicateNode(ctxNode.id)}
          onDelete={() => handleDeleteNode(ctxNode.id)}
          onAi={() => setBuildAi({ kind: 'develop', nodeId: ctxNode.id, auto: true })}
          onAiBuild={(kind) => setBuildAi({ kind, nodeId: ctxNode.id })}
          onDescribe={() => setAiNodeId(ctxNode.id)}
          onIcon={() => openIconFor(ctxNode.id)}
          isCenter={centers.includes(ctxNode.id)}
          onTranslate={(kind) => setTranslating({ kind, nodeId: ctxNode.id })}
          touch={contextMenu.touch}
          onAddTask={() => { toggleNoteForNode(ctxNode.id); requestNewTaskFocus(); }}
        />
      )}

      {/* ===== Shortcuts & Help Modal ===== */}
      <ShortcutsModal isOpen={helpOpen} theme={theme} onClose={() => setHelpOpen(false)} />

      {customIconNode && (
        <CustomIconEditor
          theme={theme}
          initialIcon={customIconNode.customIcon}
          onClose={() => {
            const closing = customIconNode.id;
            setCustomIconNodeId(null);
            if (editingId !== closing && noteOpenId !== closing) releaseNodeLock(closing);
          }}
          onSave={(icon: CustomIcon | undefined) => {
            const closing = customIconNode.id;
            patchNode(closing, { customIcon: icon, icon: undefined, customSvg: undefined }, true);
            setCustomIconNodeId(null);
            if (editingId !== closing && noteOpenId !== closing) releaseNodeLock(closing);
            showToast(icon ? 'Рисованная иконка сохранена' : 'Иконка удалена', 'success');
          }}
        />
      )}

      {/* ===== Reset Confirmation ===== */}
      {resetConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div
            onClick={() => setResetConfirmOpen(false)}
            className="animate-fade-in fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <div
            className="animate-pop-in relative z-10 w-full max-w-sm rounded-2xl border p-5 backdrop-blur-md"
            style={dropdownStyle}
          >
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-rose-500/15 p-2 text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold">Очистить кэш карт в браузере?</h3>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: theme.textMuted }}>
                  Копии карт, которые есть на сервере, загрузятся заново. Карты, которых на сервере нет, останутся на этом устройстве.
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs hover:bg-sky-500/10"
                style={{ color: theme.textMuted }}
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
              >
                Сбросить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Toast notification with Undo ===== */}
      {toast && (
        <div className="animate-pop-in fixed bottom-16 left-1/2 z-50 -translate-x-1/2">
          <div
            className="flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs backdrop-blur-md"
            style={dropdownStyle}
          >
            {toast.tone === 'success' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : toast.tone === 'error' ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            ) : (
              <Info className="h-3.5 w-3.5 shrink-0" style={{ color: theme.accent }} />
            )}
            <span>{toast.message}</span>
            {toast.canUndo && (
              <button
                type="button"
                onClick={() => {
                  handleUndo();
                  setToast(null);
                }}
                className="ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{ backgroundColor: `${theme.accent}25`, color: theme.accent }}
              >
                Отменить
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
