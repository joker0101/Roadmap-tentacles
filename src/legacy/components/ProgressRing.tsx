import { useId } from 'react';

export const RING_SIZE = 32;
const R = 13, C = 2 * Math.PI * R;

/** Кольцо подзадач: контур из total частей, закрытые части закрашены. Рисуется внутри SVG с центром (cx, cy). */
export function ProgressRing({ cx, cy, done, total, color, text, live = true }: { cx: number; cy: number; done: number; total: number; color: string; text: string; live?: boolean }) {
  const id = `ring${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const full = done >= total, part = Math.min(1, done / total), seg = C / total;
  // Частей всегда ровно total; у мелких просвет уже, чтобы не съесть кольцо.
  const gap = total > 1 ? Math.min(2.2, seg * .35) : 0;
  // В сохранённой картинке стилей страницы нет, поэтому там цвет задан числом.
  const paint = full ? (live ? 'var(--ok)' : '#34d399') : color;
  const label = `${done}/${total}`;
  return <g data-ring={label} data-segments={total} data-ring-state={full ? 'done' : done ? 'part' : 'empty'} transform={`translate(${cx} ${cy})`} pointerEvents="none" style={live ? { color: paint } : undefined}>
    {gap > 0 && <mask id={id} maskUnits="userSpaceOnUse" x={-20} y={-20} width={40} height={40}><circle r={R} fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="butt" strokeDasharray={`${seg - gap} ${gap}`} strokeDashoffset={-gap / 2} transform="rotate(-90)" /></mask>}
    {live && done > 0 && <circle key={done} r={R} fill="none" stroke={paint} strokeWidth="3" opacity="0" className="ring-pulse" />}
    <circle r={R} fill={paint} fillOpacity=".1" />
    <g mask={gap > 0 ? `url(#${id})` : undefined}>
      <circle r={R} fill="none" stroke={paint} strokeOpacity=".24" strokeWidth="3.2" />
      <circle data-ring-fill r={R} fill="none" stroke={paint} strokeWidth="3.2" strokeLinecap="butt" strokeDasharray={`${C} ${C}`} strokeDashoffset={C * (1 - part)} transform="rotate(-90)" className={live ? 'ring-fill' : undefined} />
    </g>
    <text y={label.length > 4 ? 2.8 : 3.6} textAnchor="middle" fill={full ? paint : text} fontSize={Math.min(10.5, 34 / label.length)} fontWeight="700">{label}</text>
  </g>;
}
