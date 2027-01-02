export type NodeStatus = 'none' | 'todo' | 'in_progress' | 'blocked' | 'done';

export type NodeSide = 'left' | 'right';

export type DirectionalLayoutMode = 'up' | 'down' | 'fish-left' | 'fish-right';
export type LayoutMode = 'balanced' | 'right' | DirectionalLayoutMode;

export type ThemeId = 'europa' | 'blue' | 'white' | 'graphite' | 'ocean' | 'sand' | 'forest' | 'midnight';

export type MapStyleId =
  | 'organic'
  | 'variantA'
  | 'soft'
  | 'outline'
  | 'neon'
  | 'blueprint'
  | 'minimal'
  | 'topDown'
  | 'bottomUp'
  | 'fishLeft'
  | 'fishRight';

export interface CustomIconStroke {
  points: Array<[number, number]>;
  color: string;
  width: number;
}

export interface CustomIcon {
  strokes: CustomIconStroke[];
}

/** Ссылка на видео хранится вместе с задачей и не требует загрузки файла на сервер. */
export interface NodeVideo {
  provider: 'youtube' | 'rutube' | 'vk';
  id: string;
  url: string;
  embedUrl: string;
  thumbUrl: string | null;
  title?: string;
  author?: string;
  addedAt: string;
}

/** Вложение хранится data URL прямо в карте: один HTML работает без сервера. */
export interface NodeAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
  kind: 'image' | 'file';
  addedAt: string;
  /** Ключ зашифрованного файла и миниатюра: на сервере лежат внутри шифртекста узла. */
  fk?: string;
  thumb?: string;
}

/** Пункт чек-листа узла. Текст на сервере зашифрован, done открыт. */
export interface NodeTask { id: string; text: string; done: boolean; dueAt?: string }

export type MapBackground = 'dots' | 'grid' | 'plain' | 'blueprint' | 'space' | 'organic' | 'circuit' | 'paper' | 'dark-plain';

export interface MapAppearance {
  style: MapStyleId;
  palette: 'color' | 'white' | 'silver' | 'graphite' | 'black';
  /** Общий для всех участников: хранится в карте открыто. Остальное оформление личное. */
  background: MapBackground;
  /** Optional custom two-colour gradient behind the whole map. */
  gradient?: { from: string; to: string; angle: number } | null;
  branchWidth: number;
  fontScale: number;
  animate: boolean;
  magnetic: boolean;
  /** Show image attachment thumbnails above each task. */
  thumbnails: boolean;
}

/** 8.2.7: личные настройки шевеления ветвей (ПК). Не синхронизируются и не входят в карту. */
export interface SwayPrefs {
  /** скорость, множитель 0–2. */
  branchSwaySpeed?: number;
  /** амплитуда, множитель 0–2 (0 — статично). */
  branchSwayAmp?: number;
  /** шевеление всегда, без выделения и наведения. */
  branchSwayAlways?: boolean;
}

export type BranchColorId =
  | 'cyan'
  | 'fuchsia'
  | 'indigo'
  | 'amber'
  | 'blue'
  | 'emerald'
  | 'coral'
  | 'violet'
  | 'orange'
  | 'slate'
  | 'white'
  | 'silver'
  | 'graphite'
  | 'black';

export interface MindNode {
  id: string;
  parentId: string | null;
  text: string;
  children: string[];
  /** Explicit side for direct children of root in balanced mode */
  side?: NodeSide;
  /** Explicit color override; inherited from parent when omitted */
  color?: BranchColorId;
  icon?: string;
  customIcon?: CustomIcon;
  /** 8.2.7 §3: SVG-иконка из ИИ (каноническая строка после очистки). */
  customSvg?: string;
  attachments?: NodeAttachment[];
  /** Видео по ссылкам YouTube, Rutube и VK Видео, вставленным в задачу. */
  videos?: NodeVideo[];
  status: NodeStatus;
  collapsed?: boolean;
  /** Manual displacement from the automatic layout, in world coordinates. */
  offset?: { x: number; y: number };
  layoutOffsets?: Partial<Record<DirectionalLayoutMode, { x: number; y: number }>>;
  /** Detailed description / engineering note shown in floating popover */
  note?: string;
  /** Source chat reference or compact badge (e.g. "Ход #121") */
  meta?: string;
  tasks?: NodeTask[];
  /** Срок в виде YYYY-MM-DD (местная дата). */
  dueAt?: string;
  /** id участника карты. */
  assigneeId?: string;
  /** Optional estimate in hours */
  hours?: number;
  /** Semantic category tag for lightweight filtering (e.g. "3d", "texturing") */
  kind?: '3d' | 'texturing' | 'spec' | 'conflict' | 'evolution' | 'group' | 'sticker';
  /** 8.2.6 §8: предложения стикера штурма (≤100 строк, каждая ≤400 символов). Только у kind === 'sticker'. */
  stickerItems?: string[];
}

