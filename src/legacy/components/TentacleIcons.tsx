import type { CSSProperties, ReactNode } from 'react';

/**
 * Hand-drawn icon family in the ТЕНТАКЛИ logo language: rounded tentacle curves,
 * two-tone depth (solid stroke + translucent echo), glowing eyes / cores.
 * Each renderer draws inside a 24×24 box using the supplied branch colour.
 */
export type TentacleArtId =
  | 'octopus' | 'tentacle' | 'wave' | 'bathyscaphe' | 'reactor' | 'ice'
  | 'depth' | 'sonar' | 'jupiter' | 'bubbles' | 'anchor' | 'compass'
  | 'crystal' | 'current';

const echo = (color: string): CSSProperties => ({ opacity: .38 });

export const TENTACLE_ART: Record<TentacleArtId, (color: string) => ReactNode> = {
  octopus: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.6c4 0 6.4 2.9 6.4 6.4 0 2.5-1.5 4.2-3 5-1 .6-2.2.6-3.4.6s-2.4 0-3.4-.6c-1.5-.8-3-2.5-3-5 0-3.5 2.4-6.4 6.4-6.4Z" />
      <path style={echo(c)} d="M8.4 6.4c1-1.2 2.2-1.8 3.6-1.9" />
      <path d="M8.6 15.4c-1 1.6-2.2 2.6-3.8 3.2M11 16c-.3 1.8-.9 3-1.9 4M13 16c.3 1.8.9 3 1.9 4M15.4 15.4c1 1.6 2.2 2.6 3.8 3.2" />
      <circle cx="9.8" cy="10" r="1" fill={c} stroke="none" />
      <circle cx="14.2" cy="10" r="1" fill={c} stroke="none" />
    </g>
  ),
  tentacle: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round">
      <path d="M5 4c6 1 9 4 9 8s-3 6.5-7 8" />
      <path style={echo(c)} d="M8 5.5c4.4 1.2 6.6 3.6 6.6 6.6" />
      <circle cx="10.5" cy="8" r=".9" fill={c} stroke="none" />
      <circle cx="12.6" cy="11" r=".9" fill={c} stroke="none" />
      <circle cx="12.4" cy="14.4" r=".9" fill={c} stroke="none" />
      <circle cx="10.4" cy="17.4" r=".9" fill={c} stroke="none" />
    </g>
  ),
  wave: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round">
      <path d="M3 8c2.4-2.4 4.6-2.4 7 0s4.6 2.4 7 0 3-1.6 4-.6" />
      <path style={echo(c)} d="M3 12.5c2.4-2.4 4.6-2.4 7 0s4.6 2.4 7 0 3-1.6 4-.6" />
      <path d="M3 17c2.4-2.4 4.6-2.4 7 0s4.6 2.4 7 0 3-1.6 4-.6" />
    </g>
  ),
  bathyscaphe: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="10" r="6" />
      <circle cx="12" cy="10" r="2.4" style={echo(c)} />
      <circle cx="12" cy="10" r="1" fill={c} stroke="none" />
      <path d="M7 15.5 5.5 20M17 15.5 18.5 20M12 16v4" />
      <path style={echo(c)} d="M8.6 6.6c1-1 2.2-1.5 3.4-1.5" />
    </g>
  ),
  reactor: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round">
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.2" fill={c} stroke="none" />
      <path d="M12 5v2.4M12 16.6V19M5 12h2.4M16.6 12H19M7.2 7.2l1.7 1.7M15.1 15.1l1.7 1.7M16.8 7.2l-1.7 1.7M8.9 15.1l-1.7 1.7" style={echo(c)} />
    </g>
  ),
  ice: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l7 4v10l-7 4-7-4V7l7-4Z" />
      <path style={echo(c)} d="M12 3v18M5 7l14 10M19 7L5 17" />
      <path d="M12 8.5l2.6 1.5v3L12 14.5 9.4 13v-3L12 8.5Z" fill={c} stroke="none" opacity=".55" />
    </g>
  ),
  depth: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round">
      <path d="M4 15a8 8 0 0 1 16 0" />
      <path d="M12 15l3.4-4.4" />
      <circle cx="12" cy="15" r="1.3" fill={c} stroke="none" />
      <path style={echo(c)} d="M6.5 15h1.6M12 9.4V11M17.5 15h-1.6" />
      <circle cx="7" cy="19" r=".9" fill={c} stroke="none" />
      <circle cx="12" cy="19.6" r=".9" fill={c} stroke="none" />
      <circle cx="17" cy="19" r=".9" fill={c} stroke="none" />
    </g>
  ),
  sonar: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round">
      <circle cx="12" cy="12" r="1.4" fill={c} stroke="none" />
      <path d="M15.2 8.8a4.5 4.5 0 0 1 0 6.4" />
      <path style={echo(c)} d="M17.8 6.2a8.2 8.2 0 0 1 0 11.6" />
      <path d="M8.8 15.2a4.5 4.5 0 0 1 0-6.4" />
      <path style={echo(c)} d="M6.2 17.8a8.2 8.2 0 0 1 0-11.6" />
    </g>
  ),
  jupiter: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round">
      <circle cx="12" cy="12" r="7.5" />
      <path style={echo(c)} d="M5.4 9.4h13.2M4.6 12.6h14.8M6.4 15.6h11.2" />
      <ellipse cx="14.6" cy="13.6" rx="2" ry="1.2" fill={c} stroke="none" opacity=".7" />
    </g>
  ),
  bubbles: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.6" strokeLinecap="round">
      <circle cx="9" cy="14" r="4.4" />
      <circle cx="16.4" cy="8.4" r="2.8" style={echo(c)} />
      <circle cx="17.4" cy="16.4" r="1.7" />
      <path style={echo(c)} d="M7.2 12.4c.5-.8 1.2-1.3 2-1.5" />
    </g>
  ),
  anchor: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="5.4" r="2" />
      <path d="M12 7.4V19M8 10h8" />
      <path d="M4.6 13.4c.6 3.4 3.6 5.6 7.4 5.6s6.8-2.2 7.4-5.6" />
      <path style={echo(c)} d="M4.6 13.4l2 .6M19.4 13.4l-2 .6" />
    </g>
  ),
  compass: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="8" />
      <path d="M15.4 8.6l-2 4.8-4.8 2 2-4.8 4.8-2Z" fill={c} stroke="none" opacity=".75" />
      <path style={echo(c)} d="M12 4v1.6M12 18.4V20M4 12h1.6M18.4 12H20" />
    </g>
  ),
  crystal: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 4h8l4 5-8 11L4 9l4-5Z" />
      <path style={echo(c)} d="M4 9h16M8 4l4 5 4-5M12 9v11" />
    </g>
  ),
  current: (c) => (
    <g fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8c4 0 6 2 8 4s4 4 8 4" />
      <path d="M16.6 13.4 20 16l-3.4 2.6" />
      <path style={echo(c)} d="M4 12c3 0 4.6 1.2 6.2 2.8M4 16c2 0 3.2.6 4.4 1.6" />
    </g>
  ),
};

export const TENTACLE_ICON_LABELS: Array<[TentacleArtId, string]> = [
  ['octopus', 'Осьминог Тентакли'],
  ['tentacle', 'Щупальце'],
  ['wave', 'Волна океана'],
  ['bathyscaphe', 'Батискаф'],
  ['reactor', 'Энергоядро'],
  ['ice', 'Кристалл льда'],
  ['depth', 'Глубиномер'],
  ['sonar', 'Сонар'],
  ['jupiter', 'Газовый гигант'],
  ['bubbles', 'Пузырьки'],
  ['anchor', 'Якорь'],
  ['compass', 'Компас курса'],
  ['crystal', 'Кристалл'],
  ['current', 'Течение'],
];

export function TentacleArt({ name, size = 16, color = 'currentColor' }: { name: TentacleArtId; size?: number; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      {TENTACLE_ART[name](color)}
    </svg>
  );
}
