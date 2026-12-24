import { useState, type PointerEvent } from 'react';
import { Droplet } from 'lucide-react';
import type { MapAppearance, ThemeDef } from '../types/mindmap';

type Stop = 'from' | 'to';
type Gradient = NonNullable<MapAppearance['gradient']>;
const cap = (v: number) => Math.min(1, Math.max(0, v));

function hsv(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, n >> 8 & 255, n & 255].map((v) => v / 255);
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return { h: (h * 60 + 360) % 360, s: v ? d / v : 0, v };
}

function hexColor(h: number, s: number, v: number) {
  const channel = (i: number) => {
    const k = (i + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

export function BackgroundPicker({ gradient, theme, onChange }: { gradient: MapAppearance['gradient']; theme: ThemeDef; onChange: (value: Gradient | null) => void }) {
  const [stop, setStop] = useState<Stop>('from');
  const [hint, setHint] = useState({ from: 213, to: 193 });
  const value = gradient ?? { from: theme.canvasBg, to: theme.isDark ? '#16384b' : '#dbe7f4', angle: 135 };
  const { h, s, v } = hsv(value[stop]);
  const hue = s < .01 ? hint[stop] : Math.round(h);
  const updatePlane = (e: PointerEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const saturation = cap((e.clientX - box.left) / box.width);
    const brightness = cap(1 - (e.clientY - box.top) / box.height);
    onChange({ ...value, [stop]: hexColor(hue, saturation, brightness) });
  };

  return (
    <section className="mb-4 rounded-xl border p-2.5" style={{ borderColor: theme.border }}>
      <div className="flex items-center justify-between text-[11px]">
        <span className="flex items-center gap-1.5"><Droplet size={12} style={{ color: theme.accent }} />Градиент фона</span>
        <button type="button" aria-label="Свой градиент фона" aria-pressed={Boolean(gradient)} onClick={() => onChange(gradient ? null : value)} className="rounded-md border px-2 py-1 text-[10px]" style={{ color: gradient ? theme.accent : theme.textMuted, borderColor: gradient ? theme.accent : theme.border }}>{gradient ? 'Включён' : 'Настроить'}</button>
      </div>
      {gradient && (
        <div className="mt-2 space-y-2.5">
          <div className="flex items-center gap-2">
            {(['from', 'to'] as const).map((side) => (
              <button key={side} type="button" aria-pressed={stop === side} onClick={() => { setStop(side); setHint((old) => ({ ...old, [side]: hsv(value[side]).h })); }} className="flex flex-1 items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-[10px]" style={{ borderColor: stop === side ? theme.accent : theme.border }}>
                <span>{side === 'from' ? 'От' : 'До'}</span><span className="font-mono" style={{ color: theme.textMuted }}>{value[side]}</span><span className="size-3 rounded-full border border-white/20" style={{ background: value[side] }} />
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Насыщенность и яркость цвета фона"
            className="relative block h-[76px] w-full touch-none rounded-md border"
            style={{ background: `linear-gradient(0deg, #000, transparent), linear-gradient(90deg, #fff, hsl(${hue} 100% 50%))`, borderColor: theme.border }}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); updatePlane(e); }}
            onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) updatePlane(e); }}
            onKeyDown={(e) => {
              if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
              e.stopPropagation(); e.preventDefault();
              const step = e.shiftKey ? .10 : .02;
              onChange({ ...value, [stop]: hexColor(hue, cap(s + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0)), cap(v + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0))) });
            }}
          >
            <span className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#111]" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: value[stop] }} />
          </button>
          <input aria-label="Тон цвета фона" type="range" min="0" max="359" value={hue} onChange={(e) => {
            const h = +e.target.value;
            setHint((old) => ({ ...old, [stop]: h }));
            onChange({ ...value, [stop]: hexColor(h, s, v) });
          }} className="hue-range block h-2 w-full cursor-pointer" />
          <label className="flex items-center gap-2 text-[10px]" style={{ color: theme.textMuted }}>
            Угол
            <input aria-label="Наклон градиента" type="range" min="0" max="360" step="5" value={value.angle} onChange={(e) => onChange({ ...value, angle: +e.target.value })} className="h-1 min-w-0 flex-1 accent-sky-400" />
            <span className="w-8 text-right font-mono">{value.angle}°</span>
          </label>
          <div className="h-2 rounded-full" aria-hidden="true" style={{ background: `linear-gradient(${value.angle}deg, ${value.from}, ${value.to})` }} />
        </div>
      )}
    </section>
  );
}