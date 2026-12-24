import { Check, Grid2X2, LayoutTemplate, Minus, RotateCcw, Sparkles, X } from 'lucide-react';
import { LayoutMode, MapAppearance, ThemeDef, ThemeId, THEMES, THEME_ORDER } from '../types/mindmap';
import { DEFAULT_APPEARANCE, MAP_LAYOUTS, MAP_PALETTES, MAP_STYLES } from '../utils/mapAppearance';
import { BackgroundPicker } from './BackgroundPicker';
import { StylePreview } from './StylePreview';

interface Props {
  theme: ThemeDef;
  appearance: MapAppearance;
  layoutMode: LayoutMode;
  onTheme: (id: ThemeId) => void;
  onChange: (value: Partial<MapAppearance>) => void;
  onLayout: (mode: LayoutMode) => void;
  onResetPositions: () => void;
  onClose: () => void;
}

export function StylePanel({ theme, appearance, layoutMode, onTheme, onChange, onLayout, onResetPositions, onClose }: Props) {
  return (
    <aside data-testid="style-panel" className="animate-pop-in thin-scroll fixed bottom-16 right-4 top-[104px] z-40 w-[292px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-2xl border p-4 shadow-2xl" style={{ background: theme.isDark ? theme.canvasBg : '#ffffff', borderColor: theme.borderStrong, color: theme.text }} onPointerDown={(e) => e.stopPropagation()}>
      <header className="mb-5 flex items-start justify-between">
        <div><h2 className="text-sm font-semibold">Оформление</h2><p className="mt-1 text-[11px]" style={{ color: theme.textMuted }}>Стиль — только у вас. Расположение — общее.</p></div>
        <button title="Закрыть оформление" onClick={onClose} className="rounded-lg p-1 hover:bg-sky-500/15"><X size={15} /></button>
      </header>

      <h3 className="mb-2.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[.14em]" style={{ color: theme.textMuted }}><LayoutTemplate size={11} />Расположение карты · общее</h3>
      <div className="mb-2 grid grid-cols-2 gap-2">
        {MAP_LAYOUTS.map((l) => {
          const active = layoutMode === l.id;
          return <button key={l.id} onClick={() => onLayout(l.id)} title={l.description} aria-label={`Расположение ${l.label}`} aria-pressed={active} className="relative rounded-xl border p-2 text-left transition-colors" style={{ borderColor: active ? theme.accent : theme.border, background: active ? `${theme.accent}0d` : theme.canvasBg }}>
            {active && <span className="absolute right-1.5 top-1.5" style={{ color: theme.accent }}><Check size={11} /></span>}
            <span className="block text-[11px] font-medium" style={{ color: active ? theme.accent : theme.text }}>{l.label}</span>
          </button>;
        })}
      </div>
      <p className="mb-5 text-[10px] leading-snug" style={{ color: theme.textMuted }}>Меняется у всех участников сразу.</p>

      <h3 className="mb-2.5 text-[10px] font-semibold uppercase tracking-[.14em]" style={{ color: theme.textMuted }}>Цвет пространства · лично</h3>
      <div className="mb-5 flex justify-between gap-1">
        {THEME_ORDER.map((id) => <button key={id} onClick={() => onTheme(id)} title={THEMES[id].label} aria-label={`Тема ${THEMES[id].label}`} aria-pressed={theme.id === id} className="flex h-7 w-7 items-center justify-center rounded-full border-2 transition-shadow hover:ring-2 hover:ring-sky-500/30" style={{ background: THEMES[id].swatch, borderColor: theme.id === id ? theme.accent : theme.borderStrong }}>{theme.id === id && <Check size={13} style={{ color: THEMES[id].text }} />}</button>)}
      </div>
      <BackgroundPicker theme={theme} gradient={appearance.gradient} onChange={(gradient) => onChange({ gradient })} />
      <div className="mb-5 flex items-center justify-between gap-2">
        <span className="text-[11px]">Палитра ветвей</span>
        <div className="flex gap-1.5">
          {MAP_PALETTES.map((palette) => (
            <button key={palette.id} type="button" title={palette.label} aria-label={`Палитра ${palette.label}`} aria-pressed={appearance.palette === palette.id} onClick={() => onChange({ palette: palette.id })} className="size-6 rounded-full border-[1.5px] transition-shadow hover:ring-2 hover:ring-sky-500/25" style={{ background: palette.swatch, borderColor: appearance.palette === palette.id ? theme.accent : theme.borderStrong, boxShadow: appearance.palette === palette.id ? `0 0 0 2px ${theme.canvasBg}, 0 0 0 3px ${theme.accent}` : undefined }} />
          ))}
        </div>
      </div>
      <h3 className="mb-2.5 text-[10px] font-semibold uppercase tracking-[.14em]" style={{ color: theme.textMuted }}>Стиль щупалец и узлов · лично</h3>
      <div className="mb-5 grid grid-cols-2 gap-2">
        {MAP_STYLES.map((s) => {
          const active = appearance.style === s.id;
          return <button key={s.id} onClick={() => onChange({ style: s.id })} title={s.description} aria-label={`Стиль ${s.label}`} aria-pressed={active} className="relative rounded-xl border p-2 text-left transition-colors" style={{ borderColor: active ? theme.accent : theme.border, background: active ? `${theme.accent}0d` : theme.canvasBg }}>
            {active && <span className="absolute right-1.5 top-1.5" style={{ color: theme.accent }}><Check size={11} /></span>}
            <StylePreview style={s.id} theme={theme} />
            <span className="block text-[11px] font-medium" style={{ color: active ? theme.accent : theme.text }}>{s.label}</span>
          </button>;
        })}
      </div>
      <div className="mb-5 space-y-3.5">
        <label className="block text-[11px]"><span className="flex justify-between"><span>Толщина ветвей</span><span className="font-mono" style={{ color: theme.textMuted }}>{Math.round(appearance.branchWidth * 100)}%</span></span><input aria-label="Толщина ветвей" type="range" min=".5" max="2" step=".05" value={appearance.branchWidth} onChange={(e) => onChange({ branchWidth: +e.target.value })} className="mt-2 h-1 w-full accent-sky-400" /></label>
        <label className="block text-[11px]"><span className="flex justify-between"><span>Размер текста</span><span className="font-mono" style={{ color: theme.textMuted }}>{Math.round(appearance.fontScale * 100)}%</span></span><input aria-label="Размер текста" type="range" min=".85" max="1.4" step=".05" value={appearance.fontScale} onChange={(e) => onChange({ fontScale: +e.target.value })} className="mt-2 h-1 w-full accent-sky-400" /></label>
      </div>
      <div className="mb-4 flex items-center justify-between text-[11px]"><span>Разметка фона</span><div className="flex gap-1">{(['dots', 'grid', 'plain'] as const).map((bg) => <button key={bg} title={{ dots: 'Точки', grid: 'Сетка', plain: 'Без сетки' }[bg]} aria-label={{ dots: 'Точки', grid: 'Сетка', plain: 'Без сетки' }[bg]} onClick={() => onChange({ background: bg })} className="flex h-7 w-8 items-center justify-center rounded-lg border" style={{ borderColor: appearance.background === bg ? theme.accent : theme.border, color: appearance.background === bg ? theme.accent : theme.textMuted }}>{bg === 'grid' ? <Grid2X2 size={13} /> : bg === 'dots' ? <span className="text-base leading-none tracking-widest">··</span> : <Minus size={13} />}</button>)}</div></div>
      <div className="space-y-3 border-t pt-3" style={{ borderColor: theme.border }}>
        <label className="flex items-center justify-between text-[11px]"><span className="flex items-center gap-1.5"><Sparkles size={12} />Живое выбранное щупальце</span><input type="checkbox" checked={appearance.animate} onChange={(e) => onChange({ animate: e.target.checked })} className="accent-sky-400" /></label>
        <label className="flex items-center justify-between text-[11px]"><span>Магнитное присоединение</span><input type="checkbox" checked={appearance.magnetic} onChange={(e) => onChange({ magnetic: e.target.checked })} className="accent-sky-400" /></label>
        <label className="flex items-center justify-between text-[11px]"><span>Миниатюры вложений над задачей</span><input aria-label="Миниатюры вложений над задачей" type="checkbox" checked={appearance.thumbnails} onChange={(e) => onChange({ thumbnails: e.target.checked })} className="accent-sky-400" /></label>
      </div>
      <div className="mt-4 space-y-1 border-t pt-3" style={{ borderColor: theme.border }}>
        <button onClick={onResetPositions} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-[11px] hover:bg-sky-500/10"><RotateCcw size={12} /><span>Выровнять задачи автоматически</span></button>
        <button onClick={() => onChange(DEFAULT_APPEARANCE)} className="w-full rounded-lg px-2 py-1.5 text-left text-[11px] hover:bg-sky-500/10" style={{ color: theme.textMuted }}>Сбросить оформление</button>
      </div>
    </aside>
  );
}