export interface MindLink {
  id: string;
  fromId: string;
  toId: string;
  label?: string;
  color?: BranchColorId;
}

/**
 * Предел глубины дерева, создаваемого в UI и ИИ: корень — уровень 1, на уровне MAX_DEPTH новые ветки не создаются.
 * Существующие карты глубже не мигрируются. Серверный предел валидации (55, collab/document.ts) — отдельный: UI-лимит создания 20 ≠ серверный предел 55.
 */
export const MAX_DEPTH = 20;

export interface MindMapDoc {
  id: string;
  title: string;
  /** Primary center. Extra independent centers/subprojects live in `centers`. */
  rootId: string;
  centers?: string[];
  layout: LayoutMode;
  nodes: Record<string, MindNode>;
  links: MindLink[];
  appearance?: Partial<MapAppearance>;
  updatedAt: string;
}

export interface MindWorkspace {
  schemaVersion: number;
  activeMapId: string;
  theme: ThemeId;
  maps: MindMapDoc[];
  updatedAt: string;
}

export interface BranchColorDef {
  id: BranchColorId;
  label: string;
  /** Stroke color on dark themes */
  lineDark: string;
  /** Stroke color on light themes */
  lineLight: string;
  /** Label text color on dark themes */
  textDark: string;
  /** Label text color on light themes */
  textLight: string;
  /** Soft tinted background on dark themes */
  softDark: string;
  /** Soft tinted background on light themes */
  softLight: string;
}

