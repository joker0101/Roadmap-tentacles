'use client';

import React, { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileText,
  Globe,
  GripHorizontal,
  LifeBuoy,
  LoaderCircle,
  Mail,
  MailX,
  Lock,
  MessageCircle,
  Paperclip,
  Plus,
  Send,
  Smile,
  SmilePlus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { NodeAttachment } from '@/legacy/types/mindmap';
import { formatBytes } from '@/legacy/utils/attachments';
import { playSound } from '@/legacy/utils/sound';
import { MAX_FILE_BYTES, type ChatBootstrap, type ChatGroup, type ChatMessage, type Directory, type Profile } from '../protocol';
import { api, copyText, downloadData, sendJson } from './api';
import { addChatMember, chatBootstrap, chatMessages, chatPeople, createGroup, openOne, removeChatMember, sendChat, uploadChatFile, type Person } from './chat-client';
import { attachmentBytes, useAttachmentUrl } from './files';
import { GROUP_EMOJIS, QUICK_REACTIONS, TelegramEmojiPicker } from './TelegramEmojiPicker';
import { ForeignText } from '@/legacy/components/AiParts';
import { AuthPanel } from './AuthPanel';
import { Avatar } from './Avatar';
import { openAccount } from './AccountCabinet';
import { confirmAction } from './Confirm';

interface ThemeLike {
  surface: string;
  border: string;
  borderStrong: string;
  shadow: string;
  text: string;
  textMuted: string;
  accent: string;
  canvasBg: string;
  isDark: boolean;
}

type NotifyPref = 'unset' | 'on' | 'off';
const NOTIFY_KEY = 'tentacles-chat-notify';
const SEEN_KEY = 'tentacles-chat-seen';
const WIN_KEY = 'tentacles-chat-window';

interface ChatWindowRect { x: number; y: number; w: number; h: number }

function defaultChatRect(): ChatWindowRect {
  if (typeof window === 'undefined') return { x: 800, y: 88, w: 400, h: 560 };
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const mobile = vw < 540;
  const w = mobile ? Math.max(296, vw - 16) : Math.min(420, vw - 32);
  const h = mobile ? Math.max(360, Math.min(vh - 110, Math.round(vh * 0.72))) : Math.max(400, Math.min(620, vh - 140));
  const x = mobile ? Math.round((vw - w) / 2) : Math.max(12, vw - w - 16);
  const y = mobile ? Math.max(52, vh - h - 16) : Math.min(88, Math.max(12, vh - h - 56));
  return { x, y, w, h };
}

function clampChatRect(rect: ChatWindowRect): ChatWindowRect {
  if (typeof window === 'undefined') return rect;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const minW = Math.min(300, Math.max(260, vw - 16));
  const minH = Math.min(320, Math.max(260, vh - 16));
  const w = Math.max(minW, Math.min(vw - 16, Math.round(rect.w)));
  const h = Math.max(minH, Math.min(vh - 16, Math.round(rect.h)));
  const x = Math.max(8, Math.min(vw - w - 8, Math.round(rect.x)));
  const y = Math.max(8, Math.min(vh - h - 8, Math.round(rect.y)));
  return { x, y, w, h };
}

function loadChatRect(): ChatWindowRect {
  try {
    const raw = JSON.parse(localStorage.getItem(WIN_KEY) || 'null') as Partial<ChatWindowRect> | null;
    if (raw && Number.isFinite(raw.x) && Number.isFinite(raw.y) && Number.isFinite(raw.w) && Number.isFinite(raw.h)) {
      return clampChatRect({ x: raw.x!, y: raw.y!, w: raw.w!, h: raw.h! });
    }
  } catch { /* ignore */ }
  return defaultChatRect();
}

function saveChatRect(rect: ChatWindowRect) {
  try { localStorage.setItem(WIN_KEY, JSON.stringify(rect)); } catch { /* ignore */ }
}

function readNotifyPref(): NotifyPref {
  try {
    const v = localStorage.getItem(NOTIFY_KEY);
    if (v === 'on' || v === 'off') return v;
  } catch { /* ignore */ }
  return 'unset';
}

function readSeenMap(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') as Record<string, string>;
  } catch { return {}; }
}

function writeSeen(groupId: string, iso: string) {
  try {
    const cur = readSeenMap();
    cur[groupId] = iso;
    localStorage.setItem(SEEN_KEY, JSON.stringify(cur));
  } catch { /* ignore */ }
}

function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/u)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] ?? '')
      .join('')
      .toUpperCase() || '?'
  );
}

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  } catch { return ''; }
}

function ChatImage({ att, className }: { att: NodeAttachment; className: string }) {
  const url = useAttachmentUrl(att);
  return url ? <img src={url} alt={att.name} className={className} /> : <span className="block p-3 text-[10px]">Открываем картинку…</span>;
}
/** Открытый файл скачивает браузер, зашифрованный сначала расшифровывается на устройстве. */
const downloadProps = (att: NodeAttachment) => ({
  href: `${att.dataUrl}?download=1`, download: att.name,
  onClick: att.fk ? (e: React.MouseEvent) => { e.preventDefault(); void attachmentBytes(att).then((b) => downloadData(new Blob([b]), att.name), () => {}); } : undefined,
});

