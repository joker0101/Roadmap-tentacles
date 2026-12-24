'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize, Minimize,   ArrowRight,
  CalendarDays,
  LayoutTemplate,
  FolderOpen,
  LoaderCircle,
  Lock,
  Monitor,
  PencilLine,
  Plus,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { BRANCH_COLORS, MindMapDoc, ThemeDef } from '../types/mindmap';
import {
  PresetId,
  ROADMAP_PRESETS,
  RoadmapPreset,
  countPresetTasks,
} from '../data/buildMindMaps';
import { CalendarView, type CalendarSource } from './CalendarView';
import { TemplateDialog } from './TemplateDialog';
import type { TemplateId } from '../data/mapTemplates';
import { TentaclesLogo } from './EuropaLogo';
import { playSound } from '../utils/sound';
import { mapBadge } from '@/collab/map-status';
import { claimInviteKey } from '@/collab/client/invite-key';
import { api, sendJson } from '@/collab/client/api';
import type { Directory, InviteRole, Project, ProjectSummary } from '@/collab/protocol';
import { AuthPanel } from '@/collab/client/AuthPanel';
import { AccountChip } from '@/collab/client/AccountChip';
import { askRename } from '@/collab/client/Confirm';
import { useKeyInfo } from '@/collab/client/EncryptionTab';
import { APP_VERSION } from '@/collab/app-version';

/** Имена узлов карты, которой нет на устройстве: расшифровываются здесь же, если ключ открыт. */
const namesOf = (id: string) => api<Project>(`projects/${id}`).then((p) => ({ id, title: p.document.title, nodes: p.document.nodes }));

interface StartScreenProps {
  theme: ThemeDef;
  localMaps: MindMapDoc[];
  sharedProjects: ProjectSummary[];
  inviteToken: string | null;
  onSelectPreset: (presetId: PresetId) => void;
  onCreateBlank: (title: string) => void;
  onCreateTemplate: (id: TemplateId, title: string, dates: boolean) => void;
  onOpenLocalMap: (mapId: string) => void;
  onDeleteLocalMap: (mapId: string) => void;
  onOpenSharedProject: (projectId: string) => void;
  onDeleteSharedProject: (project: ProjectSummary) => void;
  onImportJson: () => void;
  onRefreshDirectory: () => Promise<void>;
  onClearInviteHash: () => void;
  signedIn: boolean;
  onSaveFile: () => void;
  onOpenNode: (mapId: string, nodeId: string) => void;
}

interface Pt { x: number; y: number }
interface Geometry {
  w: number;
  h: number;
  headBottom: number;
  headLeft: number;
  headWidth: number;
  plusCenter: Pt | null;
  /** Настоящий центр кружка «+» (для присоединения нижних тентаклей). */
  plusCore: Pt | null;
  plusRadius: number;
  userBridges: Array<{ x0: number; y0: number; x1: number; y1: number; color: string }>;
  /** Начало каждой строки созданных карт: к ней прикрепляется отдельное щупальце. */
  userRowStarts: Pt[];
  row1Left: Pt | null;
  row1Bridge: { x0: number; y0: number; x1: number; y1: number } | null;
  row2Left: Pt | null;
  row2Bridge: { x0: number; y0: number; x1: number; y1: number } | null;
  openBtnLeft: Pt | null;
}

/**
 * Построение плавного сужающегося L-образного щупальца (выходит вертикально вниз из головы,
 * плавно заворачивает вправо и приходит горизонтально в карточку), с живой волной `phase`.
 */
