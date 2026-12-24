import type { MapStyleId, ThemeDef } from '../types/mindmap';
import { getRootPaint } from '../utils/mapAppearance';

export function StylePreview({ style, theme }: { style: MapStyleId; theme: ThemeDef }) {
  const root = getRootPaint(theme, style);
  const rose = '#ee91b0', teal = '#55c3ba';
  if (style === 'topDown' || style === 'bottomUp') {
    return <svg viewBox="0 0 116 54" className="h-[54px] w-full" aria-hidden="true">
      <g transform={style === 'bottomUp' ? 'translate(0 54) scale(1 -1)' : undefined}>
        <rect x="40" y="4" width="36" height="11" rx="5.5" fill={root.fill} />
        {([26, 64] as const).map((x, i) => {
          const color = i === 0 ? rose : teal;
          return <g key={x} stroke={color} strokeWidth="1.4" fill="none" strokeLinecap="round">
            <path d={`M${i === 0 ? 49 : 67} 15 V22 Q${i === 0 ? '49 28 43 28' : '67 28 73 28'}`} />
            <rect x={x} y="25" width="28" height="7" rx="2.5" fill={theme.canvasBg} />
            <path d={`M${x + 3} 33v10q0 3 3 3h6 M${x + 16} 43h9`} />
          </g>;
        })}
      </g>
    </svg>;
  }
  if (style === 'fishLeft' || style === 'fishRight') {
    return <svg viewBox="0 0 116 54" className="h-[54px] w-full" aria-hidden="true">
      <g transform={style === 'fishLeft' ? 'translate(116 0) scale(-1 1)' : undefined}>
        <path d="M36 28H108" fill="none" stroke={theme.accent} strokeWidth="1.65" strokeLinecap="round" />
        <path d="M45 28C52 25 55 13 65 13H77M74 28C81 24 85 10 94 10H106" fill="none" stroke={rose} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M45 28C52 31 55 43 65 43H77M74 28C81 32 85 45 94 45H106" fill="none" stroke={teal} strokeWidth="1.5" strokeLinecap="round" />
        <rect x="7" y="21" width="30" height="14" rx="7" fill={root.fill} />
      </g>
    </svg>;
  }

  const technical = style === 'blueprint';
  const outline = technical || style === 'outline';
  const thin = technical || outline || style === 'minimal';
  return <svg viewBox="0 0 116 54" className="h-[54px] w-full" aria-hidden="true">
    {technical && <path d="M8 9H106M8 27H106M8 45H106 M17 7V47M35 7V47M53 7V47M71 7V47M89 7V47" stroke={theme.accent} strokeWidth=".35" opacity=".42" />}
    <path d="M35 27C57 27 54 13 75 13H103" fill="none" stroke={technical ? theme.accent : rose} strokeWidth={thin ? 1.15 : 2.1} strokeLinecap="round" />
    <path d="M35 27C57 27 54 42 75 42H103" fill="none" stroke={technical ? theme.accent : teal} strokeWidth={thin ? 1.15 : 2.1} strokeLinecap="round" />
    <rect x="6" y="17" width="35" height="21" rx={technical ? 2 : style === 'variantA' ? 10 : 7} fill={root.fill} stroke={root.stroke} strokeWidth={style === 'neon' ? 1.6 : .8} />
    <path d="M14 27.5h18" stroke={root.sub} strokeWidth="1.5" strokeLinecap="round" />
    {(outline || style === 'soft') && <><rect x="75" y="7" width="28" height="12" rx={technical ? 1 : 4} fill={theme.canvasBg} stroke={technical ? theme.accent : rose} strokeWidth=".9" /><rect x="75" y="36" width="28" height="12" rx={technical ? 1 : 4} fill={theme.canvasBg} stroke={technical ? theme.accent : teal} strokeWidth=".9" /></>}
  </svg>;
}