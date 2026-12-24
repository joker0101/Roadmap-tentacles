import React, { useEffect } from 'react';
import { HardDrive, Keyboard, MousePointerClick, X } from 'lucide-react';
import { ThemeDef } from '../types/mindmap';

interface ShortcutsModalProps {
  isOpen: boolean;
  theme: ThemeDef;
  onClose: () => void;
}

const KEYS: Array<[string, string]> = [
  ['1 клик', 'Выделить ветку и открыть панель'],
  ['2 клика / Пробел', 'Редактировать текст ветки'],
  ['Tab', 'Добавить дочернюю ветку сбоку'],
  ['Shift + Tab', 'Ветка слева (от центра)'],
  ['Enter', 'Добавить соседнюю ветку ниже'],
  ['Shift + Enter', 'Добавить соседнюю ветку выше'],
  ['Delete / Backspace', 'Удалить выделенную ветку'],
  ['Стрелки', 'Переход между ветками'],
  ['Alt + ↑ / ↓', 'Поменять ветки местами'],
  ['Ctrl + Z / Ctrl + Y', 'Отменить / вернуть действие'],
  ['Ctrl + D', 'Дублировать ветку'],
  ['Ctrl + S', 'Сохранить карту в JSON на ПК'],
  ['Ctrl + K', 'Команды, карты и узлы'],
  ['Ctrl + F', 'Найти и подсветить на карте'],
  ['N', 'Новый узел внутри выделенного'],
  ['F', 'Вписать карту в экран'],
  ['Ctrl + V', 'Прикрепить скриншот или файл из буфера'],
  ['Тянуть фон', 'Двигать холст'],
  ['Колёсико мыши', 'Приблизить / отдалить'],
  ['Тянуть ветку', 'Переместить в другую ветку'],
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  isOpen,
  theme,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={onClose}
        className="animate-fade-in fixed inset-0 bg-black/55 backdrop-blur-[2px]"
      />
      <div
        className="animate-pop-in thin-scroll relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border backdrop-blur-md"
        style={{
          backgroundColor: theme.surface,
          borderColor: theme.borderStrong,
          boxShadow: theme.shadow,
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: theme.border }}
        >
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4" style={{ color: theme.accent }} />
            <h2 className="text-sm font-semibold" style={{ color: theme.text }}>
              Как работать с картой (как в IOctopus)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-sky-500/15"
            style={{ color: theme.textMuted }}
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div
            className="flex items-start gap-2.5 rounded-xl border p-3"
            style={{
              borderColor: theme.border,
              backgroundColor: theme.isDark ? 'rgba(56,189,248,0.06)' : 'rgba(14,165,233,0.07)',
            }}
          >
            <MousePointerClick className="mt-0.5 h-4 w-4 shrink-0" style={{ color: theme.accent }} />
            <p className="leading-relaxed" style={{ color: theme.text }}>
              Главное правило: <strong>1 клик</strong> — выделили ветку, <strong>2 клика</strong> (или{' '}
              <strong>Пробел</strong>) — пишете текст. Нажмите <strong>Enter</strong> или{' '}
              <strong>Tab</strong>, чтобы закончить ввод, а затем ещё раз — чтобы создать новую ветку.
              Клик по кружку статуса сразу меняет его (<em>План → В работе → Готово → Вопрос</em>).
              Правый клик по ветке открывает меню.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {KEYS.map(([key, desc]) => (
              <div
                key={key}
                className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
                style={{ borderColor: theme.border }}
              >
                <span className="text-[11px]" style={{ color: theme.textMuted }}>
                  {desc}
                </span>
                <kbd
                  className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium"
                  style={{
                    backgroundColor: theme.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)',
                    color: theme.text,
                  }}
                >
                  {key}
                </kbd>
              </div>
            ))}
          </div>

          <div className="flex items-start gap-2.5 text-[11px]" style={{ color: theme.textMuted }}>
            <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <p className="leading-relaxed">
              Все правки автоматически сохраняются в браузере. В меню <strong style={{ color: theme.text }}>Файл</strong>{' '}
              можно привязать локальный <code style={{ color: theme.accent }}>.json</code> (Chrome/Edge перезаписывают его по{' '}
              <code style={{ color: theme.accent }}>Ctrl+S</code>), открыть старый JSON-файл дорожной карты, а также скачать карту в{' '}
              <strong style={{ color: theme.text }}>PNG</strong>, <strong style={{ color: theme.text }}>SVG</strong> или{' '}
              <strong style={{ color: theme.text }}>Markdown</strong>.
            </p>
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: theme.textMuted }}>
            Сворачивание идёт как рост дерева наоборот: у дальнего уровня исчезают подписи,
            полоска втягивается к щупальцу, щупальце уходит в родителя; затем уровень выше и
            последней — главная ветвь. Разворачивание — ствол, ветки, почки, листья.
          </p>
          <p className="text-[11px] leading-relaxed" style={{ color: theme.textMuted }}>
            К каждой задаче можно прикрепить файлы, картинки и снимки буфера обмена через Ctrl+V.
            Вложения видны в заметке: миниатюра, просмотр, скачивание и удаление. Данные остаются
            в локальной карте и сохраняются в JSON; картинки автоматически сжимаются.
          </p>
          <p className="text-[11px] leading-relaxed" style={{ color: theme.textMuted }}>
            При перетаскивании двигаются настоящая задача и её подветви. Подведите курсор к другой задаче:
            щупальце переключится на неё. Отдалите курсор, чтобы вернуть исходную связь; отпустите,
            чтобы закрепить положение и вложенность. Escape отменяет перенос. Кнопка под головой
            скрывает всю карту, сохраняя раскрытие внутренних ветвей.
          </p>
          <p className="text-[11px] leading-relaxed" style={{ color: theme.textMuted }}>
            В палитре справа сверху доступны стили, фон, толщина ветвей, размер текста и автоматическое
            выравнивание. Живое движение выбранной ветви и магнит можно отключить там же.
            Стрелка вправо обозначает статус «В работе».
          </p>
        </div>
      </div>
    </div>
  );
};
