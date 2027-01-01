import { BRANCH_COLORS, LayoutMode, MapAppearance, MapStyleId, MindMapDoc, ThemeDef } from '../types/mindmap';

export const DEFAULT_APPEARANCE: MapAppearance = {
  style: 'organic', palette: 'color', background: 'dots', branchWidth: 1, fontScale: 1,
  animate: true, magnetic: true, thumbnails: true, gradient: null,
  branchSwaySpeed: 1, branchSwayAmp: 1, branchSwayAlways: false,
};

export const MAP_PALETTES: Array<{ id: MapAppearance['palette']; label: string; swatch: string }> = [
  { id: 'color', label: 'Цветная', swatch: 'conic-gradient(#879cf7, #46c7db, #47c991, #efb72f, #ee819d, #879cf7)' },
  ...(['white', 'silver', 'graphite', 'black'] as const).map((id) => ({ id, label: BRANCH_COLORS[id].label, swatch: BRANCH_COLORS[id].lineDark })),
];

/** Visual style of tentacles and nodes — a personal, per-user preference. */
export const MAP_STYLES: Array<{
  id: MapStyleId;
  label: string;
  description: string;
  shape: 'underline' | 'capsule' | 'outline';
  line: 'tapered' | 'thin';
}> = [
  { id: 'variantA', label: 'Вариант А · Осьминог', description: 'Светлая голова и живые цветные щупальца', shape: 'underline', line: 'tapered' },
  { id: 'organic', label: 'Органика', description: 'Живые плавные щупальца', shape: 'underline', line: 'tapered' },
  { id: 'soft', label: 'Капсулы', description: 'Мягкие цветные узлы', shape: 'capsule', line: 'tapered' },
  { id: 'outline', label: 'Контур', description: 'Воздушные обводки', shape: 'outline', line: 'thin' },
  { id: 'neon', label: 'Неон', description: 'Яркие линии на тёмном', shape: 'underline', line: 'tapered' },
  { id: 'blueprint', label: 'Чертёж', description: 'Моноширинный, инженерный', shape: 'outline', line: 'thin' },
  { id: 'minimal', label: 'Минимализм', description: 'Только мысли и связи', shape: 'underline', line: 'thin' },
];

/** Spatial arrangement of the map — shared between all collaborators. */
export const MAP_LAYOUTS: Array<{ id: LayoutMode; label: string; description: string }> = [
  { id: 'balanced', label: 'В обе стороны', description: 'Классический осьминог: ветви слева и справа от головы' },
  { id: 'right', label: 'Дерево вправо', description: 'Все ветви растут вправо от головы' },
  { id: 'down', label: 'Сверху вниз', description: 'Вертикальные колонки с ростом от центра вниз' },
  { id: 'up', label: 'Снизу вверх', description: 'Вертикальные колонки с ростом от центра вверх' },
  { id: 'fish-left', label: 'Рыба слева', description: 'Горизонтальный хребет налево, группы по обе стороны' },
  { id: 'fish-right', label: 'Рыба справа', description: 'Горизонтальный хребет направо, группы по обе стороны' },
];

const LAYOUT_IDS = new Set<string>(MAP_LAYOUTS.map((l) => l.id));

/** Layout is stored on the document (shared); style never changes it. */
export function getLayoutMode(map: Pick<MindMapDoc, 'layout' | 'appearance'>): LayoutMode {
  return LAYOUT_IDS.has(map.layout) ? map.layout : 'balanced';
}

export function isVerticalMode(mode: LayoutMode) {
  return mode === 'up' || mode === 'down';
}

export function isFishMode(mode: LayoutMode) {
  return mode === 'fish-left' || mode === 'fish-right';
}

