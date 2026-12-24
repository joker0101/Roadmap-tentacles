import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { MapBackground, ThemeDef } from '../types/mindmap';

/** Фоны карты: бесшовные плитки, нарисованные линиями. Картинок нет, поэтому сеть не нужна и масштаб любой. */
export const MAP_BACKGROUNDS: Array<{ id: MapBackground; label: string; hint: string }> = [
  { id: 'dots', label: 'Точки', hint: 'Лёгкая точечная разметка' },
  { id: 'grid', label: 'Сетка', hint: 'Ровная клетка' },
  { id: 'blueprint', label: 'Чертёж', hint: 'Клетка, оси и размерные метки' },
  { id: 'space', label: 'Космос', hint: 'Ракеты, планеты, спутники и созвездия' },
  { id: 'organic', label: 'Органика', hint: 'Плавные волны и пузырьки' },
  { id: 'circuit', label: 'Схема', hint: 'Дорожки и контакты печатной платы' },
  { id: 'paper', label: 'Бумага', hint: 'Волокна и линовка' },
  { id: 'dark-plain', label: 'Глубокий', hint: 'Однотонный тёмный' },
  { id: 'plain', label: 'Чистый', hint: 'Без рисунка' },
];

const TILES: Partial<Record<MapBackground, { size: number; opacity: number; art: ReactNode }>> = {
  blueprint: { size: 160, opacity: .1, art: <>
    <path d="M20 0V160M40 0V160M60 0V160M80 0V160M100 0V160M120 0V160M140 0V160M0 20H160M0 40H160M0 60H160M0 80H160M0 100H160M0 120H160M0 140H160" strokeWidth=".5" />
    <path d="M160 0H0V160" strokeWidth="1.4" />
    <path d="M80 74V86M74 80H86" strokeWidth="1.2" /><circle cx="80" cy="80" r="3.4" strokeWidth=".9" />
    <path d="M20 150H60M20 147V153M60 147V153M150 100V140M147 100H153M147 140H153" strokeWidth=".9" />
  </> },
  space: { size: 460, opacity: .12, art: <>
    {/* ракета */}
    <g transform="translate(92 96) rotate(32)"><path d="M0-42C13-28 15-8 11 16H-11C-15-8-13-28 0-42ZM-11 2-23 18-20 28-10 17M11 2 23 18 20 28 10 17M-6 16-4 24H4L6 16M-4 28 0 42 4 28" /><circle r="5.5" cy="-14" /></g>
    {/* планета с кольцом */}
    <g transform="translate(338 92)"><circle r="27" /><path d="M-25-10C-46 4-48 15-32 14-8 12 26-3 40-15 48-23 40-27 23-15" /><path d="M-18-20C-6-15 9-15 19-19M-24 12C-8 18 10 17 24 11" opacity=".6" /></g>
    {/* спутник */}
    <g transform="translate(196 262) rotate(-24)"><rect x="-10" y="-14" width="20" height="28" rx="3" /><path d="M-10 0H-18M10 0H18M-46-9H-18V9H-46ZM18-9H46V9H18ZM-32-9V9M32-9V9M0-14V-23M-7-29C-5-23 5-23 7-29" /><circle cy="-29" r="1.6" /></g>
    {/* луна с кратерами */}
    <g transform="translate(82 372)"><circle r="21" /><circle cx="-7" cy="-6" r="5" /><circle cx="8" cy="4" r="3.6" /><circle cx="-4" cy="10" r="2.4" /></g>
    {/* малая ракета */}
    <g transform="translate(364 338) rotate(-38) scale(.72)"><path d="M0-34C10-23 12-6 9 14H-9C-12-6-10-23 0-34ZM-9 3-18 15-9 14M9 3 18 15 9 14M-3 19V27M3 19V27M0 22V34" /><circle r="4.5" cy="-10" /></g>
    {/* созвездия */}
    <path d="M176 60 208 42 238 66 262 46M208 42 214 92M250 196 288 212 318 190 352 214 396 200M288 212 296 252M168 396 198 424 240 408 266 430M240 408 252 372" strokeWidth=".8" strokeDasharray="2 4" />
    {[[176, 60], [208, 42], [238, 66], [262, 46], [214, 92], [250, 196], [288, 212], [318, 190], [352, 214], [396, 200], [296, 252], [168, 396], [198, 424], [240, 408], [266, 430], [252, 372]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.3" fill="currentColor" stroke="none" />)}
    {[[30, 30], [142, 178], [32, 232], [426, 40], [424, 268], [310, 412], [128, 300], [436, 430], [30, 444], [280, 132]].map(([x, y]) => <path key={`${x}${y}`} d={`M${x} ${y - 5}V${y + 5}M${x - 5} ${y}H${x + 5}`} strokeWidth=".9" />)}
  </> },
  organic: { size: 240, opacity: .1, art: <>
    <path d="M0 40C40 10 80 10 120 40S200 70 240 40M0 100C40 70 80 70 120 100S200 130 240 100M0 160C40 130 80 130 120 160S200 190 240 160M0 220C40 190 80 190 120 220S200 250 240 220M0-20C40-50 80-50 120-20S200 10 240-20" strokeWidth="1.4" />
    <circle cx="60" cy="52" r="7" /><circle cx="78" cy="60" r="3" /><circle cx="180" cy="98" r="9" /><circle cx="160" cy="90" r="3.4" /><circle cx="62" cy="174" r="5" /><circle cx="186" cy="212" r="6" /><circle cx="200" cy="202" r="2.4" />
  </> },
  circuit: { size: 240, opacity: .1, art: <>
    <path d="M0 40H56L80 64V120M0 200H40L64 176V152M240 40H184L160 64V88M240 200H200L176 176V152M120 0V40L144 64M120 240V200L96 176M80 120H104M136 120H200L216 104V72M24 72V128L40 144M0 96H24M240 96H216" strokeWidth="1.3" />
    <rect x="104" y="100" width="32" height="40" rx="3" /><path d="M98 108H104M98 132H104M136 108H142M136 132H142M112 94V100M128 94V100M112 140V146M128 140V146" />
    {[[80, 64], [64, 152], [160, 88], [176, 152], [144, 64], [96, 176], [216, 72], [40, 144], [200, 120]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3.6" />)}
  </> },
  paper: { size: 256, opacity: .09, art: <>
    <path d="M0 32H256M0 64H256M0 96H256M0 128H256M0 160H256M0 192H256M0 224H256M0 256H256" strokeWidth=".7" />
    <path d="M18 14C26 10 34 16 42 12M88 46C94 54 104 50 108 58M190 20C198 26 208 20 216 28M150 82C158 76 164 86 174 80M36 112C40 122 52 118 56 126M220 106C214 114 226 120 220 130M96 146C106 142 110 152 120 148M178 174C184 182 196 176 202 184M20 206C30 200 36 210 46 206M130 212C136 222 148 216 154 224M226 238C234 232 240 242 248 238M70 236C78 242 88 236 94 244" strokeWidth="1" />
    {[[60, 22], [132, 38], [240, 52], [28, 84], [118, 112], [196, 140], [70, 178], [152, 194], [238, 172], [110, 22], [14, 150], [172, 246]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.1" fill="currentColor" stroke="none" />)}
  </> },
};

/** Плитка фона для <defs> и прямоугольник с ней. scale нужен для маленького образца в галерее. */
export function MapBackdrop({ background, theme, id, x, y, w, h, scale = 1, boost = 1 }: { background: MapBackground; theme: ThemeDef; id: string; x: number; y: number; w: number; h: number; scale?: number; boost?: number }) {
  if (background === 'plain') return null;
  if (background === 'dark-plain') return <rect x={x} y={y} width={w} height={h} fill="#02060e" fillOpacity={theme.isDark ? .5 : .07} pointerEvents="none" data-background={background} />;
  const tile = TILES[background], size = tile?.size ?? 28;
  return <g pointerEvents="none" data-background={background}>
    <defs><pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse" patternTransform={scale === 1 ? undefined : `scale(${scale})`}>
      {tile ? <g fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" color={theme.isDark ? '#a5c8ff' : '#1e3a6b'} opacity={Math.min(1, tile.opacity * boost)}>{tile.art}</g>
        : background === 'grid' ? <path d="M 28 0 H 0 V 28" fill="none" stroke={theme.dotColor} strokeWidth="1" /> : <circle cx="1.2" cy="1.2" r="1.15" fill={theme.dotColor} />}
    </pattern></defs>
    <rect x={x} y={y} width={w} height={h} fill={`url(#${id})`} />
  </g>;
}

export function BackgroundGallery({ value, theme, onPick }: { value: MapBackground; theme: ThemeDef; onPick: (id: MapBackground) => void }) {
  return <div role="radiogroup" aria-label="Фон карты" data-testid="background-gallery" className="grid grid-cols-3 gap-2">
    {MAP_BACKGROUNDS.map((b) => {
      const active = b.id === value;
      return <button key={b.id} type="button" role="radio" aria-checked={active} title={b.hint} data-testid={`background-${b.id}`} onClick={() => onPick(b.id)} className="relative overflow-hidden rounded-xl border text-left transition-colors hover:border-sky-400/60" style={{ borderColor: active ? theme.accent : theme.border, background: theme.canvasBg }}>
        <svg viewBox="0 0 80 52" className="block h-[52px] w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><MapBackdrop background={b.id} theme={theme} id={`sample-${b.id}`} x={0} y={0} w={80} h={52} scale={b.id === 'space' ? .3 : b.id === 'dots' || b.id === 'grid' ? .5 : .42} boost={5} /></svg>
        {active && <span className="absolute right-1 top-1 rounded-full p-0.5" style={{ color: theme.accent, background: theme.canvasBg }}><Check size={10} /></span>}
        <span className="block px-1.5 pb-1 pt-0.5 text-[10.5px]" style={{ color: active ? theme.accent : theme.text }}>{b.label}</span>
      </button>;
    })}
  </div>;
}
