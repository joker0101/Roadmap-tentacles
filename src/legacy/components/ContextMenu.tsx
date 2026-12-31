import React, { useEffect } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Brain,
  Copy,
  FileText,
  FoldHorizontal,
  GitBranchPlus,
  Globe,
  Link2,
  Palette,
  Paperclip,
  CheckSquare,
  Pencil,
  Trash2,
  UnfoldHorizontal,
} from 'lucide-react';
import {
  ALL_STATUS_ORDER,
  MindNode,
  NODE_STATUS_META,
  NodeStatus,
  ThemeDef,
} from '../types/mindmap';
import { StatusGlyph } from './StatusGlyph';

interface ContextMenuProps {
  x: number;
  y: number;
  node: MindNode;
  isRoot: boolean;
  isLevel1: boolean;
  isBalanced: boolean;
  theme: ThemeDef;
  onClose: () => void;
  onEdit: () => void;
  onAddChild: () => void;
  onAddSibling: () => void;
  onAddSiblingBefore: () => void;
  onAttach: () => void;
  onSetStatus: (status: NodeStatus) => void;
  onToggleNote: () => void;
  onStartLink: () => void;
  onFlipSide: () => void;
  onToggleCollapse: () => void;
  onCollapseSubtree: () => void;
  onExpandSubtree: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onAi: () => void;
  /** 8.08: мозговой штурм — общее окно с превью. */
  onAiBuild?: (kind: 'brainstorm') => void;
  /** Описание узла и задачи из текста — прежняя модалка. */
  onDescribe?: () => void;
  onIcon: () => void;
  onTranslate: (kind: 'node' | 'tasks' | 'map') => void;
  isCenter: boolean;
  /** 8.08: «Добавить задачу» — открыть заметку узла с фокусом в поле задачи. */
  onAddTask?: () => void;
  /** 8.08: меню открыто долгим нажатием на касании. */
  touch?: boolean;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  node,
  isRoot,
  isLevel1,
  isBalanced,
  theme,
  onClose,
  onEdit,
  onAddChild,
  onAddSibling,
  onAddSiblingBefore,
  onAttach,
  onSetStatus,
  onToggleNote,
  onStartLink,
  onFlipSide,
  onToggleCollapse,
  onCollapseSubtree,
  onExpandSubtree,
  onDuplicate,
  onDelete,
  onAi,
  onAiBuild,
  onDescribe,
  onIcon,
  onTranslate,
  isCenter,
  onAddTask,
  touch,
}) => {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const menuW = 224;
  // 8.09 · П1: высота меню ограничена экраном (и в стиле, и в расчёте позиции) — низ не уходит за viewport.
  const menuH = Math.min(600, vh - 16);
  const left = Math.min(x, vw - menuW - 10);
  const top = Math.max(8, Math.min(y, vh - menuH - 8));

  const item = (
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    shortcut?: string,
    danger?: boolean
  ) => (
    <button
      type="button"
      onClick={() => {
        onClose();
        onClick();
      }}
      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
        danger ? 'text-rose-400 hover:bg-rose-500/15' : 'hover:bg-sky-500/15'
      }`}
      style={danger ? undefined : { color: theme.text }}
    >
      <span className="flex items-center gap-2">
        <span style={danger ? undefined : { color: theme.textMuted }}>{icon}</span>
        <span>{label}</span>
      </span>
      {shortcut && (
        <span className="font-mono text-[10px]" style={{ color: theme.textMuted }}>
          {shortcut}
        </span>
      )}
    </button>
  );

  const sep = <div className="my-1 border-t" style={{ borderColor: theme.border }} />;

  return (
    <div
      data-testid="context-menu"
      data-touch={touch ? 'true' : 'false'}
      className="animate-pop-in thin-scroll fixed z-50 w-[224px] overflow-y-auto rounded-xl border p-1.5 backdrop-blur-md select-none"
      style={{
        left,
        top,
        maxHeight: `${menuH}px`,
        backgroundColor: theme.surface,
        borderColor: theme.borderStrong,
        boxShadow: theme.shadow,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {item(touch ? 'Редактировать' : 'Изменить текст', <Pencil className="h-3.5 w-3.5" />, onEdit, touch ? undefined : 'Пробел')}
      {onAddTask && item('Добавить задачу', <CheckSquare className="h-3.5 w-3.5" />, onAddTask)}
      {node.kind !== 'sticker' && item('Добавить ветку', <GitBranchPlus className="h-3.5 w-3.5" />, onAddChild, 'Tab')}
      {!isRoot && <>
        {item('Добавить сверху', <ArrowUp className="h-3.5 w-3.5" />, onAddSiblingBefore, 'Shift+Enter')}
        {item('Добавить снизу', <ArrowDown className="h-3.5 w-3.5" />, onAddSibling, 'Enter')}
      </>}

      {!isRoot && (
        <>
          {sep}
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[10px]" style={{ color: theme.textMuted }}>
              Статус
            </span>
            <div className="flex items-center gap-0.5">
              {ALL_STATUS_ORDER.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    onSetStatus(st);
                    onClose();
                  }}
                  title={NODE_STATUS_META[st].label}
                  className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-sky-500/20 ${
                    node.status === st ? 'bg-sky-500/25' : ''
                  }`}
                >
                  <StatusGlyph status={st} isDark={theme.isDark} size={14} />
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {sep}
      {item(
        node.note ? 'Открыть заметку' : 'Добавить заметку',
        <FileText className="h-3.5 w-3.5" />,
        onToggleNote
      )}
      {!isRoot &&
        item('Прикрепить файл', <Paperclip className="h-3.5 w-3.5" />, onAttach, 'Ctrl+V')}
      {item(isRoot ? 'Связать с другим центром' : 'Связать с веткой', <Link2 className="h-3.5 w-3.5" />, onStartLink)}
      {isLevel1 &&
        isBalanced &&
        item('На другую сторону', <ArrowLeftRight className="h-3.5 w-3.5" />, onFlipSide)}

      {node.children.length > 0 && (
        <>
          {sep}
          {
            item(
              node.collapsed ? isRoot ? 'Показать ветви у головы' : 'Развернуть ветку' : isRoot ? 'Скрыть ветви у головы' : 'Свернуть ветку',
              node.collapsed ? (
                <UnfoldHorizontal className="h-3.5 w-3.5" />
              ) : (
                <FoldHorizontal className="h-3.5 w-3.5" />
              ),
              onToggleCollapse
            )}
          {item(
            'Развернуть всё внутри',
            <UnfoldHorizontal className="h-3.5 w-3.5" />,
            onExpandSubtree
          )}
          {item(
            'Свернуть всё внутри',
            <FoldHorizontal className="h-3.5 w-3.5" />,
            onCollapseSubtree
          )}
        </>
      )}

      {sep}
      {item('🧠 Развить с ИИ', <Brain className="h-3.5 w-3.5" />, onAi)}
      {onAiBuild && node.kind !== 'sticker' && item('Мозговой штурм', <Brain className="h-3.5 w-3.5" />, () => onAiBuild('brainstorm'))}
      {onDescribe && item('Описание и задачи с ИИ', <Brain className="h-3.5 w-3.5" />, onDescribe)}
      {item('🎨 Иконка', <Palette className="h-3.5 w-3.5" />, onIcon)}
      {item('Перевести узел', <Globe className="h-3.5 w-3.5" />, () => onTranslate('node'))}
      {item('Перевести с подзадачами', <Globe className="h-3.5 w-3.5" />, () => onTranslate('tasks'))}
      {isCenter && item('Перевести всю карту', <Globe className="h-3.5 w-3.5" />, () => onTranslate('map'))}
      {!isRoot && (
        <>
          {sep}
          {item('Дублировать', <Copy className="h-3.5 w-3.5" />, onDuplicate, 'Ctrl+D')}
          {item('Удалить', <Trash2 className="h-3.5 w-3.5" />, onDelete, 'Del', true)}
        </>
      )}
    </div>
  );
};