export function getAppearance(map: Pick<MindMapDoc, 'appearance'>): MapAppearance {
  const a = { ...DEFAULT_APPEARANCE, ...map.appearance };
  return {
    ...a,
    style: MAP_STYLES.some((s) => s.id === a.style) ? a.style : 'organic',
    palette: MAP_PALETTES.some((p) => p.id === a.palette) ? a.palette : 'color',
    branchWidth: Math.min(2, Math.max(.5, Number(a.branchWidth) || 1)),
    fontScale: Math.min(1.4, Math.max(.85, Number(a.fontScale) || 1)),
    background: ['dots', 'grid', 'plain', 'blueprint', 'space', 'organic', 'circuit', 'paper', 'dark-plain'].includes(a.background) ? a.background : 'dots',
    gradient:
      a.gradient && typeof a.gradient === 'object' && /^#[0-9a-f]{6}$/i.test(a.gradient.from) && /^#[0-9a-f]{6}$/i.test(a.gradient.to)
        ? { from: a.gradient.from, to: a.gradient.to, angle: Math.min(360, Math.max(0, Number(a.gradient.angle) || 0)) }
        : null,
  };
}

export const MAP_FONT = '"IBM Plex Sans", "Segoe UI", Arial, sans-serif';
export const MONO_MAP_FONT = '"JetBrains Mono", Consolas, monospace';

export function getCanvasTheme(theme: ThemeDef, appearance: MapAppearance): ThemeDef {
  if (!appearance.gradient) return theme;
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const a = rgb(appearance.gradient.from), b = rgb(appearance.gradient.to);
  const [r, g, blue] = a.map((v, i) => Math.round((v + b[i]) / 2));
  const isDark = (r * .2126 + g * .7152 + blue * .0722) < 140;
  const canvasBg = `rgb(${r}, ${g}, ${blue})`;
  if (isDark === theme.isDark) return { ...theme, canvasBg };
  return {
    ...theme, isDark, canvasBg, rootBg: isDark ? '#142638' : '#f2f6fa',
    rootBorder: isDark ? '#40617b' : '#8d9fac',
    rootText: isDark ? '#f1f8fe' : '#203346', rootSub: isDark ? '#a5c0d7' : '#53697e',
    text: isDark ? '#ecf5fa' : '#1d2e40', textMuted: isDark ? '#a0b6c8' : '#536b7f',
    surface: isDark ? '#162536' : '#f7fafc', accent: isDark ? '#7cd9f7' : '#246991',
    dotColor: isDark ? 'rgba(175,210,231,.23)' : 'rgba(35,66,89,.21)',
  };
}

export function getRootPaint(theme: ThemeDef, style: MapStyleId) {
  if (style === 'variantA') return { fill: '#f9fbfd', stroke: '#f9fbfd', text: '#263e4d', sub: '#657f8f', radius: 32 };
  if (style === 'topDown' || style === 'bottomUp' || style === 'fishLeft' || style === 'fishRight') return { fill: theme.isDark ? '#eaf2fa' : '#ffffff', stroke: theme.isDark ? '#eaf2fa' : theme.border, text: '#22303d', sub: '#657f8f', radius: 26 };
  if (style === 'minimal') return { fill: theme.canvasBg, stroke: theme.borderStrong, text: theme.text, sub: theme.textMuted, radius: 14 };
  if (style === 'outline' || style === 'blueprint') return { fill: theme.canvasBg, stroke: theme.accent, text: theme.text, sub: theme.textMuted, radius: style === 'blueprint' ? 8 : 26 };
  if (style === 'soft') return { fill: theme.isDark ? '#ecf4fa' : '#ffffff', stroke: theme.isDark ? '#ecf4fa' : theme.border, text: '#26394a', sub: '#688097', radius: 28 };
  if (style === 'neon') return { fill: theme.isDark ? '#111a29' : '#ffffff', stroke: theme.accent, text: theme.isDark ? '#f0faff' : theme.text, sub: theme.accent, radius: 22 };
  // CSS gradients are not used on the vector root, so no bitmap compositing is needed.
  const fill = theme.rootBg.startsWith('#') ? theme.rootBg : theme.isDark ? '#102238' : '#1f65d5';
  return { fill, stroke: theme.rootBorder, text: theme.rootText, sub: theme.rootSub, radius: 22 };
}