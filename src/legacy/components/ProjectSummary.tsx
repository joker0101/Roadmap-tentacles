import { GitBranch } from 'lucide-react';
import type { ThemeDef } from '../types/mindmap';
import { percentOf, type TaskRollup } from '../utils/mindLayout';
import { TentaclesLogo } from './EuropaLogo';

export function ProjectSummary({ title, stats, projects, hours, theme, onOpenHome }: {
  title: string;
  stats: TaskRollup;
  projects: number;
  hours: number;
  theme: ThemeDef;
  onOpenHome?: () => void;
}) {
  const percent = percentOf(stats);
  return (
    <header aria-label="Сводка проекта" data-testid="project-summary" className="desk-only fixed inset-x-0 top-0 z-30 grid h-10 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b px-3 tabular-nums backdrop-blur-md sm:gap-4 sm:px-5" style={{ background: theme.surface, borderColor: theme.border, color: theme.text }}>
      {/* Left: project name and readiness */}
      <div className="flex min-w-0 items-center gap-2 text-[11px] sm:gap-3">
        <GitBranch size={13} className="hidden shrink-0 sm:block" style={{ color: theme.accent }} />
        <span className="hidden shrink-0 lg:inline" style={{ color: theme.textMuted }}>Сводка</span>
        <span className="hidden min-w-0 truncate text-xs font-semibold md:inline" title={title}>{title}</span>
        <span className="flex shrink-0 items-center gap-2" style={{ color: theme.textMuted }} title={percent === 100 ? 'Проект готов' : `${stats.tasks ? 'Выполнено задач' : 'Готово узлов'}: ${stats.done} из ${stats.total}`}>
          <span role="progressbar" aria-label="Готовность проекта" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1 w-10 overflow-hidden rounded-full sm:w-20" style={{ background: theme.borderStrong }}>
            <span className="block h-full rounded-full transition-[width] duration-300" style={{ width: `${percent}%`, background: theme.accent }} />
          </span>
          <strong className="font-mono font-medium" style={{ color: theme.accent }}>{percent}%</strong>
          <span className="hidden font-mono sm:inline" data-testid="summary-count">{stats.done}/{stats.total}</span>
        </span>
      </div>

      {/* Centre: application brand (clicking opens the Start Screen & Presets) */}
      <button
        type="button"
        onClick={onOpenHome}
        title="Начальный экран и пресеты ТЕНТАКЛИ"
        aria-label="ТЕНТАКЛИ — начальный экран"
        className="desk-only flex select-none items-center gap-2 justify-self-center rounded-full px-2 py-0.5 transition-colors hover:bg-sky-500/10"
      >
        <TentaclesLogo className="tentacles-brand-logo h-7 w-7 shrink-0" interactive />
        <span className="tentacles-wordmark text-[13px] leading-none sm:text-[15px]">ТЕНТАКЛИ</span>
      </button>

      {/* Right: work counters */}
      <div className="flex min-w-0 items-center justify-end gap-3 text-[11px] sm:gap-4" style={{ color: theme.textMuted }}>
        <span className="hidden shrink-0 sm:inline">В работе <strong style={{ color: theme.text }}>{stats.inProgress}</strong></span>
        <span className="hidden shrink-0 sm:inline">Вопросы <strong style={{ color: stats.blocked ? (theme.isDark ? '#fda4af' : '#a31741') : theme.text }}>{stats.blocked}</strong></span>
        {hours > 0 && <span className="hidden shrink-0 lg:inline">Оценка: {hours} ч</span>}
        <span className="hidden shrink-0 md:inline">Центры: {projects}</span>
      </div>
    </header>
  );
}
