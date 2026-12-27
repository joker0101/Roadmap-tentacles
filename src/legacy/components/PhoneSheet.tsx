// 8.2.0 этап 4Б: лист телефона — ручка, заголовок, ✕ 44px. Видим только на телефоне (globals.css).
import React from 'react';
import { X } from 'lucide-react';

export const PhoneSheetHead: React.FC<{ title: string; onClose: () => void }> = ({ title, onClose }) => (
  <div className="phone-head" data-testid="phone-sheet-head">
    <div className="phone-head-row">
      <h2 className="phone-head-title">{title}</h2>
      <button type="button" aria-label="Закрыть" title="Закрыть" onClick={onClose} className="phone-close">
        <X size={20} />
      </button>
    </div>
  </div>
);

export interface PhoneAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
}

/** Лист «Ещё»: первым рядом (портрет) Календарь, Диаграмма, Стили; ниже — остальные действия. */
export const PhoneMoreSheet: React.FC<{
  theme: { text: string; surface: string; border: string; accent: string };
  title?: string;
  primary: PhoneAction[];
  actions: PhoneAction[];
  onClose: () => void;
}> = ({ theme, title = 'Ещё', primary, actions, onClose }) => (
  <div
    data-testid="phone-more-sheet"
    role="dialog"
    aria-label={title}
    className="phone-sheet phone-more"
    style={{ backgroundColor: theme.surface, color: theme.text, borderColor: theme.border }}
    onPointerDown={(e) => e.stopPropagation()}
  >
    <PhoneSheetHead title={title} onClose={onClose} />
    {primary.length > 0 && (
      <div className="phone-more-grid" data-testid="phone-more-primary">
        {primary.map((a) => (
          <button key={a.id} type="button" data-testid={`more-${a.id}`} onClick={a.onClick} className="phone-more-tile">
            {a.icon}
            <span>{a.label}</span>
          </button>
        ))}
      </div>
    )}
    <div className="phone-more-list">
      {actions.map((a) => (
        <button
          key={a.id}
          type="button"
          data-testid={`more-${a.id}`}
          aria-pressed={a.active === undefined ? undefined : a.active}
          onClick={a.onClick}
          className="phone-more-row"
        >
          {a.icon}
          <span>{a.label}</span>
        </button>
      ))}
    </div>
  </div>
);