export const BRANCH_COLORS: Record<BranchColorId, BranchColorDef> = {
  cyan: {
    id: 'cyan',
    label: 'Титан / циан',
    lineDark: '#22d3ee',
    lineLight: '#0891b2',
    textDark: '#cffafe',
    textLight: '#0e4f63',
    softDark: 'rgba(34, 211, 238, 0.14)',
    softLight: 'rgba(8, 145, 178, 0.11)',
  },
  fuchsia: {
    id: 'fuchsia',
    label: 'Пурпурный (PBR)',
    lineDark: '#e879f9',
    lineLight: '#c026d3',
    textDark: '#fae8ff',
    textLight: '#6b1278',
    softDark: 'rgba(232, 121, 249, 0.15)',
    softLight: 'rgba(192, 38, 211, 0.11)',
  },
  indigo: {
    id: 'indigo',
    label: 'Космос / индиго',
    lineDark: '#818cf8',
    lineLight: '#4f46e5',
    textDark: '#e0e7ff',
    textLight: '#28237a',
    softDark: 'rgba(129, 140, 248, 0.15)',
    softLight: 'rgba(79, 70, 229, 0.11)',
  },
  amber: {
    id: 'amber',
    label: 'Янтарь / реактор',
    lineDark: '#fbbf24',
    lineLight: '#d97706',
    textDark: '#fef3c7',
    textLight: '#6e3803',
    softDark: 'rgba(251, 191, 36, 0.14)',
    softLight: 'rgba(217, 119, 6, 0.12)',
  },
  blue: {
    id: 'blue',
    label: 'Синий / UE5',
    lineDark: '#60a5fa',
    lineLight: '#2563eb',
    textDark: '#dbeafe',
    textLight: '#173885',
    softDark: 'rgba(96, 165, 250, 0.15)',
    softLight: 'rgba(37, 99, 235, 0.11)',
  },
  emerald: {
    id: 'emerald',
    label: 'Изумруд / океан',
    lineDark: '#34d399',
    lineLight: '#059669',
    textDark: '#d1fae5',
    textLight: '#064e3b',
    softDark: 'rgba(52, 211, 153, 0.14)',
    softLight: 'rgba(5, 150, 105, 0.11)',
  },
  coral: {
    id: 'coral',
    label: 'Коралл / звук',
    lineDark: '#fb7185',
    lineLight: '#e11d48',
    textDark: '#ffe4e6',
    textLight: '#7a0f28',
    softDark: 'rgba(251, 113, 133, 0.15)',
    softLight: 'rgba(225, 29, 72, 0.11)',
  },
  violet: {
    id: 'violet',
    label: 'Фиолетовый',
    lineDark: '#a78bfa',
    lineLight: '#7c3aed',
    textDark: '#ede9fe',
    textLight: '#3f1d82',
    softDark: 'rgba(167, 139, 250, 0.15)',
    softLight: 'rgba(124, 58, 237, 0.11)',
  },
  orange: {
    id: 'orange',
    label: 'Оранжевый',
    lineDark: '#fb923c',
    lineLight: '#ea580c',
    textDark: '#ffedd5',
    textLight: '#732906',
    softDark: 'rgba(251, 146, 60, 0.15)',
    softLight: 'rgba(234, 88, 12, 0.11)',
  },
  white: {
    id: 'white',
    label: 'Белый',
    lineDark: '#e8edf3',
    lineLight: '#ffffff',
    textDark: '#f5f8fb',
    textLight: '#4b5563',
    softDark: 'rgba(232, 237, 243, 0.16)',
    softLight: 'rgba(255, 255, 255, 0.88)',
  },
  silver: {
    id: 'silver',
    label: 'Светло-серый',
    lineDark: '#aebdca',
    lineLight: '#b9c4ce',
    textDark: '#d8e1e9',
    textLight: '#4b5563',
    softDark: 'rgba(174, 189, 202, 0.15)',
    softLight: 'rgba(185, 196, 206, 0.22)',
  },
  graphite: {
    id: 'graphite',
    label: 'Серый',
    lineDark: '#6d7c8c',
    lineLight: '#6b7785',
    textDark: '#a9b6c3',
    textLight: '#33404d',
    softDark: 'rgba(109, 124, 140, 0.16)',
    softLight: 'rgba(107, 119, 133, 0.15)',
  },
  black: {
    id: 'black',
    label: 'Чёрный',
    lineDark: '#2a3340',
    lineLight: '#151b23',
    textDark: '#c7d2dd',
    textLight: '#151b23',
    softDark: 'rgba(42, 51, 64, 0.22)',
    softLight: 'rgba(21, 27, 35, 0.1)',
  },
  slate: {
    id: 'slate',
    label: 'Нейтральный',
    lineDark: '#94a3b8',
    lineLight: '#64748b',
    textDark: '#e2e8f0',
    textLight: '#334155',
    softDark: 'rgba(148, 163, 184, 0.15)',
    softLight: 'rgba(100, 116, 139, 0.11)',
  },
};

export const COLOR_ORDER: BranchColorId[] = [
  'cyan',
  'fuchsia',
  'indigo',
  'blue',
  'emerald',
  'amber',
  'orange',
  'coral',
  'violet',
  'slate',
  'white',
  'silver',
  'graphite',
  'black',
];

export interface ThemeDef {
  id: ThemeId;
  label: string;
  isDark: boolean;
  swatch: string;
  canvasBg: string;
  canvasGlow: string;
  dotColor: string;
  surface: string;
  surfaceHover: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  rootBg: string;
  rootBorder: string;
  rootText: string;
  rootSub: string;
  shadow: string;
  accent: string;
}

