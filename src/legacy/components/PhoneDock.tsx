// 8.2.0 этап 4Б: нижняя панель телефона. Портрет — 5 пунктов; ландшафт — все 8 в ряд.
import React from 'react';
import { Brain, CalendarDays, ChartGantt, GitBranchPlus, ListPlus, MessageSquare, MoreHorizontal, Palette } from 'lucide-react';

interface DockTheme { surface: string; border: string; text: string; accent: string }

interface PhoneDockProps {
  theme: DockTheme;
  portrait: boolean;
  onAddBranch: () => void;
  onAddTask: () => void;
  onAi: () => void;
  onChat: () => void;
  onCalendar: () => void;
  onGantt: () => void;
  onStyle: () => void;
  onMore: () => void;
}

export const PhoneDock: React.FC<PhoneDockProps> = ({ theme, portrait, onAddBranch, onAddTask, onAi, onChat, onCalendar, onGantt, onStyle, onMore }) => {
  const items = [
    { id: 'branch', label: '+ Ветка', icon: <GitBranchPlus size={18} />, run: onAddBranch, landscapeOnly: false },
    { id: 'task', label: '+ Задача', icon: <ListPlus size={18} />, run: onAddTask, landscapeOnly: false },
    { id: 'ai', label: 'ИИ', icon: <Brain size={18} />, run: onAi, landscapeOnly: false },
    { id: 'chat', label: 'Чат', icon: <MessageSquare size={18} />, run: onChat, landscapeOnly: false },
    { id: 'calendar', label: 'Календарь', icon: <CalendarDays size={18} />, run: onCalendar, landscapeOnly: true },
    { id: 'gantt', label: 'Диаграмма', icon: <ChartGantt size={18} />, run: onGantt, landscapeOnly: true },
    { id: 'style', label: 'Стили', icon: <Palette size={18} />, run: onStyle, landscapeOnly: true },
  ];
  const shown = items.filter((i) => !portrait || !i.landscapeOnly);
  return (
    <nav aria-label="Нижняя панель" data-testid="phone-dock" className="phone-dock" style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }}>
      {shown.map((i) => (
        <button key={i.id} type="button" data-testid={`dock-${i.id}`} onClick={i.run} style={{ color: theme.text }}>
          {i.icon}
          <span>{i.label}</span>
        </button>
      ))}
      <button type="button" data-testid="dock-more" onClick={onMore} style={{ color: theme.text }}>
        <MoreHorizontal size={18} />
        <span>Ещё</span>
      </button>
    </nav>
  );
};