function buildHeroTentaclePath(
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  r0: number,
  r1: number,
  phase: number,
  amp: number
): string {
  const dy = Math.max(24, ey - sy);
  const dx = Math.max(24, ex - sx);
  const radius = Math.min(72, dy * 0.62, dx * 0.52);
  const k = 0.55228475;

  // Segments: vertical stem down -> smooth 90° arc -> horizontal reach into card
  const c1: [Pt, Pt, Pt, Pt] = [
    { x: sx, y: sy },
    { x: sx, y: sy + (dy - radius) / 3 },
    { x: sx, y: sy + ((dy - radius) * 2) / 3 },
    { x: sx, y: ey - radius },
  ];
  const c2: [Pt, Pt, Pt, Pt] = [
    { x: sx, y: ey - radius },
    { x: sx, y: ey - radius * (1 - k) },
    { x: sx + radius * (1 - k), y: ey },
    { x: sx + radius, y: ey },
  ];
  const c3: [Pt, Pt, Pt, Pt] = [
    { x: sx + radius, y: ey },
    { x: sx + radius + (dx - radius) / 3, y: ey },
    { x: sx + radius + ((dx - radius) * 2) / 3, y: ey },
    { x: ex, y: ey },
  ];

  const evalCubic = (seg: [Pt, Pt, Pt, Pt], t: number): Pt => {
    const u = 1 - t;
    return {
      x: u * u * u * seg[0].x + 3 * u * u * t * seg[1].x + 3 * u * t * t * seg[2].x + t * t * t * seg[3].x,
      y: u * u * u * seg[0].y + 3 * u * u * t * seg[1].y + 3 * u * t * t * seg[2].y + t * t * t * seg[3].y,
    };
  };

  const pts: Pt[] = [];
  const segs: Array<{ seg: [Pt, Pt, Pt, Pt]; steps: number }> = [
    { seg: c1, steps: Math.max(6, Math.round((dy - radius) / 22)) },
    { seg: c2, steps: 10 },
    { seg: c3, steps: Math.max(6, Math.round((dx - radius) / 22)) },
  ];
  for (const { seg, steps } of segs) {
    for (let i = pts.length ? 1 : 0; i <= steps; i++) {
      pts.push(evalCubic(seg, i / steps));
    }
  }

  // Arc length parameterisation
  const arc: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    arc.push(arc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const total = arc[arc.length - 1] || 1;

  // Keep wave proportional to tentacle length so shorter tentacles stay silk-smooth
  const safeAmp = Math.min(amp, total * 0.018);
  const displaced: Pt[] = pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tl = Math.hypot(tx, ty) || 1;
    const nx = -ty / tl;
    const ny = tx / tl;
    const t = arc[i] / total;
    const env = Math.sin(Math.PI * t) ** 2;
    const offset = safeAmp * env * Math.sin(2.1 * Math.PI * t - phase);
    return { x: p.x + nx * offset, y: p.y + ny * offset };
  });

  // Tapered ribbon outline
  const leftEdge: Pt[] = [];
  const rightEdge: Pt[] = [];
  for (let i = 0; i < displaced.length; i++) {
    const prev = displaced[Math.max(0, i - 1)];
    const next = displaced[Math.min(displaced.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tl = Math.hypot(tx, ty) || 1;
    const nx = -ty / tl;
    const ny = tx / tl;
    const t = arc[i] / total;
    const easeT = t * t * (3 - 2 * t);
    const r = r0 + (r1 - r0) * easeT;
    leftEdge.push({ x: displaced[i].x + nx * r, y: displaced[i].y + ny * r });
    rightEdge.push({ x: displaced[i].x - nx * r, y: displaced[i].y - ny * r });
  }

  const fmt = (p: Pt) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  const dLeft = leftEdge.map((p, i) => `${i === 0 ? 'M' : 'L'} ${fmt(p)}`).join(' ');
  const dRight = rightEdge.reverse().map((p) => `L ${fmt(p)}`).join(' ');
  return `${dLeft} ${dRight} Z`;
}

/** Плавная органическая перепонка-мостик между двумя соседними карточками (как на эскизе). */
function buildBridgePath(x0: number, y0: number, x1: number, y1: number, spread: number, waist: number, sway: number): string {
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2 + sway;
  return [
    `M ${x0.toFixed(1)} ${(y0 - spread).toFixed(1)}`,
    `C ${(x0 + (mx - x0) * 0.65).toFixed(1)} ${(y0 - waist).toFixed(1)}, ${(mx - (mx - x0) * 0.35).toFixed(1)} ${(my - waist).toFixed(1)}, ${mx.toFixed(1)} ${(my - waist).toFixed(1)}`,
    `C ${(mx + (x1 - mx) * 0.35).toFixed(1)} ${(my - waist).toFixed(1)}, ${(x1 - (x1 - mx) * 0.65).toFixed(1)} ${(y1 - waist).toFixed(1)}, ${x1.toFixed(1)} ${(y1 - spread).toFixed(1)}`,
    `L ${x1.toFixed(1)} ${(y1 + spread).toFixed(1)}`,
    `C ${(x1 - (x1 - mx) * 0.65).toFixed(1)} ${(y1 + waist).toFixed(1)}, ${(mx + (x1 - mx) * 0.35).toFixed(1)} ${(my + waist).toFixed(1)}, ${mx.toFixed(1)} ${(my + waist).toFixed(1)}`,
    `C ${(mx - (mx - x0) * 0.35).toFixed(1)} ${(my + waist).toFixed(1)}, ${(x0 + (mx - x0) * 0.65).toFixed(1)} ${(y0 + waist).toFixed(1)}, ${x0.toFixed(1)} ${(y0 + spread).toFixed(1)}`,
    'Z',
  ].join(' ');
}

/** Векторная миниатюра пресета в стиле холста ТЕНТАКЛИ. */
function PresetMiniature({ preset }: { preset: RoadmapPreset }) {
  const right = preset.branches.filter((b) => b.side === 'right');
  const left = preset.branches.filter((b) => b.side === 'left');
  const yPos = (idx: number, total: number) => (total <= 1 ? 42 : 42 - 24 + (idx / (total - 1)) * 48);

  return (
    <div
      className="relative h-[68px] w-full overflow-hidden rounded-xl border"
      style={{
        backgroundColor: '#08101c',
        borderColor: 'rgba(148, 184, 218, 0.14)',
        backgroundImage: `radial-gradient(ellipse 70% 70% at 50% 50%, ${preset.accent}18, transparent 72%)`,
      }}
    >
      <svg viewBox="0 0 260 84" width="100%" height="100%" aria-hidden="true" className="block">
        <defs>
          <pattern id={`dots-${preset.id}`} width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.7" fill="rgba(148,184,218,0.16)" />
          </pattern>
        </defs>
        <rect width="260" height="84" fill={`url(#dots-${preset.id})`} />
        {right.map((b, idx) => {
          const y = yPos(idx, right.length);
          const hex = BRANCH_COLORS[b.color]?.lineDark ?? '#22d3ee';
          const barW = 34 + ((idx * 11) % 16);
          return (
            <g key={`r-${b.label}`}>
              <path d={`M 148 42 C 166 42, 168 ${y}, 186 ${y}`} fill="none" stroke={hex} strokeWidth="2" strokeLinecap="round" />
              <line x1="186" y1={y} x2={186 + barW} y2={y} stroke={hex} strokeWidth="1.9" strokeLinecap="round" />
              <rect x="188" y={y - 6.5} width={barW - 5} height="3.6" rx="1.8" fill={hex} fillOpacity="0.28" />
              <path d={`M ${186 + barW} ${y} C ${193 + barW} ${y}, ${194 + barW} ${y - 4.5}, ${202 + barW} ${y - 4.5}`} fill="none" stroke={hex} strokeOpacity="0.65" strokeWidth="1.15" strokeLinecap="round" />
              <path d={`M ${186 + barW} ${y} C ${193 + barW} ${y}, ${194 + barW} ${y + 4.5}, ${202 + barW} ${y + 4.5}`} fill="none" stroke={hex} strokeOpacity="0.65" strokeWidth="1.15" strokeLinecap="round" />
            </g>
          );
        })}
        {left.map((b, idx) => {
          const y = yPos(idx, left.length);
          const hex = BRANCH_COLORS[b.color]?.lineDark ?? '#a78bfa';
          const barW = 34 + ((idx * 13) % 15);
          return (
            <g key={`l-${b.label}`}>
              <path d={`M 112 42 C 94 42, 92 ${y}, 74 ${y}`} fill="none" stroke={hex} strokeWidth="2" strokeLinecap="round" />
              <line x1={74 - barW} y1={y} x2="74" y2={y} stroke={hex} strokeWidth="1.9" strokeLinecap="round" />
              <rect x={78 - barW} y={y - 6.5} width={barW - 5} height="3.6" rx="1.8" fill={hex} fillOpacity="0.28" />
              <path d={`M ${74 - barW} ${y} C ${67 - barW} ${y}, ${66 - barW} ${y - 4.5}, ${58 - barW} ${y - 4.5}`} fill="none" stroke={hex} strokeOpacity="0.65" strokeWidth="1.15" strokeLinecap="round" />
              <path d={`M ${74 - barW} ${y} C ${67 - barW} ${y}, ${66 - barW} ${y + 4.5}, ${58 - barW} ${y + 4.5}`} fill="none" stroke={hex} strokeOpacity="0.65" strokeWidth="1.15" strokeLinecap="round" />
            </g>
          );
        })}
        <rect x="108" y="30" width="44" height="24" rx="8" fill="#102236" stroke={preset.accent} strokeOpacity="0.78" strokeWidth="1.3" />
        <circle cx="118" cy="42" r="4" fill={preset.accent} fillOpacity="0.28" />
        <circle cx="118" cy="42" r="1.8" fill={preset.accent} />
        <rect x="125" y="38.5" width="20" height="3" rx="1.5" fill="#e6eff8" fillOpacity="0.85" />
        <rect x="125" y="44" width="13" height="2.2" rx="1.1" fill={preset.accent} fillOpacity="0.65" />
      </svg>
    </div>
  );
}

/** Миниатюра реальной пользовательской / общей карты на верхнем щупальце. */
function UserMapMiniature({ map, accent }: { map?: MindMapDoc; accent: string }) {
  const branches = map
    ? (map.nodes[map.rootId]?.children ?? []).slice(0, 6).map((id, i) => ({
        side: map.nodes[id]?.side ?? (i % 2 === 0 ? 'right' : 'left'),
        color: BRANCH_COLORS[map.nodes[id]?.color ?? (i % 2 === 0 ? 'cyan' : 'violet')]?.lineDark ?? accent,
      }))
    : [
        { side: 'right', color: '#22d3ee' },
        { side: 'right', color: '#818cf8' },
        { side: 'left', color: '#e879f9' },
        { side: 'left', color: '#34d399' },
      ];
  const right = branches.filter((b) => b.side === 'right');
  const left = branches.filter((b) => b.side === 'left');
  const yPos = (i: number, n: number) => (n <= 1 ? 26 : 26 - 14 + (i / (n - 1)) * 28);

  return (
    <div
      className="h-[52px] w-full overflow-hidden rounded-lg border"
      style={{
        backgroundColor: '#08101c',
        borderColor: 'rgba(148, 184, 218, 0.14)',
        backgroundImage: `radial-gradient(ellipse 65% 70% at 50% 50%, ${accent}20, transparent 70%)`,
      }}
    >
      <svg viewBox="0 0 180 52" width="100%" height="100%" aria-hidden="true" className="block">
        {right.map((b, i) => {
          const y = yPos(i, right.length);
          return (
            <g key={`ur-${i}`}>
              <path d={`M 105 26 C 118 26, 120 ${y}, 134 ${y}`} fill="none" stroke={b.color} strokeWidth="1.9" strokeLinecap="round" />
              <line x1="134" y1={y} x2="162" y2={y} stroke={b.color} strokeWidth="1.7" strokeLinecap="round" />
            </g>
          );
        })}
        {left.map((b, i) => {
          const y = yPos(i, left.length);
          return (
            <g key={`ul-${i}`}>
              <path d={`M 75 26 C 62 26, 60 ${y}, 46 ${y}`} fill="none" stroke={b.color} strokeWidth="1.9" strokeLinecap="round" />
              <line x1="18" y1={y} x2="46" y2={y} stroke={b.color} strokeWidth="1.7" strokeLinecap="round" />
            </g>
          );
        })}
        <rect x="72" y="17" width="36" height="18" rx="6" fill="#102236" stroke={accent} strokeOpacity="0.8" strokeWidth="1.2" />
        <circle cx="80" cy="26" r="2.6" fill={accent} />
        <rect x="86" y="24" width="16" height="3.2" rx="1.6" fill="#e6eff8" fillOpacity="0.85" />
      </svg>
    </div>
  );
}

const AndroidIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M6 18c0 .55.45 1 1 1h1v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V19h2v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V19h1c.55 0 1-.45 1-1V8H6v10ZM3.5 8C2.67 8 2 8.67 2 9.5v7c0 .83.67 1.5 1.5 1.5S5 17.33 5 16.5v-7C5 8.67 4.33 8 3.5 8Zm17 0c-.83 0-1.5.67-1.5 1.5v7c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5v-7c0-.83-.67-1.5-1.5-1.5Zm-4.97-5.84 1.3-1.3c.2-.2.2-.51 0-.71-.2-.2-.51-.2-.71 0l-1.48 1.48A5.84 5.84 0 0 0 12 1c-.96 0-1.86.23-2.66.63L7.85.15c-.2-.2-.51-.2-.71 0-.2.2-.2.51 0 .71l1.31 1.31A5.983 5.983 0 0 0 6 7h12c0-1.99-.97-3.75-2.47-4.84ZM10 5H9V4h1v1Zm5 0h-1V4h1v1Z" />
  </svg>
);

const AppleIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C3.31 15.8 3.95 8.79 8.86 8.53c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.34 4.86ZM12.03 8.3c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25Z" />
  </svg>
);

export function StartScreen({
  localMaps,
  sharedProjects,
  inviteToken,
  onSelectPreset,
  onCreateBlank,
  onOpenLocalMap,
  onDeleteLocalMap,
  onOpenSharedProject,
  onDeleteSharedProject,
  onImportJson,
  onRefreshDirectory,
  onClearInviteHash,
  signedIn,
  onSaveFile,
  onOpenNode,
  onCreateTemplate,
}: StartScreenProps) {
  // Замок — только когда зашифрован весь сервер, иначе он обещает больше, чем есть.
  const { serverEncrypted } = useKeyInfo();
  const stageRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const plusMagnetRef = useRef<HTMLSpanElement>(null);
  const userCardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const presetRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const openBtnRef = useRef<HTMLButtonElement>(null);

  const [geo, setGeo] = useState<Geometry | null>(null);
  const [phase, setPhase] = useState(0);
  const [hoveredBranch, setHoveredBranch] = useState<number | null>(null);

  // Create custom map modal (triggered by "+" on Tentacle 1)
  const [createOpen, setCreateOpen] = useState(false);
  const [calendar, setCalendar] = useState<CalendarSource[] | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  useEffect(() => { const open = (e: Event) => { if ((e as CustomEvent<string>).detail === 'template') setTemplateOpen(true); else setCreateOpen(true); }; window.addEventListener('tentacles:new-map', open); return () => window.removeEventListener('tentacles:new-map', open); }, []);
  const closeTemplate = useCallback(() => setTemplateOpen(false), []);
  const closeCalendar = useCallback(() => setCalendar(null), []);
  const [customTitle, setCustomTitle] = useState('');

  // Invite acceptance modal when a friend opens #invite=... link
  const [inviteInfo, setInviteInfo] = useState<{ title: string; role: InviteRole } | null>(null);
  const [inviteError, setInviteError] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [joining, setJoining] = useState(false);
  const [justJoinedId, setJustJoinedId] = useState<string | null>(null);
  const [inviteMe, setInviteMe] = useState<string | null>(null);
  useEffect(() => {
    if (!inviteToken) return;
    let alive = true;
    void api<Directory>('directory').then((d) => { if (alive) setInviteMe(d.profile?.name ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [inviteToken]);

  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }, []);

  // Merge cards for Tentacle 1: shared projects (ОБЩАЯ КАРТА) + local-only maps (СВОЯ КАРТА)
  const sharedIds = new Set(sharedProjects.map((p) => p.id));
  const ownOnlyMaps = localMaps.filter((m) => !sharedIds.has(m.id));
  type TopCard =
    | { kind: 'local'; id: string; title: string; map: MindMapDoc; tasks: number }
    | { kind: 'shared'; id: string; title: string; project: ProjectSummary; map?: MindMapDoc };

  const topCards: TopCard[] = [
    ...ownOnlyMaps.map((map) => ({
      kind: 'local' as const,
      id: map.id,
      title: map.title,
      map,
      tasks: Math.max(0, Object.keys(map.nodes).length - 1),
    })),
    ...sharedProjects.map((project) => ({
      kind: 'shared' as const,
      id: project.id,
      // Правка с этого устройства может быть новее списка: показываем то же, что в редакторе.
      title: ((map) => (map && Date.parse(map.updatedAt) > Date.parse(project.updatedAt) ? map.title : project.title))(localMaps.find((m) => m.id === project.id)),
      project,
      map: localMaps.find((m) => m.id === project.id),
    })),
  ];

  // Карточки созданных карт делим на ровные ряды по 4.
  const cardRows: TopCard[][] = Array.from(
    { length: Math.max(1, Math.ceil(topCards.length / 4)) },
    (_, rowIndex) => topCards.slice(rowIndex * 4, rowIndex * 4 + 4)
  );

  const renderTopCard = (card: TopCard, idx: number) => {
    const badge = mapBadge(card.kind === 'shared' ? card.project : null);
    const isGroup = badge === 'ОБЩАЯ';
    // Card type, not the member count, determines open/delete behaviour.
    // Otherwise an owner-only server map is incorrectly treated as a local map.
    const isSharedProject = card.kind === 'shared';
    const accent = isGroup && card.kind === 'shared' ? card.project.color || '#818cf8' : '#22d3ee';
    const highlighted = justJoinedId === card.id;
    return (
      <div
        key={`${card.kind}-${card.id}`}
        ref={(el) => { userCardRefs.current[idx] = el; }}
        data-testid={isSharedProject ? `shared-map-card-${card.id}` : `own-map-card-${card.id}`}
        className={`group relative w-full min-w-0 rounded-2xl border p-2.5 backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 ${
          highlighted ? 'ring-2 ring-emerald-400/80' : ''
        }`}
        style={{
          backgroundColor: 'rgba(15, 28, 46, 0.92)',
          borderColor: isGroup ? 'rgba(129, 140, 248, 0.45)' : 'rgba(56, 189, 248, 0.38)',
          boxShadow: '0 12px 30px rgba(2, 8, 20, 0.45)',
        }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (isSharedProject) onDeleteSharedProject(card.project);
            else onDeleteLocalMap(card.id);
          }}
          title={isGroup ? 'Удалить общую карту' : 'Удалить свою карту'}
          aria-label={`Удалить карту ${card.title}`}
          className="absolute -right-2 -top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-slate-600 bg-[#0d1828] text-slate-300 shadow-md transition-colors hover:border-rose-400 hover:bg-rose-500/20 hover:text-rose-300"
        >
          <X size={12} />
        </button>
        {(card.kind === 'local' || card.project.role !== 'viewer') && <button type="button" title="Переименовать" aria-label={`Переименовать карту ${card.title}`} onClick={() => { void askRename(card.id, card.title); }}
          className="absolute -right-2 bottom-3 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-slate-600 bg-[#0d1828] text-slate-300 shadow-md transition-colors hover:border-indigo-400 hover:text-indigo-200"><PencilLine size={11} /></button>}

        <button
          type="button"
          onClick={() => {
            if (isSharedProject) onOpenSharedProject(card.id);
            else onOpenLocalMap(card.id);
          }}
          className="block w-full text-left"
        >
          <div className="mb-1.5 flex items-center justify-between gap-1">
            <span
              className="rounded-md px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider"
              style={{
                backgroundColor: isGroup ? 'rgba(129, 140, 248, 0.18)' : 'rgba(34, 211, 238, 0.16)',
                color: isGroup ? '#c7d2fe' : '#67e8f9',
              }}
            >
              {badge} КАРТА{card.kind === 'shared' && serverEncrypted && (card.project.keyVersion ?? 0) > 0 && <Lock size={9} role="img" aria-label="Карта зашифрована" className="ml-1 inline align-[-1px]" />}
            </span>
            <ArrowRight size={12} className="text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-300" />
          </div>

          <UserMapMiniature map={card.map} accent={accent} />

          <div className="mt-2 truncate text-xs font-semibold text-slate-100" title={card.title}>
            {card.title}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
            {card.kind === 'shared'
              ? isGroup ? `Участников: ${card.project.memberCount ?? 1}${card.project.role === 'owner' ? ' · ваша' : ''}` : `${card.map ? `Узлов: ${Math.max(0, Object.keys(card.map.nodes).length - 1)} · ` : ''}на сервере`
              : `Узлов: ${card.tasks} · на устройстве`}
          </div>
        </button>
      </div>
    );
  };

  // Preview invitation when friend arrives with #invite=...
  useEffect(() => {
    if (!inviteToken) {
      setInviteInfo(null);
      setInviteError('');
      return;
    }
    let alive = true;
    setInviteLoading(true);
    setInviteError('');
    void api<{ title: string; role: InviteRole }>('invite-preview', sendJson('POST', { token: inviteToken }))
      .then((info) => {
        if (alive) setInviteInfo(info);
      })
      .catch((e) => {
        if (alive) setInviteError(e instanceof Error ? e.message : 'Ссылка приглашения недействительна или устарела.');
      })
      .finally(() => {
        if (alive) setInviteLoading(false);
      });
    return () => { alive = false; };
  }, [inviteToken]);

  const handleJoinInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken || joining) return;
    setJoining(true);
    setInviteError('');
    try {
      const res = await api<Directory & { projectId: string }>(
        'join',
        sendJson('POST', { token: inviteToken, name: guestName.trim() || 'Участник' })
      );
      await claimInviteKey();
      playSound('join');
      onClearInviteHash();
      setInviteInfo(null);
      setJustJoinedId(res.projectId);
      await onRefreshDirectory();
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Не удалось присоединиться к карте.');
    } finally {
      setJoining(false);
    }
  };

  // Measure DOM boxes so the SVG tentacles attach seamlessly to every card
  const measure = useCallback(() => {
    const stage = stageRef.current;
    const head = headRef.current;
    if (!stage || !head) return;
    const sr = stage.getBoundingClientRect();
    const hr = head.getBoundingClientRect();
    const rel = (r: DOMRect) => ({
      left: r.left - sr.left,
      right: r.right - sr.left,
      top: r.top - sr.top,
      bottom: r.bottom - sr.top,
      cx: r.left - sr.left + r.width / 2,
      cy: r.top - sr.top + r.height / 2,
      w: r.width,
      h: r.height,
    });

    const hb = rel(hr);
    const pr = plusRef.current ? rel(plusRef.current.getBoundingClientRect()) : null;
    const p0 = presetRefs.current[0] ? rel(presetRefs.current[0].getBoundingClientRect()) : null;
    const p1 = presetRefs.current[1] ? rel(presetRefs.current[1].getBoundingClientRect()) : null;
    const p2 = presetRefs.current[2] ? rel(presetRefs.current[2].getBoundingClientRect()) : null;
    const p3 = presetRefs.current[3] ? rel(presetRefs.current[3].getBoundingClientRect()) : null;
    const ob = openBtnRef.current ? rel(openBtnRef.current.getBoundingClientRect()) : null;

    const userBridges: Geometry['userBridges'] = [];
    const userRowStarts: Pt[] = [];
    if (topCards.length > 0) {
      let prevRight = pr ? pr.right - 2 : null;
      let prevCy = pr ? pr.cy : null;
      let rowCy: number | null = null;
      topCards.forEach((card, i) => {
        const el = userCardRefs.current[i];
        if (!el) return;
        const cr = rel(el.getBoundingClientRect());
        const isNewRow = rowCy === null || Math.abs(cr.cy - rowCy) >= 40;
        if (isNewRow) {
          rowCy = cr.cy;
          userRowStarts.push({ x: cr.left + 2, y: cr.cy });
          // The first row is already connected through the «+» button.
          prevRight = pr && userRowStarts.length === 1 ? pr.right - 2 : null;
          prevCy = pr && userRowStarts.length === 1 ? pr.cy : null;
        }
        // Only draw a horizontal bridge when the card is on the same row.
        if (prevRight !== null && prevCy !== null && Math.abs(cr.cy - prevCy) < 40 && cr.left > prevRight - 4) {
          userBridges.push({
            x0: prevRight,
            y0: prevCy,
            x1: cr.left + 2,
            y1: cr.cy,
            color: mapBadge(card.kind === 'shared' ? card.project : null) === 'ОБЩАЯ' ? '#818cf8' : '#22d3ee',
          });
        }
        prevRight = cr.right - 2;
        prevCy = cr.cy;
      });
    }

    setGeo({
      w: sr.width,
      h: sr.height,
      headBottom: hb.bottom - 4,
      headLeft: hb.left,
      headWidth: hb.w,
      plusCenter: pr ? { x: pr.left + 2, y: pr.cy } : null,
      plusCore: pr ? { x: pr.cx, y: pr.cy } : null,
      plusRadius: pr ? pr.w / 2 : 24,
      userBridges,
      userRowStarts,
      row1Left: p0 ? { x: p0.left + 2, y: p0.cy } : null,
      row1Bridge: p0 && p1 && Math.abs(p0.cy - p1.cy) < 40 ? { x0: p0.right - 2, y0: p0.cy, x1: p1.left + 2, y1: p1.cy } : null,
      row2Left: p2 ? { x: p2.left + 2, y: p2.cy } : null,
      row2Bridge: p2 && p3 && Math.abs(p2.cy - p3.cy) < 40 ? { x0: p2.right - 2, y0: p2.cy, x1: p3.left + 2, y1: p3.cy } : null,
      openBtnLeft: ob ? { x: ob.left + 4, y: ob.cy } : null,
    });
  }, [topCards.length]);

  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (stageRef.current) ro.observe(stageRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  // Smooth living octopus tentacle animation on desktop (respects reduced motion & touch)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    if (reduced || coarse) return;
    let raf = 0;
    const started = performance.now();
    const tick = (now: number) => {
      if (!document.hidden) {
        setPhase(((now - started) / 1000) * 1.45);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Вариант А: кружок остаётся на месте. Сам крестик плавно следует за курсором, как в варианте Б.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarse = window.matchMedia('(pointer: coarse)');
    const target = { x: 0, y: 0 };
    const current = { x: 0, y: 0 };
    const velocity = { x: 0, y: 0 };
    let raf = 0;
    let previousTime = 0;

    const paint = () => {
      const glyph = plusMagnetRef.current;
      if (glyph) {
        glyph.style.transform = `translate3d(${current.x.toFixed(3)}px, ${current.y.toFixed(3)}px, 0)`;
      }
    };

    const tick = (time: number) => {
      raf = 0;
      const dt = previousTime ? Math.min((time - previousTime) / 1000, 0.1) : 1 / 60;
      previousTime = time;
      // Точное критическое затухание: одинаковая плавность при 30, 60 и 144 Гц.
      const omega = 12;
      const decay = Math.exp(-omega * dt);
      for (const axis of ['x', 'y'] as const) {
        const displacement = current[axis] - target[axis];
        const term = velocity[axis] + omega * displacement;
        current[axis] = target[axis] + (displacement + term * dt) * decay;
        velocity[axis] = (velocity[axis] - omega * term * dt) * decay;
        if (Math.abs(target[axis] - current[axis]) < 0.005 && Math.abs(velocity[axis]) < 0.01) {
          current[axis] = target[axis];
          velocity[axis] = 0;
        }
      }
      const distance = Math.hypot(current.x, current.y);
      if (distance > 5) {
        current.x *= 5 / distance;
        current.y *= 5 / distance;
      }
      paint();
      if (current.x !== target.x || current.y !== target.y) raf = requestAnimationFrame(tick);
      else previousTime = 0;
    };

    const wake = () => {
      if (!raf && !motion.matches && !coarse.matches) raf = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      const btn = plusRef.current;
      if (!btn || motion.matches || coarse.matches || e.pointerType === 'touch') return;
      const r = btn.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const dist = Math.hypot(dx, dy);
      const reach = Math.min(1, dist / 260) * 5;
      target.x = dist ? (dx / dist) * reach : 0;
      target.y = dist ? (dy / dist) * reach : 0;
      wake();
    };

    const reset = () => {
      target.x = 0;
      target.y = 0;
      if (motion.matches || coarse.matches) {
        current.x = current.y = velocity.x = velocity.y = 0;
        paint();
      } else wake();
    };

    const onVisibility = () => { if (document.hidden) reset(); };
    const onPointerOut = (e: PointerEvent) => { if (!e.relatedTarget) reset(); };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerout', onPointerOut);
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', onVisibility);
    motion.addEventListener('change', reset);
    coarse.addEventListener('change', reset);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerout', onPointerOut);
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', onVisibility);
      motion.removeEventListener('change', reset);
      coarse.removeEventListener('change', reset);
      cancelAnimationFrame(raf);
    };
  }, []);

  // Close create modal on Escape
  useEffect(() => {
    if (!createOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCreateOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [createOpen]);

  /** Сроки всех карт. Карты, которых нет на устройстве, сервер отдаёт только датами и статусами. */
  const openCalendar = async () => {
    const shared = new Map(sharedProjects.map((p) => [p.id, p.title]));
    const own: CalendarSource[] = localMaps.map((m) => ({ id: m.id, title: shared.get(m.id) ?? m.title, nodes: m.nodes }));
    setCalendar(own);
    const rest = await api<{ maps: { id: string; nodes: CalendarSource['nodes'] }[] }>('calendar').catch(() => ({ maps: [] }));
    const have = new Set(own.map((m) => m.id));
    setCalendar((c) => c && [...own, ...rest.maps.filter((m) => !have.has(m.id)).map((m) => ({ ...m, title: shared.get(m.id) ?? 'Карта' }))]);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = customTitle.trim() || 'Новая карта';
    setCreateOpen(false);
    setCustomTitle('');
    onCreateBlank(title);
  };

  // Anchor X offsets along the bottom of the ТЕНТАКЛИ head capsule (4 tentacles: left-to-right)
  const stemX = (idx: number) => {
    if (!geo) return 0;
    const fractions = [0.22, 0.41, 0.57, 0.73];
    return geo.headLeft + geo.headWidth * fractions[idx];
  };

  return (
    <main
      data-testid="start-screen"
      className="thin-scroll relative h-screen w-screen overflow-y-auto overflow-x-hidden select-none"
      style={{
        backgroundColor: '#09111d',
        backgroundImage:
          'radial-gradient(ellipse 52% 48% at 18% 14%, rgba(56, 189, 248, 0.14), transparent 70%), radial-gradient(ellipse 50% 45% at 82% 72%, rgba(129, 140, 248, 0.12), transparent 72%)',
        color: '#e6eff8',
      }}
    >
      <div className="fixed right-3 top-3 z-40 sm:right-5 sm:top-4">
        <AccountChip />
      </div>
      {!signedIn && !inviteToken && <div data-testid="guest-note" className="fixed bottom-4 left-4 z-40 max-w-[min(330px,calc(100vw-96px))] rounded-2xl border border-amber-400/35 bg-[#101c30]/95 px-3 py-2 text-[11.5px] leading-snug text-slate-200 shadow-xl">
        Вы не вошли. Карты хранятся только на этом устройстве и на сервер не уходят.
        {localMaps.length > 0 && <button type="button" onClick={onSaveFile} className="ml-1.5 font-bold text-amber-200 underline underline-offset-2">Сохранить в файл</button>}
      </div>}
      <button
        type="button"
        data-testid="start-fullscreen-button"
        onClick={toggleFullscreen}
        title={isFullscreen ? 'Выйти из полного экрана' : 'Полный экран'}
        aria-label={isFullscreen ? 'Выйти из полного экрана' : 'Полный экран'}
        className="fixed bottom-4 right-4 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-indigo-400/40 bg-[#101c30]/85 text-indigo-200 shadow-[0_10px_28px_rgba(2,8,20,0.6)] backdrop-blur-md transition-all hover:border-cyan-300/70 hover:text-cyan-200 sm:bottom-5 sm:right-5"
      >
        {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
      </button>
      {/* Subtle blueprint dot matrix */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-45"
        style={{
          backgroundImage: 'radial-gradient(rgba(148, 184, 218, 0.22) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      />

      <div
        ref={stageRef}
        className="relative mx-auto min-h-full w-full max-w-[1380px] px-4 py-5 sm:px-8 sm:py-6"
      >
        {/* ===== Living Octopus Tentacles SVG Layer ===== */}
        {geo && geo.w >= 768 && (
          <svg
            aria-hidden="true"
            width={geo.w}
            height={geo.h}
            viewBox={`0 0 ${geo.w} ${geo.h}`}
            className="pointer-events-none absolute inset-0 z-0 overflow-visible"
          >
            <defs>
              <linearGradient id="st-limb-0" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.82" />
                <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.72" />
              </linearGradient>
              <linearGradient id="st-limb-1" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#2563eb" stopOpacity="0.8" />
                <stop offset="100%" stopColor="#818cf8" stopOpacity="0.72" />
              </linearGradient>
              <linearGradient id="st-limb-2" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.8" />
                <stop offset="100%" stopColor="#e879f9" stopOpacity="0.72" />
              </linearGradient>
              <linearGradient id="st-limb-3" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1e3a8a" stopOpacity="0.86" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.76" />
              </linearGradient>
              <linearGradient id="st-bridge-cyan" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#818cf8" stopOpacity="0.55" />
              </linearGradient>
              <linearGradient id="st-bridge-purple" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#e879f9" stopOpacity="0.52" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0.52" />
              </linearGradient>
            </defs>

            {/* Tentacle 4 (leftmost): Head -> "ОТКРЫТЬ ПРОЕКТ" */}
            {geo.openBtnLeft && (
              <path
                d={buildHeroTentaclePath(
                  stemX(0),
                  geo.headBottom,
                  geo.openBtnLeft.x,
                  geo.openBtnLeft.y,
                  13,
                  7.5,
                  phase + 0.4,
                  hoveredBranch === 3 ? 8.5 : 4.5
                )}
                fill="url(#st-limb-3)"
                opacity={hoveredBranch === 3 ? 0.98 : 0.78}
              />
            )}

            {/* Tentacle 3: Head -> Preset Row 2 */}
            {geo.row2Left && (
              <path
                d={buildHeroTentaclePath(
                  stemX(1),
                  geo.headBottom,
                  geo.row2Left.x,
                  geo.row2Left.y,
                  12,
                  7,
                  phase + 1.5,
                  hoveredBranch === 2 ? 8.5 : 4.8
                )}
                fill="url(#st-limb-2)"
                opacity={hoveredBranch === 2 ? 0.98 : 0.76}
              />
            )}

            {/* Tentacle 2: Head -> Preset Row 1 */}
            {geo.row1Left && (
              <path
                d={buildHeroTentaclePath(
                  stemX(2),
                  geo.headBottom,
                  geo.row1Left.x,
                  geo.row1Left.y,
                  12,
                  7,
                  phase + 2.6,
                  hoveredBranch === 1 ? 8.5 : 4.6
                )}
                fill="url(#st-limb-1)"
                opacity={hoveredBranch === 1 ? 0.98 : 0.78}
              />
            )}

            {/* Tentacle 1 (top right): Head -> "+" Create button */}
            {geo.plusCenter && (
              <path
                d={buildHeroTentaclePath(
                  stemX(3),
                  geo.headBottom,
                  geo.plusCenter.x,
                  geo.plusCenter.y,
                  11,
                  6.2,
                  phase + 3.7,
                  hoveredBranch === 0 ? 7.5 : 4.0
                )}
                fill="url(#st-limb-0)"
                opacity={hoveredBranch === 0 ? 1 : 0.85}
              />
            )}

            {/* Нижние тентакли: каждый выходит из центра кружка «+» (основание скрыто под кнопкой)
                и органически входит в свою строку карточек — как щупальца варианта А. */}
            {geo.userRowStarts.slice(1).map((row, i) => {
              const core = geo.plusCore;
              const anchorX = core ? core.x : row.x - 128;
              const anchorY = core ? core.y + 4 : row.y - 130;
              return (
                <path
                  key={`user-row-tentacle-${i}`}
                  d={buildHeroTentaclePath(
                    anchorX,
                    anchorY,
                    row.x,
                    row.y,
                    11 - Math.min(i, 2) * 0.6,
                    6.4 - Math.min(i, 2) * 0.4,
                    phase + 4.1 + i * 0.9,
                    hoveredBranch === 0 ? 8.2 : 4.7
                  )}
                  fill={`url(#st-limb-${i % 4})`}
                  opacity={hoveredBranch === 0 ? 0.98 : 0.8}
                />
              );
            })}

            {/* Organic bridges between "+" and Own/Shared map cards */}
            {geo.userBridges.map((b, i) => (
              <path
                key={`ub-${i}`}
                d={buildBridgePath(b.x0, b.y0, b.x1, b.y1, 12, 4.5, Math.sin(phase * 1.4 + i) * 2.2)}
                fill={b.color}
                fillOpacity="0.48"
              />
            ))}

            {/* Organic bridge between Preset Row 1 cards */}
            {geo.row1Bridge && (
              <path
                d={buildBridgePath(
                  geo.row1Bridge.x0,
                  geo.row1Bridge.y0,
                  geo.row1Bridge.x1,
                  geo.row1Bridge.y1,
                  16,
                  5.5,
                  Math.sin(phase * 1.3 + 0.8) * 2.5
                )}
                fill="url(#st-bridge-cyan)"
              />
            )}

            {/* Organic bridge between Preset Row 2 cards */}
            {geo.row2Bridge && (
              <path
                d={buildBridgePath(
                  geo.row2Bridge.x0,
                  geo.row2Bridge.y0,
                  geo.row2Bridge.x1,
                  geo.row2Bridge.y1,
                  16,
                  5.5,
                  Math.sin(phase * 1.3 + 2.1) * 2.5
                )}
                fill="url(#st-bridge-purple)"
              />
            )}
          </svg>
        )}

        {/* ===== TOP BAR: Logo (Left) + Coming Soon Promo (Right) ===== */}
        <header className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-stretch lg:justify-between">
          {/* Octopus Head Capsule / Brand Lockup */}
          <div
            ref={headRef}
            className="flex shrink-0 items-center gap-4 rounded-[30px] border border-sky-400/30 bg-gradient-to-br from-[#122b4c]/96 via-[#101f3b]/96 to-[#181b3f]/96 px-5 py-4 shadow-[0_22px_56px_rgba(2,8,20,0.72)] backdrop-blur-md sm:gap-5 sm:px-7 sm:py-5 lg:min-h-[172px]"
          >
            <div className="flex shrink-0 items-center justify-center">
              <TentaclesLogo bare size={118} className="h-[96px] w-[96px] sm:h-[118px] sm:w-[118px]" interactive title />
            </div>
            <div className="min-w-0">
              <h1 className="tentacles-wordmark text-[30px] leading-[0.95] tracking-[0.12em] sm:text-[42px]">
                ТЕНТАКЛИ
              </h1>
              <p className="mt-2.5 max-w-[360px] text-[12px] font-medium leading-[1.45] tracking-[0.01em] text-[#9cc2e8] sm:text-[14px]">
                Интерактивное пространство для ваших идей
              </p>
            </div>
          </div>

          {/* Right: Coming soon / future updates */}
          <section aria-label="Скоро в ТЕНТАКЛИ" className="min-w-0 flex-1 lg:max-w-[700px]">
            <div className="h-full rounded-[28px] border border-indigo-400/20 bg-[#0e1a2d]/78 p-4 shadow-[0_14px_36px_rgba(2,8,20,0.42)] backdrop-blur-md sm:p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Скоро
                </span>
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  Будущие обновления ТЕНТАКЛИ
                </span>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-[1fr_minmax(0,1.15fr)]">
                {/* Platforms */}
                <div className="rounded-2xl border border-slate-700/55 bg-[#0b1626]/70 p-3">
                  <div className="mb-2.5 text-[11px] font-semibold text-slate-200">
                    ТЕНТАКЛИ на ваших устройствах
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-2 rounded-xl border border-lime-400/25 bg-lime-400/[0.08] px-3 py-2 text-[11px] font-medium text-lime-200">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-lime-400/15 text-lime-300">
                        <AndroidIcon className="h-4 w-4" />
                      </span>
                      Android
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-xl border border-slate-300/20 bg-white/[0.06] px-3 py-2 text-[11px] font-medium text-slate-100">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-slate-100">
                        <AppleIcon className="h-4 w-4" />
                      </span>
                      iOS
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-400/[0.08] px-3 py-2 text-[11px] font-medium text-sky-100">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-400/15 text-sky-300">
                        <Monitor className="h-4 w-4" />
                      </span>
                      PC
                    </span>
                  </div>
                  <p className="mt-2.5 text-[10.5px] leading-relaxed text-slate-400">
                    Планируйте проекты где удобно: на телефоне, планшете и компьютере.
                  </p>
                </div>

                {/* AI promo */}
                <div className="rounded-2xl border border-violet-400/25 bg-gradient-to-br from-violet-500/[0.12] via-[#101a2d]/40 to-cyan-500/[0.08] p-3">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-400/30 bg-violet-400/15 text-violet-200 shadow-[0_0_18px_rgba(167,139,250,0.25)]">
                      <Sparkles className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[12px] font-semibold text-slate-100">
                          ИИ-помощник для дорожных карт
                        </h2>
                        <span className="rounded-md border border-violet-400/25 bg-violet-400/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-violet-200">
                          в разработке
                        </span>
                      </div>
                      <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-300/90">
                        Поможет быстро собрать структуру проекта, предложит задачи и подскажет следующие шаги прямо в редакторе — в духе{' '}
                        <a
                          href="https://mind-map-online.ru/"
                          target="_blank"
                          rel="noreferrer noopener"
                          className="text-violet-200 underline decoration-violet-400/40 underline-offset-2 transition-colors hover:text-violet-100"
                        >
                          mind-map-online.ru
                        </a>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </header>

        {/* ===== BRANCHES AREA (aligned right of the 4 vertical tentacle stems) ===== */}
        <div className="relative z-10 mt-7 flex flex-col gap-4 md:pl-[320px] lg:pl-[390px] xl:pl-[420px]">
          {/* ROW 1 — «+» и первая строка созданных карт: круг строго по середине плашек */}
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="start-template" onClick={() => setTemplateOpen(true)} className="flex items-center gap-2 rounded-full border border-indigo-400/40 bg-[#101c30]/90 px-4 py-2 text-[12.5px] font-semibold text-indigo-100 hover:border-cyan-300/70"><LayoutTemplate size={15} className="text-cyan-300" />Новая карта из шаблона</button>
            <button type="button" data-testid="start-calendar" onClick={() => { void openCalendar(); }} className="flex items-center gap-2 rounded-full border border-indigo-400/40 bg-[#101c30]/90 px-4 py-2 text-[12.5px] font-semibold text-indigo-100 hover:border-cyan-300/70"><CalendarDays size={15} className="text-cyan-300" />Календарь</button>
          </div>
          <section
            aria-label="Ваши и общие карты"
            onMouseEnter={() => setHoveredBranch(0)}
            onMouseLeave={() => setHoveredBranch(null)}
          >
            <div className="flex items-center gap-4">
              <button
                ref={plusRef}
                type="button"
                data-testid="create-custom-map-card"
                onClick={() => {
                  playSound('open');
                  setCreateOpen(true);
                }}
                title="Создать свою карту"
                aria-label="Создать свою карту"
                className="group relative flex h-14 w-14 shrink-0 items-center justify-center"
              >
                <span className="flex">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-sky-400/60 bg-gradient-to-br from-[#16345c] to-[#1a2248] text-sky-200 shadow-[0_10px_30px_rgba(34,211,238,0.22)] transition-all duration-200 group-hover:scale-110 group-hover:border-cyan-300 group-hover:text-white group-hover:shadow-[0_12px_36px_rgba(34,211,238,0.38)]">
                    <span ref={plusMagnetRef} data-testid="create-map-plus-glyph" aria-hidden="true" className="pointer-events-none inline-flex will-change-transform">
                      <Plus size={26} strokeWidth={2.4} />
                    </span>
                  </span>
                </span>
              </button>

              {topCards.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    playSound('open');
                    setCreateOpen(true);
                  }}
                  className="text-left transition-colors hover:text-sky-300"
                >
                  <span className="block text-sm font-semibold text-slate-200">Создать свою карту</span>
                  <span className="block text-xs text-slate-400">Нажмите «+», чтобы задать название и начать с чистого холста</span>
                </button>
              ) : (
                <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {cardRows[0].map((card, idx) => renderTopCard(card, idx))}
                </div>
              )}
            </div>

            {/* Последующие ряды по 4 карточки: слева сохраняем ту же колонку-отвес, что у «+». */}
            {cardRows.slice(1).map((row, rowIndex) => (
              <div key={`card-row-${rowIndex + 1}`} className="mt-4 flex items-center gap-4">
                <div aria-hidden="true" className="h-14 w-14 shrink-0" />
                <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {row.map((card, cardIndex) => renderTopCard(card, 4 * (rowIndex + 1) + cardIndex))}
                </div>
              </div>
            ))}
          </section>

          {/* ROW 2 — Tentacle 2: Preset Row 1 (GameDev <-> Web/Mobile App) */}
          <section
            aria-label="Пресеты разработки"
            onMouseEnter={() => setHoveredBranch(1)}
            onMouseLeave={() => setHoveredBranch(null)}
            className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:gap-10"
          >
            {ROADMAP_PRESETS.slice(0, 2).map((preset, i) => {
              const tasks = countPresetTasks(preset);
              return (
                <button
                  key={preset.id}
                  ref={(el) => { presetRefs.current[i] = el; }}
                  type="button"
                  data-testid={`preset-card-${preset.id}`}
                  onClick={() => onSelectPreset(preset.id)}
                  className="group flex flex-col rounded-[26px] border border-sky-400/30 bg-[#0f1d31]/92 p-3.5 text-left shadow-[0_14px_34px_rgba(2,8,20,0.5)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-400/70 hover:bg-[#132540]"
                >
                  <PresetMiniature preset={preset} />
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
                      style={{ backgroundColor: `${preset.accent}1a`, color: preset.accent }}
                    >
                      {preset.tag}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {preset.branches.length} ветвей · {tasks} задач
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100 group-hover:text-white">{preset.title}</h3>
                    <ArrowRight size={15} className="shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-300" />
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{preset.description}</p>
                </button>
              );
            })}
          </section>

          {/* ROW 3 — Tentacle 3: Preset Row 2 (Launch <-> Study) */}
          <section
            aria-label="Пресеты запуска и обучения"
            onMouseEnter={() => setHoveredBranch(2)}
            onMouseLeave={() => setHoveredBranch(null)}
            className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:gap-10"
          >
            {ROADMAP_PRESETS.slice(2, 4).map((preset, i) => {
              const tasks = countPresetTasks(preset);
              return (
                <button
                  key={preset.id}
                  ref={(el) => { presetRefs.current[i + 2] = el; }}
                  type="button"
                  data-testid={`preset-card-${preset.id}`}
                  onClick={() => onSelectPreset(preset.id)}
                  className="group flex flex-col rounded-[26px] border border-indigo-400/30 bg-[#0f1d31]/92 p-3.5 text-left shadow-[0_14px_34px_rgba(2,8,20,0.5)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-fuchsia-400/65 hover:bg-[#132540]"
                >
                  <PresetMiniature preset={preset} />
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
                      style={{ backgroundColor: `${preset.accent}1a`, color: preset.accent }}
                    >
                      {preset.tag}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {preset.branches.length} ветвей · {tasks} задач
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100 group-hover:text-white">{preset.title}</h3>
                    <ArrowRight size={15} className="shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-300" />
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{preset.description}</p>
                </button>
              );
            })}
          </section>
        </div>

        {/* ===== BOTTOM LEFT — Tentacle 4: "ОТКРЫТЬ ПРОЕКТ" (JSON file) ===== */}
        <div
          onMouseEnter={() => setHoveredBranch(3)}
          onMouseLeave={() => setHoveredBranch(null)}
          className="relative z-10 mt-5 pb-3 md:pl-[140px] lg:pl-[165px]"
        >
          <button
            ref={openBtnRef}
            type="button"
            data-testid="open-project-json-button"
            onClick={() => {
              playSound('open');
              onImportJson();
            }}
            className="group inline-flex items-center gap-3 rounded-[24px] border border-sky-400/40 bg-gradient-to-br from-[#132c52]/95 to-[#162246]/95 px-6 py-3.5 text-left shadow-[0_14px_32px_rgba(2,8,20,0.55)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-cyan-300/75 hover:shadow-[0_16px_38px_rgba(34,211,238,0.22)]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-400/15 text-sky-300 transition-transform group-hover:scale-105">
              <FolderOpen size={18} />
            </span>
            <span>
              <span className="block font-mono text-xs font-bold uppercase tracking-[0.12em] text-slate-100">
                Открыть проект
              </span>
              <span className="block text-[11px] text-slate-400">
                Загрузить карту в формате JSON с компьютера
              </span>
            </span>
          </button>
        </div>

        {/* ===== Авторская подпись ===== */}
        <footer className="relative z-10 mt-10 pb-4 text-center select-none">
          <p className="text-[12px] font-medium tracking-[0.08em] text-slate-300/85 sm:text-[13px]">
            Дизайн Дубровин Пётр
          </p>
          <p className="mt-1.5 text-[12px] font-medium tracking-[0.08em] text-slate-400 sm:text-[13px]">
            Красноярск 2026
          </p>
          <p className="mt-6 font-mono text-[10px] font-semibold tracking-[0.34em] text-slate-500 sm:text-[11px]">
            v. {APP_VERSION}
          </p>
        </footer>
      </div>

      {templateOpen && <TemplateDialog onClose={closeTemplate} onCreate={onCreateTemplate} />}
      {calendar && <CalendarView maps={calendar} onClose={closeCalendar} onOpen={onOpenNode} names={namesOf} />}

      {/* ===== MODAL: "+" Create Custom Map Name ===== */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Создать свою карту"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div onClick={() => setCreateOpen(false)} className="animate-fade-in fixed inset-0 bg-black/60 backdrop-blur-[3px]" />
          <form
            onSubmit={handleCreateSubmit}
            className="animate-pop-in relative z-10 w-full max-w-md rounded-2xl border border-sky-400/45 bg-[#101c30] p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-400/15 text-sky-300">
                  <Plus size={18} />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-100">Создать свою карту</h2>
                  <p className="text-[11px] text-slate-400">Введите название вашего нового проекта</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Закрыть"
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
            <input
              autoFocus
              type="text"
              maxLength={120}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Например: Моя игра, Веб-сервис, Релиз 1.0…"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 outline-none focus:border-sky-400"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl px-3.5 py-2 text-xs text-slate-400 hover:bg-white/5 hover:text-slate-200"
              >
                Отмена
              </button>
              <button
                type="submit"
                data-testid="confirm-create-custom-map"
                className="flex items-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-300"
              >
                <span>Создать и открыть</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===== MODAL: Friend Opened Invite Link (#invite=...) ===== */}
      {inviteToken && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Приглашение в общую карту"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div className="animate-fade-in fixed inset-0 bg-black/65 backdrop-blur-[3px]" />
          <div className="animate-pop-in relative z-10 w-full max-w-lg rounded-2xl border border-indigo-400/50 bg-[#101c30] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-400/18 text-indigo-300">
                  <Users size={18} />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-100">Приглашение в общую карту</h2>
                  {inviteInfo && (
                    <p className="text-[11px] text-indigo-300">
                      «{inviteInfo.title}» · {inviteInfo.role === 'editor' ? 'Редактор' : 'Просмотр'}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onClearInviteHash}
                aria-label="Закрыть приглашение"
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>

            {inviteLoading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-slate-300">
                <LoaderCircle size={16} className="animate-spin text-sky-400" />
                <span>Проверяем ссылку-приглашение…</span>
              </div>
            ) : inviteError ? (
              <div className="space-y-3">
                <p className="rounded-xl bg-rose-500/15 p-3 text-xs text-rose-300">{inviteError}</p>
                <button
                  type="button"
                  onClick={onClearInviteHash}
                  className="w-full rounded-xl border border-slate-700 py-2 text-xs text-slate-200 hover:bg-white/5"
                >
                  Вернуться на стартовый экран
                </button>
              </div>
            ) : (
              <div className="thin-scroll max-h-[70vh] space-y-3 overflow-y-auto pr-1">
                {inviteMe ? (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-slate-300">
                      Вы уже вошли как <b className="text-indigo-300">{inviteMe}</b>. Карта добавится в ваш аккаунт.
                    </p>
                    <button
                      type="button"
                      disabled={joining}
                      onClick={(e) => { void handleJoinInvite(e as unknown as React.FormEvent); }}
                      data-testid="accept-invite-button"
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-400 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-indigo-300 disabled:opacity-50"
                    >
                      <span>{joining ? 'Подключаемся…' : 'Добавить общую карту'}</span>
                      <ArrowRight size={14} />
                    </button>
                    <button type="button" className="w-full text-[11px] text-slate-400 hover:text-slate-200" onClick={() => setInviteMe(null)}>Это не я — войти в другой аккаунт</button>
                  </div>
                ) : (
                  <AuthPanel
                    inviteToken={inviteToken}
                    inviteInfo={inviteInfo}
                    onDone={(res) => {
                      playSound('join');
                      onClearInviteHash();
                      setInviteInfo(null);
                      if (res.projectId) setJustJoinedId(res.projectId);
                      void onRefreshDirectory();
                    }}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