export const THEMES: Record<ThemeId, ThemeDef> = {
  europa: {
    id: 'europa',
    label: 'Европа',
    isDark: true,
    swatch: '#0c1826',
    canvasBg: '#0b1420',
    canvasGlow:
      'radial-gradient(ellipse 65% 55% at 50% 45%, rgba(56, 189, 248, 0.08), transparent 70%), radial-gradient(ellipse 40% 35% at 15% 15%, rgba(245, 158, 11, 0.045), transparent 65%)',
    dotColor: 'rgba(148,184,218,0.22)',
    surface: 'rgba(15, 25, 39, 0.92)',
    surfaceHover: 'rgba(26, 42, 64, 0.96)',
    border: 'rgba(148, 184, 218, 0.18)',
    borderStrong: 'rgba(148, 184, 218, 0.34)',
    text: '#e6eff8',
    textMuted: '#8ca3bc',
    rootBg: 'linear-gradient(135deg, #10243a 0%, #0c1a2b 100%)',
    rootBorder: 'rgba(56, 189, 248, 0.65)',
    rootText: '#f0f8ff',
    rootSub: '#7dd3fc',
    shadow: '0 10px 30px rgba(0, 0, 0, 0.42)',
    accent: '#38bdf8',
  },
  blue: {
    id: 'blue',
    label: 'Голубая',
    isDark: false,
    swatch: '#e8f2fc',
    canvasBg: '#edf4fc',
    canvasGlow:
      'radial-gradient(ellipse 70% 60% at 50% 45%, rgba(255, 255, 255, 0.72), transparent 70%)',
    dotColor: 'rgba(59,130,246,0.29)',
    surface: 'rgba(255, 255, 255, 0.94)',
    surfaceHover: 'rgba(235, 244, 255, 0.98)',
    border: 'rgba(30, 64, 115, 0.13)',
    borderStrong: 'rgba(30, 64, 115, 0.28)',
    text: '#13263d',
    textMuted: '#58718d',
    rootBg: 'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)',
    rootBorder: '#1d4ed8',
    rootText: '#ffffff',
    rootSub: '#dbeafe',
    shadow: '0 8px 26px rgba(15, 45, 85, 0.12)',
    accent: '#0284c7',
  },
  white: {
    id: 'white',
    label: 'Белая',
    isDark: false,
    swatch: '#ffffff',
    canvasBg: '#fafbfd',
    canvasGlow: 'none',
    dotColor: 'rgba(15,23,42,0.19)',
    surface: 'rgba(255, 255, 255, 0.96)',
    surfaceHover: 'rgba(241, 245, 249, 0.98)',
    border: 'rgba(15, 23, 42, 0.12)',
    borderStrong: 'rgba(15, 23, 42, 0.25)',
    text: '#0f172a',
    textMuted: '#64748b',
    rootBg: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
    rootBorder: '#0f172a',
    rootText: '#ffffff',
    rootSub: '#cbd5e1',
    shadow: '0 8px 24px rgba(15, 23, 42, 0.1)',
    accent: '#2563eb',
  },
  graphite: {
    id: 'graphite',
    label: 'Тёмная',
    isDark: true,
    swatch: '#1c1f26',
    canvasBg: '#181a20',
    canvasGlow:
      'radial-gradient(ellipse 65% 55% at 50% 45%, rgba(255, 255, 255, 0.025), transparent 70%)',
    dotColor: 'rgba(255,255,255,0.14)',
    surface: 'rgba(32, 35, 43, 0.94)',
    surfaceHover: 'rgba(46, 50, 61, 0.96)',
    border: 'rgba(255, 255, 255, 0.12)',
    borderStrong: 'rgba(255, 255, 255, 0.24)',
    text: '#eceff4',
    textMuted: '#98a0b0',
    rootBg: 'linear-gradient(135deg, #272b35 0%, #1d2028 100%)',
    rootBorder: 'rgba(148, 163, 184, 0.5)',
    rootText: '#f8fafc',
    rootSub: '#cbd5e1',
    shadow: '0 10px 28px rgba(0, 0, 0, 0.48)',
    accent: '#60a5fa',
  },
  ocean: {
    id: 'ocean', label: 'Глубина', isDark: true, swatch: '#192e3d',
    canvasBg: '#192e3d', canvasGlow: 'none', dotColor: 'rgba(174,207,225,0.19)',
    surface: '#20394a', surfaceHover: '#294759', border: '#355063', borderStrong: '#587385',
    text: '#e4f0f6', textMuted: '#97b4c7', rootBg: '#f9fbfd', rootBorder: '#dce6ed',
    rootText: '#263e4d', rootSub: '#657f8f', shadow: '0 12px 32px rgba(0,0,0,.22)', accent: '#7dd3c7',
  },
  sand: {
    id: 'sand', label: 'Бумага', isDark: false, swatch: '#f3efe7',
    canvasBg: '#f3efe7', canvasGlow: 'none', dotColor: 'rgba(113,93,63,0.29)',
    surface: '#fffcf6', surfaceHover: '#ebe4d9', border: '#ded5c7', borderStrong: '#bdb09e',
    text: '#3e3b36', textMuted: '#8c8070', rootBg: '#fffdfa', rootBorder: '#b6a48b',
    rootText: '#4a4034', rootSub: '#95856d', shadow: '0 8px 30px rgba(80,60,30,.1)', accent: '#a16f36',
  },
  forest: {
    id: 'forest', label: 'Хвоя', isDark: true, swatch: '#142622',
    canvasBg: '#142622', canvasGlow: 'none', dotColor: 'rgba(151,199,167,0.22)',
    surface: '#1d342d', surfaceHover: '#284538', border: '#345345', borderStrong: '#537a64',
    text: '#e3f0e7', textMuted: '#9ab7a5', rootBg: '#203e32', rootBorder: '#68ac84',
    rootText: '#effcf3', rootSub: '#a6d4b5', shadow: '0 10px 28px rgba(0,0,0,.3)', accent: '#86d7a5',
  },
  midnight: {
    id: 'midnight', label: 'Полночь', isDark: true, swatch: '#1e1930',
    canvasBg: '#1e1930', canvasGlow: 'none', dotColor: 'rgba(187,162,229,0.22)',
    surface: '#29223e', surfaceHover: '#392e51', border: '#44365b', borderStrong: '#75608f',
    text: '#eee6fa', textMuted: '#ae9dbf', rootBg: '#312341', rootBorder: '#b595d7',
    rootText: '#fbf5ff', rootSub: '#c4a9e4', shadow: '0 10px 28px rgba(0,0,0,.32)', accent: '#c6a8f5',
  },
};