export function ChatDrawer({ theme }: { theme: ThemeLike }) {
  const [open, setOpen] = useState(false);
  // 8.2.0 этап 4Б: кнопка «Чат» нижней панели телефона открывает этот же чат.
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('tentacles:open-chat', onOpen);
    return () => window.removeEventListener('tentacles:open-chat', onOpen);
  }, []);
  const [boot, setBoot] = useState<ChatBootstrap | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Auth form (when user hasn't signed in yet)
  const [authName, setAuthName] = useState('');
  const [authCode, setAuthCode] = useState('');

  // Active group & messages
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Composer state
  const [draft, setDraft] = useState('');
  const [pendingFiles, setPendingFiles] = useState<NodeAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [reactionPopover, setReactionPopover] = useState<{ messageId: string; left: number; top: number } | null>(null);
  const [chatRect, setChatRect] = useState<ChatWindowRect>(() => defaultChatRect());
  const [winMoving, setWinMoving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<NodeAttachment | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Create group modal inside drawer
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupEmoji, setGroupEmoji] = useState('💬');
  const [groupPublic, setGroupPublic] = useState(true);
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [addingMembersOpen, setAddingMembersOpen] = useState(false);

  // Notification preference (Point 9)
  const [notifyPref, setNotifyPref] = useState<NotifyPref>('unset');
  const [floatingPrompt, setFloatingPrompt] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const listEndRef = useRef<HTMLDivElement>(null);
  const chatWindowRef = useRef<HTMLElement>(null);
  const reactionPopoverRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const activeGroupRef = useRef(activeGroupId);
  activeGroupRef.current = activeGroupId;
  const notifyPrefRef = useRef(notifyPref);
  notifyPrefRef.current = notifyPref;
  const profileRef = useRef<Profile | null>(null);
  profileRef.current = boot?.profile ?? null;
  const groupsRef = useRef<ChatGroup[]>([]);
  groupsRef.current = boot?.groups ?? [];

  useEffect(() => {
    setNotifyPref(readNotifyPref());
    setChatRect(loadChatRect());
    const onResize = () => {
      setChatRect((prev) => clampChatRect(prev));
      setReactionPopover(null);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!reactionPopover || !chatWindowRef.current || !reactionPopoverRef.current) return;
    const winBounds = chatWindowRef.current.getBoundingClientRect();
    const popBounds = reactionPopoverRef.current.getBoundingClientRect();
    const maxLeft = Math.max(8, winBounds.width - popBounds.width - 8);
    const maxTop = Math.max(48, winBounds.height - popBounds.height - 56);
    const nextLeft = Math.max(8, Math.min(maxLeft, reactionPopover.left));
    const nextTop = Math.max(48, Math.min(maxTop, reactionPopover.top));
    if (Math.abs(nextLeft - reactionPopover.left) > 1 || Math.abs(nextTop - reactionPopover.top) > 1) {
      setReactionPopover((prev) => (prev ? { ...prev, left: nextLeft, top: nextTop } : prev));
    }
  }, [reactionPopover]);

  useEffect(() => {
    if (!reactionPopover) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (reactionPopoverRef.current?.contains(target)) return;
      if ((target as Element | null)?.closest?.('[data-reaction-trigger]')) return;
      setReactionPopover(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReactionPopover(null);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [reactionPopover]);

  const startWindowDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as Element | null)?.closest('button, input, textarea, a, select')) return;
    e.preventDefault();
    e.stopPropagation();
    setReactionPopover(null);
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...chatRect };
    let latest = origin;
    setWinMoving(true);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      latest = clampChatRect({ ...origin, x: origin.x + (ev.clientX - startX), y: origin.y + (ev.clientY - startY) });
      setChatRect(latest);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      setWinMoving(false);
      saveChatRect(latest);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const startWindowResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setReactionPopover(null);
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...chatRect };
    let latest = origin;
    setWinMoving(true);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      latest = clampChatRect({ ...origin, w: origin.w + (ev.clientX - startX), h: origin.h + (ev.clientY - startY) });
      setChatRect(latest);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      setWinMoving(false);
      saveChatRect(latest);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const openReactionPopover = (messageId: string, trigger: HTMLButtonElement) => {
    if (reactionPopover?.messageId === messageId) {
      setReactionPopover(null);
      return;
    }
    const winEl = chatWindowRef.current;
    if (!winEl) return;
    const winBounds = winEl.getBoundingClientRect();
    const btnBounds = trigger.getBoundingClientRect();
    const popW = Math.min(256, Math.max(180, winBounds.width - 16));
    const popH = 38;
    const rawLeft = btnBounds.left - winBounds.left + btnBounds.width / 2 - popW / 2;
    const left = Math.max(8, Math.min(winBounds.width - popW - 8, rawLeft));
    const aboveTop = btnBounds.top - winBounds.top - popH - 6;
    const belowTop = btnBounds.bottom - winBounds.top + 6;
    const top = aboveTop >= 52 ? aboveTop : Math.min(winBounds.height - popH - 56, belowTop);
    setReactionPopover({ messageId, left, top: Math.max(52, top) });
  };

  const enableNotifications = useCallback(async () => {
    setNotifyPref('on');
    setFloatingPrompt(false);
    try { localStorage.setItem(NOTIFY_KEY, 'on'); } catch { /* ignore */ }
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
    }
    playSound('chat');
    window.dispatchEvent(new CustomEvent('tentacles:notice', { detail: { message: 'Уведомления чата включены', tone: 'success' } }));
  }, []);

  const disableNotifications = useCallback(() => {
    setNotifyPref('off');
    setFloatingPrompt(false);
    try { localStorage.setItem(NOTIFY_KEY, 'off'); } catch { /* ignore */ }
  }, []);

  const toggleMailNotify = useCallback(async () => {
    if (!boot?.profile) return;
    const next = !boot.emailNotify;
    try {
      await api('account', sendJson('PATCH', { emailNotify: next }));
      setBoot((b) => (b ? { ...b, emailNotify: next } : b));
      window.dispatchEvent(new CustomEvent('tentacles:notice', {
        detail: { message: next ? 'Письма из чата на почту включены' : 'Письма из чата на почту выключены', tone: 'success' },
      }));
    } catch {
      window.dispatchEvent(new CustomEvent('tentacles:notice', { detail: { message: 'Не удалось изменить уведомления на почту', tone: 'error' } }));
    }
  }, [boot?.profile, boot?.emailNotify]);

  const toggleNotifications = useCallback(() => {
    if (notifyPref === 'on') disableNotifications();
    else void enableNotifications();
  }, [disableNotifications, enableNotifications, notifyPref]);

  const fireIncomingNotification = useCallback((authorName: string, groupTitle: string, preview: string) => {
    if (notifyPrefRef.current === 'unset') {
      setFloatingPrompt(true);
    }
    if (notifyPrefRef.current === 'off') return;
    playSound('chat');
    const title = `${authorName} · ${groupTitle}`;
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted' && (document.hidden || !openRef.current)) {
      try { new Notification(title, { body: preview || 'Новое вложение в чате', icon: '/icons/icon-192.png' }); } catch { /* ignore */ }
    }
    if (!openRef.current) {
      window.dispatchEvent(new CustomEvent('tentacles:notice', { detail: { message: `💬 ${authorName}: ${preview || 'вложение'}`, tone: 'info' } }));
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await chatBootstrap();
      setBoot(data);
      if (data.groups.length > 0) {
        setActiveGroupId((prev) => (prev && data.groups.some((g) => g.id === prev) ? prev : data.groups[0].id));
      }
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Чат временно недоступен.');
      return null;
    }
  }, []);

  const fetchMessages = useCallback(async (groupId: string, scrollBottom = false) => {
    try {
      const res = { messages: await chatMessages(groupId) };
      setMessages(res.messages);
      const last = res.messages[res.messages.length - 1];
      if (last && openRef.current) writeSeen(groupId, last.createdAt);
      if (scrollBottom) {
        requestAnimationFrame(() => listEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
      }
    } catch { /* ignore transient error */ }
  }, []);

  // Initial silent bootstrap + listen to auth changes from Friends button
  useEffect(() => {
    void loadBootstrap();
    const onAuth = () => { void loadBootstrap(); };
    const onKeys = () => { void loadBootstrap().then(() => { if (activeGroupRef.current) void fetchMessages(activeGroupRef.current); }); };
    window.addEventListener('tentacles:auth-changed', onAuth);
    window.addEventListener('tentacles:keys-unlocked', onKeys);
    return () => { window.removeEventListener('tentacles:auth-changed', onAuth); window.removeEventListener('tentacles:keys-unlocked', onKeys); };
  }, [loadBootstrap, fetchMessages]);

  // Prompt user gently to enable chat notifications once signed in and chat opened first time
  useEffect(() => {
    if (open && boot?.profile && notifyPref === 'unset') {
      setFloatingPrompt(false);
    }
  }, [open, boot?.profile, notifyPref]);

  // Load messages whenever active group changes
  useEffect(() => {
    if (!boot?.profile || !activeGroupId) return;
    setPendingFiles([]);
    void fetchMessages(activeGroupId, true);
  }, [boot?.profile, activeGroupId, fetchMessages]);

  // Clear unread badge when opening chat
  useEffect(() => {
    if (open) {
      setUnreadCount(0);
      if (activeGroupId && messages.length > 0) {
        writeSeen(activeGroupId, messages[messages.length - 1].createdAt);
      }
      requestAnimationFrame(() => listEndRef.current?.scrollIntoView({ behavior: 'instant' as ScrollBehavior }));
    }
  }, [open, activeGroupId, messages]);

  // Realtime WebSocket + fallback polling for chat events
  useEffect(() => {
    if (!boot?.profile) return;
    let alive = true;
    let ws: WebSocket | null = null;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let delay = 1500;

    const handleRealtimeEvent = (evt: { kind?: string; groupId?: string; authorId?: string; authorName?: string; groupTitle?: string; preview?: string; sealed?: boolean }) => {
      if (evt.kind === 'groups') {
        void loadBootstrap();
        return;
      }
      if (evt.kind === 'message') {
        const isMine = evt.authorId === profileRef.current?.id;
        if (!isMine) {
          if (!openRef.current) setUnreadCount((c) => c + 1);
          // Текст зашифрованного сообщения сервер не знает: превью делаем здесь, после расшифровки.
          if (evt.sealed && evt.groupId) void chatMessages(evt.groupId).then((list) => { const last = list[list.length - 1]; fireIncomingNotification(evt.authorName || 'Участник', groupsRef.current.find((g) => g.id === evt.groupId)?.title ?? 'Чат', last?.text.slice(0, 140) ?? ''); }, () => {});
          else fireIncomingNotification(evt.authorName || 'Участник', evt.groupTitle || 'Чат', evt.preview || '');
        }
        if (evt.groupId && evt.groupId === activeGroupRef.current) {
          void fetchMessages(evt.groupId, true);
        } else {
          void loadBootstrap();
        }
      } else if (evt.kind === 'reaction' && evt.groupId === activeGroupRef.current && evt.groupId) {
        void fetchMessages(evt.groupId, false);
      }
    };

    if (boot.realtime) {
      const connect = () => {
        if (!alive) return;
        const url = new URL('/realtime/chat', window.location.origin);
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(url);
        ws.onopen = () => { delay = 1500; };
        ws.onmessage = (e) => {
          try {
            const msg = JSON.parse(e.data);
            if (msg.type === 'chat') handleRealtimeEvent(msg);
          } catch { /* ignore */ }
        };
        ws.onerror = () => ws?.close();
        ws.onclose = (ev) => {
          if (!alive || ev.code === 1008) return;
          reconnect = setTimeout(connect, delay);
          delay = Math.min(delay * 2, 15000);
        };
      };
      connect();
    }

    // Lightweight fallback poll so chat works even without WebSocket container
    const poll = setInterval(() => {
      const gid = activeGroupRef.current;
      if (!gid || document.hidden) return;
      void chatMessages(gid)
        .then((messages) => {
          const res = { messages };
          if (!alive || gid !== activeGroupRef.current) return;
          setMessages((prev) => {
            if (prev.length === res.messages.length && prev[prev.length - 1]?.id === res.messages[res.messages.length - 1]?.id && prev[prev.length - 1]?.text === res.messages[res.messages.length - 1]?.text &&
                JSON.stringify(prev[prev.length - 1]?.reactions) === JSON.stringify(res.messages[res.messages.length - 1]?.reactions)) {
              return prev;
            }
            const prevLastId = prev[prev.length - 1]?.id;
            const newLast = res.messages[res.messages.length - 1];
            if (newLast && newLast.id !== prevLastId && prev.length > 0 && newLast.authorId !== profileRef.current?.id) {
              if (!openRef.current) setUnreadCount((c) => c + 1);
              fireIncomingNotification(newLast.authorName, 'Чат', newLast.text);
            }
            if (openRef.current && newLast) writeSeen(gid, newLast.createdAt);
            requestAnimationFrame(() => listEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
            return res.messages;
          });
        })
        .catch(() => {});
    }, 3000);

    return () => {
      alive = false;
      clearTimeout(reconnect);
      clearInterval(poll);
      ws?.close();
    };
  }, [boot?.profile, boot?.realtime, fetchMessages, fireIncomingNotification, loadBootstrap]);

  const signInForChat = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const token = new URLSearchParams(window.location.hash.slice(1)).get('invite');
      await api<Directory>(
        token ? 'join' : 'bootstrap',
        sendJson('POST', token ? { token, name: authName.trim() || 'Участник' } : { name: authName.trim() || 'Автор', code: authCode, seed: false })
      );
      window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
      await loadBootstrap();
      playSound('join');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти в чат.');
    } finally {
      setLoading(false);
    }
  };

  const uploadFilesToGroup = useCallback(async (files: File[]) => {
    if (!activeGroupId || !files.length) return;
    setUploading(true); setError('');
    try {
      const uploaded: NodeAttachment[] = [];
      for (const file of files) {
        if (!file.size || file.size > MAX_FILE_BYTES) {
          setError(`Файл «${file.name}» превышает 10 МБ.`);
          continue;
        }
        const att = await uploadChatFile(activeGroupId, file);
        uploaded.push(att);
      }
      if (uploaded.length) {
        setPendingFiles((prev) => [...prev, ...uploaded].slice(0, 10));
        playSound('open');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить файл.');
    } finally {
      setUploading(false);
    }
  }, [activeGroupId]);

  const handlePasteInComposer = useCallback(async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) {
          const ext = f.type.split('/')[1] || 'png';
          const named = f.name && f.name !== 'image.png' ? f : new File([f], `скриншот-${Date.now().toString(36)}.${ext}`, { type: f.type });
          files.push(named);
        }
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await uploadFilesToGroup(files);
    }
  }, [uploadFilesToGroup]);

  const pasteFromClipboardButton = async () => {
    setError('');
    try {
      if (navigator.clipboard?.read) {
        const clipItems = await navigator.clipboard.read();
        const files: File[] = [];
        for (const item of clipItems) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const ext = imgType.split('/')[1] || 'png';
            files.push(new File([blob], `скриншот-${Date.now().toString(36)}.${ext}`, { type: imgType }));
          }
        }
        if (files.length > 0) {
          await uploadFilesToGroup(files);
          return;
        }
      }
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          insertAtCursor(text);
          return;
        }
      }
      setError('Буфер обмена пуст или браузер запросил нажатие Ctrl+V прямо в поле ввода.');
    } catch {
      setError('Нажмите Ctrl+V прямо в поле сообщения, чтобы вставить скриншот или текст.');
      textareaRef.current?.focus();
    }
  };

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      setDraft((d) => d + snippet);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + snippet + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSend = async () => {
    if (!activeGroupId || sending || uploading) return;
    const text = draft.trim();
    if (!text && pendingFiles.length === 0) return;
    setSending(true); setError('');
    try {
      const msg = await sendChat(activeGroupId, text, pendingFiles, boot?.people ?? []);
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setDraft('');
      setPendingFiles([]);
      setEmojiOpen(false);
      writeSeen(activeGroupId, msg.createdAt);
      playSound('save');
      requestAnimationFrame(() => listEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить сообщение.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!activeGroupId) return;
    setReactionPopover(null);
    try {
      const updated = await openOne(await api<ChatMessage>(
        `chat/groups/${activeGroupId}/messages/${messageId}`,
        sendJson('PATCH', { emoji })
      ));
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      playSound('toggle');
    } catch { /* ignore */ }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupTitle.trim()) return;
    setLoading(true); setError('');
    try {
      const created = await createGroup({
        title: groupTitle.trim(),
        emoji: groupEmoji,
        isPublic: groupPublic,
        memberIds: groupMembers,
      });
      await loadBootstrap();
      setActiveGroupId(created.id);
      setCreatingGroup(false);
      setGroupTitle('');
      setGroupMembers([]);
      playSound('add');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать группу.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteGroup = async (group: ChatGroup) => {
    if (group.isGeneral) return;
    if (!(await confirmAction({ title: 'Удалить группу?', text: `Удалить группу «${group.title}» и её переписку?`, confirmText: 'Удалить', danger: true }))) return;
    try {
      await api(`chat/groups/${group.id}`, { method: 'DELETE' });
      const refreshed = await loadBootstrap();
      if (refreshed?.groups[0]) setActiveGroupId(refreshed.groups[0].id);
      playSound('delete');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить группу.');
    }
  };

  const handleAddMember = async (profileId: string) => {
    if (!activeGroupId) return;
    try {
      await addChatMember(activeGroupId, [profileId]);
      await loadBootstrap();
      setAddingMembersOpen(false);
      playSound('join');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить участника.');
    }
  };

  // Участники закрытой группы: создатель может убрать любого, остальные — только себя.
  const [groupPeople, setGroupPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!addingMembersOpen || !activeGroupId) return;
    void chatPeople(activeGroupId).then((r) => setGroupPeople(r.people), () => setGroupPeople([]));
  }, [addingMembersOpen, activeGroupId, boot]);
  const handleRemoveMember = async (person: Person, group: ChatGroup) => {
    if (!(await confirmAction({ title: 'Убрать из группы?', text: `«${person.name}» больше не увидит новые сообщения.${group.keyVersion ? ' Ключ группы сменится.' : ''}`, confirmText: 'Убрать', danger: true }))) return;
    try { await removeChatMember(group.id, group.title, person.id); await loadBootstrap(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Не удалось убрать участника.'); }
  };

  const pillStyle: CSSProperties = {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    color: theme.text,
    boxShadow: theme.shadow,
  };
  const panelBg = theme.isDark ? '#101927' : '#ffffff';
  const subtleBg = theme.isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)';
  const groups = boot?.groups ?? [];
  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;
  const people = boot?.people ?? [];
  const peopleById = new Map(people.map((p) => [p.id, p]));

  return (
    <>
      {/* Toolbar button */}
      <button
        type="button"
        data-testid="chat-toggle-button"
        onClick={() => {
          playSound('toggle');
          setOpen((v) => !v);
        }}
        title="Внутренний чат команды и группы"
        aria-label="Чат команды"
        className="relative flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors hover:bg-sky-500/15"
        style={pillStyle}
      >
        <MessageCircle size={13} style={{ color: theme.accent }} className="shrink-0" />
        <span className="hidden sm:inline">Чат</span>
        {unreadCount > 0 && (
          <span className="rounded-full bg-rose-500 px-1.5 py-px font-mono text-[10px] font-bold leading-none text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Subtle floating notification opt-in prompt if a message arrives before the user decided */}
      {typeof document !== 'undefined' && floatingPrompt && !open && notifyPref === 'unset' && createPortal(
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="animate-pop-in fixed bottom-16 right-4 z-50 w-[300px] rounded-2xl border p-3.5 text-xs"
          style={{ backgroundColor: panelBg, borderColor: theme.borderStrong, boxShadow: theme.shadow, color: theme.text }}
        >
          <div className="flex items-start gap-2.5">
            <span className="rounded-xl p-2" style={{ background: `${theme.accent}20`, color: theme.accent }}>
              <BellRing size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">Включить уведомления из чата?</div>
              <p className="mt-0.5 text-[11px] leading-snug" style={{ color: theme.textMuted }}>
                В чате новое сообщение. Разрешите звуковые и браузерные уведомления, чтобы не пропускать ответы друзей.
              </p>
              <div className="mt-2.5 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => { void enableNotifications(); }}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-bold"
                  style={{ background: theme.accent, color: '#08101d' }}
                >
                  Включить
                </button>
                <button
                  type="button"
                  onClick={disableNotifications}
                  className="rounded-lg border px-2.5 py-1 text-[11px]"
                  style={{ borderColor: theme.border, color: theme.textMuted }}
                >
                  Не сейчас
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Separate Floating Draggable & Resizable Chat Window */}
      {typeof document !== 'undefined' && open && createPortal(
        <aside
          data-ai-scope="chat"
          ref={chatWindowRef}
          data-testid="chat-drawer"
          onPointerDown={(e) => e.stopPropagation()}
          onPaste={(e) => {
            if ((e.target as HTMLElement | null)?.tagName === 'TEXTAREA') return;
            void handlePasteInComposer(e as unknown as React.ClipboardEvent<HTMLTextAreaElement>);
          }}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const dropped = Array.from(e.dataTransfer?.files ?? []);
            if (dropped.length) void uploadFilesToGroup(dropped);
          }}
          className="fixed z-40 flex flex-col overflow-hidden rounded-2xl border select-text"
          style={{
            left: chatRect.x,
            top: chatRect.y,
            width: chatRect.w,
            height: chatRect.h,
            backgroundColor: panelBg,
            borderColor: dragOver ? theme.accent : theme.borderStrong,
            boxShadow: theme.shadow,
            color: theme.text,
            transition: winMoving ? 'none' : 'box-shadow 150ms ease',
          }}
        >
          {/* Draggable Header */}
          <div
            data-testid="chat-drag-handle"
            onPointerDown={startWindowDrag}
            onDoubleClick={() => {
              const reset = defaultChatRect();
              setChatRect(reset);
              saveChatRect(reset);
            }}
            title="Перетащите заголовок, чтобы переместить чат (двойной клик — сбросить позицию)"
            className={`flex touch-none select-none items-center justify-between gap-2 border-b px-3.5 py-2.5 ${winMoving ? 'cursor-grabbing' : 'cursor-grab'}`}
            style={{ borderColor: theme.border, background: subtleBg }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <GripHorizontal size={14} style={{ color: theme.textMuted }} className="shrink-0 opacity-75" />
              <MessageCircle size={15} style={{ color: theme.accent }} className="shrink-0" />
              <div className="min-w-0">
                <div className="truncate text-xs font-bold">
                  {activeGroup ? `${activeGroup.emoji} ${activeGroup.title}` : 'Командный чат'}
                </div>
                {activeGroup && (
                  <div className="flex items-center gap-1.5 text-[10px]" style={{ color: theme.textMuted }}>
                    {activeGroup.isPublic ? <Globe size={10} /> : <Lock size={10} />}
                    <span>{activeGroup.isPublic ? 'Общая группа' : 'Приватная группа'} · участн.: {activeGroup.memberCount}</span>
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {boot?.profile && activeGroup && !activeGroup.isPublic && (
                <button
                  type="button"
                  onClick={() => setAddingMembersOpen((v) => !v)}
                  title="Добавить участника в группу"
                  className="rounded-lg p-1.5 transition-colors hover:bg-sky-500/15"
                  style={{ color: theme.textMuted }}
                >
                  <UserPlus size={14} />
                </button>
              )}
              {boot?.profile && activeGroup && !activeGroup.isGeneral && (
                <button
                  type="button"
                  onClick={() => { void handleDeleteGroup(activeGroup); }}
                  title="Удалить эту группу"
                  className="rounded-lg p-1.5 text-rose-400 transition-colors hover:bg-rose-500/15"
                >
                  <Trash2 size={14} />
                </button>
              )}
              {boot?.profile && (
                <button
                  type="button"
                  onClick={() => openAccount('support')}
                  title="Написать в поддержку (владельцу сервера)"
                  aria-label="Написать в поддержку"
                  className="rounded-lg p-1.5 transition-colors hover:bg-sky-500/15"
                  style={{ color: theme.textMuted }}
                >
                  <LifeBuoy size={14} />
                </button>
              )}
              {boot?.profile && (
                <button
                  type="button"
                  onClick={() => { void toggleMailNotify(); }}
                  title={boot.emailNotify
                    ? 'Письма на почту при @упоминании: включены (нажмите, чтобы выключить)'
                    : 'Письма на почту при @упоминании: выключены (нажмите, чтобы включить)'}
                  aria-label="Письма на почту при упоминании"
                  className="rounded-lg p-1.5 transition-colors hover:bg-sky-500/15"
                  style={{ color: boot.emailNotify ? theme.accent : theme.textMuted }}
                >
                  {boot.emailNotify ? <Mail size={14} /> : <MailX size={14} />}
                </button>
              )}
              <button
                type="button"
                onClick={toggleNotifications}
                title={notifyPref === 'on' ? 'Уведомления чата включены (нажмите, чтобы выключить)' : 'Включить уведомления из чата'}
                aria-label="Переключить уведомления чата"
                className="rounded-lg p-1.5 transition-colors hover:bg-sky-500/15"
                style={{ color: notifyPref === 'on' ? theme.accent : theme.textMuted }}
              >
                {notifyPref === 'on' ? <Bell size={14} /> : <BellOff size={14} />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Закрыть чат"
                className="rounded-lg p-1.5 transition-colors hover:bg-sky-500/15"
                style={{ color: theme.textMuted }}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Not signed in yet */}
          {!boot?.profile ? (
            <div className="thin-scroll flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              <div className="text-center">
                <h3 className="text-sm font-bold">Чат ТЕНТАКЛИ</h3>
                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: theme.textMuted }}>Войдите в аккаунт, чтобы общаться с командой.</p>
              </div>
              <AuthPanel accent={theme.accent} isDark={theme.isDark} inviteToken={typeof window !== 'undefined' ? new URLSearchParams(window.location.hash.slice(1)).get('invite') : null}
                onDone={() => { void loadBootstrap(); playSound('join'); }} />
            </div>
          ) : (
            <>
              {/* Notification opt-in banner inside chat (Point 9) */}
              {notifyPref === 'unset' && (
                <div className="flex items-center justify-between gap-2 border-b px-3 py-2 text-[11px]" style={{ borderColor: theme.border, background: `${theme.accent}12` }}>
                  <span className="flex items-center gap-1.5">
                    <BellRing size={13} style={{ color: theme.accent }} className="shrink-0" />
                    <span>Включить уведомления о новых сообщениях?</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => { void enableNotifications(); }}
                      className="rounded-lg px-2 py-1 text-[10px] font-bold"
                      style={{ background: theme.accent, color: '#08101d' }}
                    >
                      Включить
                    </button>
                    <button
                      type="button"
                      onClick={disableNotifications}
                      className="rounded-lg px-1.5 py-1 text-[10px] opacity-70 hover:opacity-100"
                    >
                      Скрыть
                    </button>
                  </div>
                </div>
              )}

              {/* Groups strip + "+ Группа" */}
              <div className="thin-scroll flex items-center gap-1 overflow-x-auto border-b px-2.5 py-1.5" style={{ borderColor: theme.border, background: subtleBg }}>
                {groups.map((g) => {
                  const active = g.id === activeGroupId && !creatingGroup;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setCreatingGroup(false);
                        setActiveGroupId(g.id);
                        playSound('toggle');
                      }}
                      className="flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                      style={{
                        borderColor: active ? theme.accent : theme.border,
                        background: active ? `${theme.accent}20` : 'transparent',
                        color: active ? theme.accent : theme.text,
                      }}
                    >
                      <span>{g.emoji}</span>
                      <span className="max-w-[110px] truncate">{g.title}</span>
                      {g.keyVersion > 0 && <Lock size={9} aria-label="Чат зашифрован" className="shrink-0 opacity-70" />}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-testid="chat-new-group-button"
                  onClick={() => setCreatingGroup((v) => !v)}
                  title="Создать новую группу в чате"
                  className="flex shrink-0 items-center gap-1 rounded-full border border-dashed px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-sky-500/15"
                  style={{ borderColor: theme.accent, color: theme.accent }}
                >
                  <Plus size={12} />
                  <span>Группа</span>
                </button>
              </div>

              {/* Add members popover for private groups */}
              {addingMembersOpen && activeGroup && !activeGroup.isPublic && (
                <div className="border-b p-3 text-xs space-y-2" style={{ borderColor: theme.border, background: subtleBg }}>
                  <div className="flex items-center justify-between font-semibold">
                    <span>Добавить участника в «{activeGroup.title}»</span>
                    <button type="button" onClick={() => setAddingMembersOpen(false)}><X size={13} /></button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {groupPeople.filter((p) => p.id !== boot.profile?.id).map((p) => (
                      <span key={`in-${p.id}`} className="flex items-center gap-1.5 rounded-full border bg-emerald-500/10 px-2.5 py-1 text-[11px]" style={{ borderColor: theme.border }}>
                        <Avatar id={p.id} name={p.name} color={p.color} avatar={p.avatar} size={18} />{p.name}
                        {activeGroup.createdBy === boot.profile?.id && <button type="button" aria-label={`Убрать ${p.name}`} onClick={() => { void handleRemoveMember(p, activeGroup); }}><X size={11} /></button>}
                      </span>
                    ))}
                    {people.filter((p) => p.id !== boot.profile?.id && !groupPeople.some((g) => g.id === p.id)).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => { void handleAddMember(p.id); }}
                        className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] hover:bg-sky-500/15"
                        style={{ borderColor: theme.border }}
                      >
                        <Avatar id={p.id} name={p.name} color={p.color} avatar={p.avatar} size={18} />
                        <span>{p.name}</span>
                        <Plus size={11} />
                      </button>
                    ))}
                    {people.length <= 1 && (
                      <span className="text-[11px]" style={{ color: theme.textMuted }}>
                        Когда друзья подключатся к серверу, они появятся здесь.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Create Group Form (Point 7) */}
              {creatingGroup ? (
                <form onSubmit={handleCreateGroup} className="thin-scroll flex-1 space-y-3 overflow-y-auto p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <strong className="text-sm">Новая группа в чате</strong>
                    <button type="button" onClick={() => setCreatingGroup(false)} className="opacity-70 hover:opacity-100"><X size={14} /></button>
                  </div>
                  <div>
                    <div className="mb-1.5 text-[11px]" style={{ color: theme.textMuted }}>Значок группы</div>
                    <div className="flex flex-wrap gap-1">
                      {GROUP_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => setGroupEmoji(em)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border text-base"
                          style={{
                            borderColor: groupEmoji === em ? theme.accent : theme.border,
                            background: groupEmoji === em ? `${theme.accent}22` : 'transparent',
                          }}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px]" style={{ color: theme.textMuted }}>Название группы</span>
                    <input
                      type="text"
                      required
                      autoFocus
                      maxLength={80}
                      value={groupTitle}
                      onChange={(e) => setGroupTitle(e.target.value)}
                      placeholder="Например: Геймдизайн, Арт, Код и баги…"
                      className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                      style={{ borderColor: theme.borderStrong, background: subtleBg, color: theme.text }}
                    />
                  </label>
                  <div className="space-y-1.5">
                    <span className="text-[11px]" style={{ color: theme.textMuted }}>Доступность</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setGroupPublic(true)}
                        className="flex items-center gap-1.5 rounded-xl border p-2 text-left text-[11px]"
                        style={{ borderColor: groupPublic ? theme.accent : theme.border, background: groupPublic ? `${theme.accent}16` : 'transparent' }}
                      >
                        <Globe size={14} style={{ color: theme.accent }} />
                        <span>Всем в команде</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupPublic(false)}
                        className="flex items-center gap-1.5 rounded-xl border p-2 text-left text-[11px]"
                        style={{ borderColor: !groupPublic ? theme.accent : theme.border, background: !groupPublic ? `${theme.accent}16` : 'transparent' }}
                      >
                        <Lock size={14} style={{ color: theme.accent }} />
                        <span>Выбрать людей</span>
                      </button>
                    </div>
                  </div>
                  {!groupPublic && (
                    <div className="space-y-1.5">
                      <span className="text-[11px]" style={{ color: theme.textMuted }}>Участники приватной группы</span>
                      <div className="space-y-1 rounded-xl border p-2" style={{ borderColor: theme.border }}>
                        {people.filter((p) => p.id !== boot.profile?.id).map((person) => {
                          const checked = groupMembers.includes(person.id);
                          return (
                            <label key={person.id} className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 hover:bg-sky-500/10">
                              <span className="flex items-center gap-2">
                                <Avatar id={person.id} name={person.name} color={person.color} avatar={person.avatar} size={20} />
                                <span>{person.name}</span>
                              </span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setGroupMembers((prev) =>
                                    e.target.checked ? [...prev, person.id] : prev.filter((id) => id !== person.id)
                                  )
                                }
                              />
                            </label>
                          );
                        })}
                        {people.length <= 1 && (
                          <p className="text-[11px]" style={{ color: theme.textMuted }}>
                            Других участников пока нет — вы сможете добавить их позже кнопкой в шапке группы.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setCreatingGroup(false)}
                      className="rounded-xl border px-3 py-1.5 text-xs"
                      style={{ borderColor: theme.border }}
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      disabled={loading || !groupTitle.trim()}
                      className="rounded-xl px-3.5 py-1.5 text-xs font-bold disabled:opacity-40"
                      style={{ background: theme.accent, color: '#08101d' }}
                    >
                      Создать группу
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {/* Messages Timeline */}
                  <div
                    onScroll={() => { if (reactionPopover) setReactionPopover(null); }}
                    className="thin-scroll flex-1 space-y-2.5 overflow-y-auto px-3 py-3"
                  >
                    {messages.length === 0 && (
                      <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                        <span className="mb-2 text-3xl">{activeGroup?.emoji ?? '🐙'}</span>
                        <p className="text-xs font-semibold">Пока нет сообщений</p>
                        <p className="mt-1 max-w-[240px] text-[11px] leading-relaxed" style={{ color: theme.textMuted }}>
                          Напишите сообщение, отправьте файл скрепкой или вставьте скриншот из буфера через Ctrl+V.
                        </p>
                      </div>
                    )}

                    {messages.map((msg) => {
                      const mine = msg.authorId === boot.profile?.id;
                      const reactionEntries = Object.entries(msg.reactions ?? {}).filter(([, ids]) => ids.length > 0);
                      return (
                        <div key={msg.id} className={`group relative flex gap-2 ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
                          {/* Avatar */}
                          {!mine && (
                            <Avatar id={msg.authorId} name={msg.authorName} color={msg.authorColor} avatar={peopleById.get(msg.authorId)?.avatar} size={28} className="mt-0.5 shrink-0" />
                          )}

                          <div className={`max-w-[82%] space-y-1 ${mine ? 'items-end' : 'items-start'}`}>
                            <div
                              className="relative rounded-2xl border px-3 py-2 text-xs"
                              style={{
                                backgroundColor: mine
                                  ? theme.isDark
                                    ? 'rgba(56, 189, 248, 0.16)'
                                    : 'rgba(14, 165, 233, 0.14)'
                                  : subtleBg,
                                borderColor: mine ? `${theme.accent}45` : theme.border,
                              }}
                            >
                              <div className="mb-0.5 flex items-center justify-between gap-3 text-[10px]">
                                <strong style={{ color: mine ? theme.accent : msg.authorColor }}>
                                  {mine ? 'Вы' : msg.authorName}
                                </strong>
                                <span className="flex items-center gap-1 opacity-60">
                                  {msg.text && (
                                    <button
                                      type="button"
                                      title="Скопировать текст"
                                      onClick={() => {
                                        void copyText(msg.text).then(() => {
                                          setCopiedId(msg.id);
                                          playSound('copy');
                                          setTimeout(() => setCopiedId((c) => (c === msg.id ? null : c)), 1400);
                                        });
                                      }}
                                      className="opacity-0 transition-opacity group-hover:opacity-100"
                                    >
                                      {copiedId === msg.id ? <Check size={10} /> : <Copy size={10} />}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    data-reaction-trigger="true"
                                    title="Добавить реакцию"
                                    onClick={(e) => openReactionPopover(msg.id, e.currentTarget)}
                                    className="opacity-70 transition-opacity hover:opacity-100"
                                  >
                                    <SmilePlus size={11} />
                                  </button>
                                  <span>{formatTime(msg.createdAt)}</span>
                                </span>
                              </div>

                              {msg.text && (
                                <p className="whitespace-pre-wrap break-words leading-relaxed" style={{ color: theme.text }}>
                                  <ForeignText id={`chat:${msg.id}`} text={msg.text} />
                                </p>
                              )}

                              {/* Attachments */}
                              {msg.attachments?.length > 0 && (
                                <div className="mt-1.5 space-y-1.5">
                                  {msg.attachments.map((att) =>
                                    att.kind === 'image' ? (
                                      <div key={att.id} className="overflow-hidden rounded-xl border" style={{ borderColor: theme.border }}>
                                        <button type="button" onClick={() => setLightbox(att)} className="block w-full text-left">
                                          <ChatImage att={att} className="max-h-48 w-full object-cover" />
                                        </button>
                                        <div className="flex items-center justify-between px-2 py-1 text-[10px]" style={{ color: theme.textMuted }}>
                                          <span className="truncate">{att.name}</span>
                                          <a {...downloadProps(att)} className="ml-2 shrink-0 hover:underline" style={{ color: theme.accent }}>
                                            Скачать
                                          </a>
                                        </div>
                                      </div>
                                    ) : (
                                      <a
                                        key={att.id}
                                        {...downloadProps(att)}
                                        className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5 transition-colors hover:bg-sky-500/10"
                                        style={{ borderColor: theme.border }}
                                      >
                                        <FileText size={15} style={{ color: theme.accent }} className="shrink-0" />
                                        <span className="min-w-0 flex-1">
                                          <span className="block truncate text-[11px] font-medium">{att.name}</span>
                                          <span className="block text-[10px]" style={{ color: theme.textMuted }}>{formatBytes(att.size)}</span>
                                        </span>
                                        <Download size={13} style={{ color: theme.textMuted }} />
                                      </a>
                                    )
                                  )}
                                </div>
                              )}

                              {/* Reaction picker renders as a clamped window-level overlay so it never overflows */}
                            </div>

                            {/* Existing Telegram-style reactions */}
                            {reactionEntries.length > 0 && (
                              <div className={`flex flex-wrap gap-1 ${mine ? 'justify-end' : 'justify-start'}`}>
                                {reactionEntries.map(([em, userIds]) => {
                                  const reacted = boot.profile ? userIds.includes(boot.profile.id) : false;
                                  return (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => { void handleToggleReaction(msg.id, em); }}
                                      className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors"
                                      style={{
                                        borderColor: reacted ? theme.accent : theme.border,
                                        background: reacted ? `${theme.accent}22` : subtleBg,
                                      }}
                                    >
                                      <span>{em}</span>
                                      <span className="font-mono text-[10px]">{userIds.length}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={listEndRef} />
                  </div>

                  {/* Pending Attachments Preview Strip */}
                  {pendingFiles.length > 0 && (
                    <div className="thin-scroll flex items-center gap-2 overflow-x-auto border-t px-3 py-2" style={{ borderColor: theme.border, background: subtleBg }}>
                      {pendingFiles.map((att) => (
                        <div key={att.id} className="relative flex shrink-0 items-center gap-1.5 rounded-xl border pr-6 pl-2 py-1 text-[10px]" style={{ borderColor: theme.borderStrong }}>
                          {att.kind === 'image' ? (
                            <ChatImage att={att} className="h-8 w-8 rounded-md object-cover" />
                          ) : (
                            <FileText size={14} style={{ color: theme.accent }} />
                          )}
                          <div className="max-w-[110px]">
                            <div className="truncate font-medium">{att.name}</div>
                            <div style={{ color: theme.textMuted }}>{formatBytes(att.size)}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPendingFiles((prev) => prev.filter((x) => x.id !== att.id))}
                            aria-label="Убрать вложение"
                            className="absolute right-1 top-1 rounded-full p-0.5 hover:bg-rose-500/20 text-rose-400"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {error && (
                    <div className="mx-3 mb-1.5 flex items-center justify-between rounded-xl bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-300">
                      <span className="truncate">{error}</span>
                      <button type="button" onClick={() => setError('')}><X size={12} /></button>
                    </div>
                  )}

                  {/* Quick Reaction Picker Overlay (strictly clamped inside the chat window bounds) */}
                  {reactionPopover && (
                    <div
                      ref={reactionPopoverRef}
                      data-testid="chat-reaction-popover"
                      onPointerDown={(e) => e.stopPropagation()}
                      className="animate-pop-in absolute z-40 flex max-w-[calc(100%-16px)] flex-wrap items-center justify-center gap-0.5 rounded-full border px-1.5 py-1 shadow-xl"
                      style={{
                        left: reactionPopover.left,
                        top: reactionPopover.top,
                        background: panelBg,
                        borderColor: theme.borderStrong,
                        boxShadow: theme.shadow,
                      }}
                    >
                      {QUICK_REACTIONS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => { void handleToggleReaction(reactionPopover.messageId, em); }}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-sm transition-transform hover:scale-125 hover:bg-sky-500/15"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Telegram-style Emoji Picker Popover (clamped within chat window) */}
                  {emojiOpen && (
                    <div className="pointer-events-none absolute bottom-14 left-3 right-3 z-30 flex justify-end">
                      <div className="pointer-events-auto max-w-full">
                        <TelegramEmojiPicker
                          theme={theme}
                          onSelect={(em) => insertAtCursor(em)}
                          onClose={() => setEmojiOpen(false)}
                        />
                      </div>
                    </div>
                  )}

                  {/* Composer Bar */}
                  <div className="border-t p-2.5" style={{ borderColor: theme.border }}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        const list = Array.from(e.target.files ?? []);
                        e.target.value = '';
                        if (list.length) void uploadFilesToGroup(list);
                      }}
                    />
                    <div className="flex items-end gap-1.5">
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        title="Прикрепить файл или изображение (до 10 МБ)"
                        aria-label="Прикрепить файл"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors hover:bg-sky-500/15 disabled:opacity-40"
                        style={{ borderColor: theme.border, color: theme.textMuted }}
                      >
                        {uploading ? <LoaderCircle size={14} className="animate-spin" /> : <Paperclip size={14} />}
                      </button>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => { void pasteFromClipboardButton(); }}
                        title="Вставить скриншот или текст из буфера обмена (или Ctrl+V)"
                        aria-label="Вставить из буфера обмена"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors hover:bg-sky-500/15 disabled:opacity-40"
                        style={{ borderColor: theme.border, color: theme.textMuted }}
                      >
                        <ClipboardPaste size={14} />
                      </button>

                      <textarea
                        ref={textareaRef}
                        rows={1}
                        value={draft}
                        onPaste={(e) => { void handlePasteInComposer(e); }}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSend();
                          }
                        }}
                        placeholder="Сообщение, скриншот (Ctrl+V)…"
                        className="thin-scroll max-h-28 min-h-[32px] flex-1 resize-none rounded-xl border px-2.5 py-1.5 text-xs leading-snug outline-none"
                        style={{ borderColor: theme.border, background: subtleBg, color: theme.text }}
                      />

                      <button
                        type="button"
                        onClick={() => setEmojiOpen((v) => !v)}
                        title="Эмодзи"
                        aria-label="Открыть эмодзи"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors hover:bg-sky-500/15"
                        style={{
                          borderColor: emojiOpen ? theme.accent : theme.border,
                          color: emojiOpen ? theme.accent : theme.textMuted,
                        }}
                      >
                        <Smile size={15} />
                      </button>

                      <button
                        type="button"
                        disabled={sending || uploading || (!draft.trim() && pendingFiles.length === 0)}
                        onClick={() => { void handleSend(); }}
                        title="Отправить (Enter)"
                        aria-label="Отправить сообщение"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-opacity disabled:opacity-35"
                        style={{ background: theme.accent, color: '#08101d' }}
                      >
                        <Send size={14} />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
          {/* Bottom-right Resize Handle */}
          <div
            data-testid="chat-resize-handle"
            onPointerDown={startWindowResize}
            title="Потяните, чтобы изменить размер окна чата"
            className="absolute bottom-0 right-0 z-50 h-4 w-4 cursor-nwse-resize touch-none select-none"
            style={{
              background: `linear-gradient(135deg, transparent 50%, ${theme.borderStrong} 50%, ${theme.borderStrong} 65%, transparent 65%, transparent 80%, ${theme.accent} 80%)`,
              borderBottomRightRadius: '1rem',
              opacity: 0.7,
            }}
          />
        </aside>,
        document.body
      )}

      {/* Fullscreen Lightbox for Chat Images / Screenshots */}
      {typeof document !== 'undefined' && lightbox && createPortal(
        <div
          onClick={() => setLightbox(null)}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="relative max-h-[90vh] max-w-[90vw]" onClick={(e) => e.stopPropagation()}>
            <ChatImage att={lightbox} className="max-h-[82vh] max-w-[88vw] rounded-2xl object-contain shadow-2xl" />
            <div className="mt-2 flex items-center justify-between text-xs text-slate-200">
              <span className="truncate">{lightbox.name}</span>
              <div className="flex items-center gap-2">
                <a {...downloadProps(lightbox)} className="flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 hover:bg-white/25">
                  <Download size={13} /> Скачать
                </a>
                <button type="button" onClick={() => setLightbox(null)} className="rounded-lg bg-white/15 px-2.5 py-1 hover:bg-white/25">
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