export const THEME_ORDER: ThemeId[] = ['europa', 'ocean', 'blue', 'white', 'graphite', 'sand', 'forest', 'midnight'];

export const NODE_STATUS_META: Record<
  NodeStatus,
  {
    label: string;
    short: string;
    colorDark: string;
    colorLight: string;
  }
> = {
  none: {
    label: 'Обычная ветка',
    short: 'Ветка',
    colorDark: '#64748b',
    colorLight: '#94a3b8',
  },
  todo: {
    label: 'В плане',
    short: 'План',
    colorDark: '#7dd3fc',
    colorLight: '#0284c7',
  },
  in_progress: {
    label: 'В работе',
    short: 'В работе',
    colorDark: '#fbbf24',
    colorLight: '#d97706',
  },
  blocked: {
    label: 'Вопрос / пауза',
    short: 'Вопрос',
    colorDark: '#fb7185',
    colorLight: '#e11d48',
  },
  done: {
    label: 'Сделано',
    short: 'Готово',
    colorDark: '#34d399',
    colorLight: '#059669',
  },
};

/** 1-click cycle for existing task nodes (stays a task) */
export const TASK_STATUS_CYCLE: NodeStatus[] = ['todo', 'in_progress', 'done', 'blocked'];

/** Full toolbar cycle including turning a regular branch into a task and back */
export const ALL_STATUS_ORDER: NodeStatus[] = ['none', 'todo', 'in_progress', 'blocked', 'done'];

export const GAME_ICONS: string[] = [
  '🧊', '🚀', '🛸', '⚛️', '🧭', '🌊', '🎨', '📐',
  '🔧', '🛠️', '⚙️', '🎮', '💡', '⚠️', '❓', '✅',
  '🔥', '⭐', '🎯', '📡', '🔫', '🧬', '🐟', '🎵',
  '💎', '📖', '📝', '📦', '🔒', '🛰️', '⚡', '🌱',
];

export type QuickFilter = 'all' | 'active' | 'done' | 'blocked' | 'overdue' | 'soon';

export function uid(prefix = 'n'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
