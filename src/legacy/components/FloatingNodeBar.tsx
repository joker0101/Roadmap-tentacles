import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowLeftRight,
  FileText,
  GitBranchPlus,
  Link2,
  Paperclip,
  Smile,
  Trash2,
  ListPlus,
  MoreHorizontal,
  FoldHorizontal,
  UnfoldHorizontal,
} from 'lucide-react';
import {
  ALL_STATUS_ORDER,
  BRANCH_COLORS,
  BranchColorId,
  COLOR_ORDER,
  MindNode,
  NODE_STATUS_META,
  NodeStatus,
  ThemeDef,
} from '../types/mindmap';
import { StatusGlyph } from './StatusGlyph';
import { IconPicker, type IconPick, type IconTarget } from './IconPicker';
import { TaskIcon } from './TaskIcon';
import { customStrokePath } from '../utils/customIcon';
import { isPhoneNow } from '../utils/phoneLayout';
import { SvgIconImage } from './CustomSvgIcon';

interface FloatingNodeBarProps {
  node: MindNode;
  isRoot: boolean;
  isLevel1: boolean;
  isBalanced: boolean;
  resolvedColor: BranchColorId;
  /** Screen position (center-top of the selected node) */
  anchorX: number;
  anchorY: number;
  anchorBottomY: number;
  theme: ThemeDef;
  noteOpen: boolean;
  linkModeActive: boolean;
  onAddChild: () => void;
  /** 8.2.0 этап 4Б: «+ Задача» — только в нижней панели телефона. */
  onAddTask?: () => void;
  onAddSibling: () => void;
  onAddSiblingBefore: () => void;
  onSetStatus: (status: NodeStatus) => void;
  onSetColor: (color: BranchColorId) => void;
  onSetIcon: (icon: string | undefined) => void;
  /** 8.2.6 §2: выделенные узлы — иконка и подбор ИИ применяются ко всем (одна правка). */
  iconTargets?: IconTarget[];
  onSetIconMany?: (picks: IconPick[]) => void;
  onDrawIcon: () => void;
  onAttach: () => void;
  onToggleNote: () => void;
  onStartLink: () => void;
  onFlipSide: () => void;
  onDelete: () => void;
  onToggleCollapse: () => void;
}

type OpenPopover = 'none' | 'status' | 'color' | 'icon';

export const FloatingNodeBar: React.FC<FloatingNodeBarProps> = ({
  node,
  isRoot,
  isLevel1,
  isBalanced,
  resolvedColor,
  anchorX,
  anchorY,
  anchorBottomY,
  theme,
  noteOpen,
  linkModeActive,
  onAddChild,
  onAddTask,
  onAddSibling,
  onAddSiblingBefore,
  onSetStatus,
  onSetColor,
  onSetIcon,
  iconTargets,
  onSetIconMany,
  onDrawIcon,
  onAttach,
  onToggleNote,
  onStartLink,
  onFlipSide,
  onDelete,
  onToggleCollapse,
}) => {
  const [popover, setPopover] = useState<OpenPopover>('none');
  // 8.08: на телефоне и планшете-портрете панель плавает снизу; свайп вверх раскрывает её в сетку кнопок.
  const [mode, setMode] = useState<'desktop' | 'bottom'>('desktop');
  const [expanded, setExpanded] = useState(false);
  const swipeStart = useRef<{ y: number; t: number } | null>(null);
  useEffect(() => {
    const update = () => {
      const w = window.innerWidth, h = window.innerHeight;
      setMode(w < 768 || (w <= 1024 && h >= w) || isPhoneNow() ? 'bottom' : 'desktop');
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => { window.removeEventListener('resize', update); window.removeEventListener('orientationchange', update); };
  }, []);
  useEffect(() => { setExpanded(false); }, [node.id]);

  useEffect(() => {
    setPopover('none');
  }, [node.id]);

  // A fixed compact context toolbar never covers neighbouring nodes on the map.
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const bottom = mode === 'bottom';
  // 8.2.0 этап 4Б: компактная панель (Ветка, Задача, Статус, Ещё) — только на телефоне; на планшете прежний ряд.
  const phoneBar = bottom && isPhoneNow();
  const compact = phoneBar && !expanded;
  const dockGap = phoneBar ? 72 : 12;
  const barWidth = bottom ? vw - 16 : Math.min(isRoot ? 210 : isLevel1 && isBalanced ? 360 : 330, vw - 16);
  const left = Math.max(8, (vw - barWidth) / 2);
  const top = 98;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const barBottomHeight = expanded ? 150 : 64;
  const popoverHeight = popover === 'icon' ? 520 : popover === 'status' ? 185 : 90;
  const popoverWidth = popover === 'icon' ? 314 : popover === 'status' ? 192 : 184;
  const popoverLeft = Math.max(8, Math.min(vw - popoverWidth - 8, (vw - popoverWidth) / 2));
  const popoverTop = bottom
    ? Math.max(12, vh - barBottomHeight - popoverHeight - 16)
    : Math.max(140, Math.min(vh - popoverHeight - 12, top + 46));
  void anchorX; void anchorY; void anchorBottomY;

  const colDef = BRANCH_COLORS[resolvedColor] ?? BRANCH_COLORS.cyan;
  const swatchColor = theme.isDark ? colDef.lineDark : colDef.lineLight;

  const btnStyle: React.CSSProperties = {
    color: theme.text,
  };

  const divider = (
    <span
      className="mx-0.5 h-4 w-px shrink-0"
      style={{ backgroundColor: theme.border }}
    />
  );

  return (
    <div
      data-testid="node-toolbar"
      data-placement={bottom ? 'bottom' : 'top'}
      data-expanded={bottom && expanded ? 'true' : 'false'}
      className={`animate-pop-in fixed z-40 select-none ${bottom ? 'node-toolbar-bottom' : ''}`}
      style={bottom
        ? { left, right: 8, bottom: `calc(${dockGap}px + env(safe-area-inset-bottom))`, top: 'auto', width: barWidth }
        : { left, top }}
      onPointerDown={(e) => { e.stopPropagation(); if (bottom) swipeStart.current = { y: e.clientY, t: performance.now() }; }}
      onPointerUp={(e) => {
        const st = swipeStart.current;
        swipeStart.current = null;
        if (!bottom || !st) return;
        const dy = e.clientY - st.y;
        if (dy < -24) setExpanded(true);
        else if (dy > 24) setExpanded(false);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        className={`thin-scroll flex items-center gap-0.5 overflow-x-auto border backdrop-blur-md ${bottom ? (expanded ? 'node-toolbar-grid flex-wrap justify-center rounded-2xl px-2 py-2' : 'node-toolbar-row rounded-2xl px-1.5 py-1') : 'rounded-full px-1.5 py-1'}`}
        style={{
          backgroundColor: theme.surface,
          borderColor: theme.borderStrong,
          width: barWidth,
          boxShadow: theme.shadow,
        }}
      >
        {/* 8.08: свайп вверх по всей панели раскрывает её; ручка нажатием тоже переключает. */}
        {bottom && (!phoneBar || expanded) && <div role="button" tabIndex={0} data-testid="node-toolbar-expand" aria-label={expanded ? 'Свернуть панель' : 'Развернуть панель'} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded((v) => !v); } }} title={expanded ? 'Свернуть панель' : 'Свайп вверх — все инструменты'} className="node-toolbar-grip flex shrink-0 items-center justify-center">
          <span className="block h-1 w-7 rounded-full" style={{ backgroundColor: theme.borderStrong }} />
        </div>}
        {/* Add child */}
        <button
          type="button"
          onClick={onAddChild}
          title="Добавить ветку (Tab)"
          style={btnStyle}
          className="flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors hover:bg-sky-500/15"
        >
          <GitBranchPlus className="h-3.5 w-3.5" style={{ color: swatchColor }} />
          <span className={bottom ? undefined : 'hidden sm:inline'}>Ветка</span>
        </button>

        {/* 8.2.0 этап 4Б: «+ Задача» в нижней панели телефона (открывает задачи узла). */}
        {phoneBar && onAddTask && (
          <button type="button" data-testid="node-add-task" onClick={onAddTask} title="Добавить задачу" style={btnStyle} className="flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors hover:bg-sky-500/15">
            <ListPlus className="h-3.5 w-3.5" style={{ color: swatchColor }} />
            <span>Задача</span>
          </button>
        )}

        {/* Компактная нижняя панель телефона: Ветка, Задача, Статус, Ещё. Остальное — после «Ещё». */}
        <div className={compact ? 'hidden' : 'contents'}>

        {/* Add sibling */}
        {!isRoot && <>
          <button type="button" onClick={onAddSiblingBefore} title="Добавить ветку сверху (Shift+Enter)" style={btnStyle} className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"><ArrowUp className="h-3.5 w-3.5" /></button>
          <button type="button" onClick={onAddSibling} title="Добавить ветку снизу (Enter)" style={btnStyle} className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"><ArrowDown className="h-3.5 w-3.5" /></button>
        </>}

        {divider}

        </div>

        {/* Status selector */}
        {!isRoot && (
          <button
            type="button"
            onClick={() => setPopover((p) => (p === 'status' ? 'none' : 'status'))}
            title={`Статус: ${NODE_STATUS_META[node.status].label}`}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 ${
              popover === 'status' ? 'bg-sky-500/20' : ''
            }`}
          >
            <StatusGlyph status={node.status} isDark={theme.isDark} size={15} />
          </button>
        )}

        {compact && (
          <button type="button" data-testid="node-toolbar-more" onClick={() => setExpanded(true)} aria-label="Ещё действия с веткой" title="Ещё" style={btnStyle} className="flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors hover:bg-sky-500/15">
            <MoreHorizontal className="h-3.5 w-3.5" />
            <span>Ещё</span>
          </button>
        )}

        <div className={compact ? 'hidden' : 'contents'}>
        {/* Color picker */}
        {!isRoot && (
          <button
            type="button"
            onClick={() => setPopover((p) => (p === 'color' ? 'none' : 'color'))}
            title="Цвет ветки"
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 ${
              popover === 'color' ? 'bg-sky-500/20' : ''
            }`}
          >
            <span
              className="h-3.5 w-3.5 rounded-full"
              style={{
                backgroundColor: swatchColor,
                boxShadow: `0 0 0 2px ${theme.isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.16)'}`,
              }}
            />
          </button>
        )}

        {/* Icon picker: доступен и для центральной головы осьминога. */}
        {(
          <button
            type="button"
            onClick={() => setPopover((p) => (p === 'icon' ? 'none' : 'icon'))}
            title="Иконка ветки"
            style={btnStyle}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 ${
              popover === 'icon' ? 'bg-sky-500/20' : ''
            }`}
          >
            {node.customSvg ? (
              <SvgIconImage svg={node.customSvg} size={16} />
            ) : node.customIcon ? (
              <svg viewBox="0 0 100 100" width="16" height="16" aria-label="Рисованная иконка">{node.customIcon.strokes.map((stroke, i) => <path key={i} d={customStrokePath(stroke.points)} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />)}</svg>
            ) : node.icon ? (
              <TaskIcon value={node.icon} size={14} />
            ) : (
              <Smile className="h-3.5 w-3.5" style={{ color: theme.textMuted }} />
            )}
          </button>
        )}

        {/* Note */}
        <button
          type="button"
          onClick={() => {
            setPopover('none');
            onToggleNote();
          }}
          title={node.note ? 'Открыть заметку' : 'Добавить заметку'}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 ${
            noteOpen ? 'bg-sky-500/22' : ''
          }`}
          style={{ color: node.note ? theme.accent : theme.textMuted }}
        >
          <FileText className="h-3.5 w-3.5" />
        </button>

        {!isRoot && (
          <button
            type="button"
            onClick={onAttach}
            title="Прикрепить файл, картинку, скриншот или видео по ссылке (Ctrl+V)"
            className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
            style={{ color: (node.attachments?.length || node.videos?.length) ? theme.accent : theme.textMuted }}
          >
            <Paperclip className="h-3.5 w-3.5" />
          </button>
        )}

        {isRoot && node.children.length > 0 && (
          <button type="button" onClick={onToggleCollapse} title={node.collapsed ? 'Показать все ветви у головы' : 'Скрыть все ветви у головы'} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-sky-500/15" style={btnStyle}>
            {node.collapsed ? <UnfoldHorizontal className="h-3.5 w-3.5" /> : <FoldHorizontal className="h-3.5 w-3.5" />}
          </button>
        )}

        {/* Cross-link: also available on centers, to connect two projects manually */}
        {(
          <button
            type="button"
            onClick={() => {
              setPopover('none');
              onStartLink();
            }}
            title={isRoot ? 'Связать центр с другим центром' : 'Связать с другой веткой'}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15 ${
              linkModeActive ? 'bg-amber-500/25' : ''
            }`}
            style={{ color: linkModeActive ? '#f59e0b' : theme.textMuted }}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Flip side for level-1 nodes in balanced mode */}
        {isLevel1 && isBalanced && (
          <button
            type="button"
            onClick={onFlipSide}
            title="Перекинуть на другую сторону"
            className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-sky-500/15"
            style={{ color: theme.textMuted }}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Delete */}
        {!isRoot && (
          <>
            {divider}
            <button
              type="button"
              onClick={onDelete}
              title="Удалить ветку (Del)"
              className="flex h-7 w-7 items-center justify-center rounded-full text-rose-400 transition-colors hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
        </div>
      </div>

      {/* Sub-popovers */}
      {popover !== 'none' && createPortal(
        <div
          className="animate-pop-in fixed z-40 rounded-2xl border p-2 backdrop-blur-md"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            top: popoverTop,
            left: popoverLeft,
            backgroundColor: theme.surface,
            borderColor: theme.borderStrong,
            boxShadow: theme.shadow,
          }}
        >
          {popover === 'status' && (
            <div className="flex flex-col gap-0.5 min-w-[168px]">
              {ALL_STATUS_ORDER.map((st) => {
                const active = node.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      onSetStatus(st);
                      setPopover('none');
                    }}
                    className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-sky-500/15 ${
                      active ? 'bg-sky-500/18 font-semibold' : ''
                    }`}
                    style={{ color: theme.text }}
                  >
                    <StatusGlyph status={st} isDark={theme.isDark} size={14} />
                    <span>{NODE_STATUS_META[st].label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {popover === 'color' && (
            <div className="grid grid-cols-5 gap-1.5 p-0.5">
              {COLOR_ORDER.map((cid) => {
                const def = BRANCH_COLORS[cid];
                const hex = theme.isDark ? def.lineDark : def.lineLight;
                const active = resolvedColor === cid;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => {
                      onSetColor(cid);
                      setPopover('none');
                    }}
                    title={def.label}
                    className="flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110"
                    style={{
                      backgroundColor: active ? `${hex}30` : 'transparent',
                      boxShadow: active ? `0 0 0 1.5px ${hex}` : 'none',
                    }}
                  >
                    <span
                      className="h-4 w-4 rounded-full"
                      style={{ backgroundColor: hex }}
                    />
                  </button>
                );
              })}
            </div>
          )}

          {popover === 'icon' && (
            <IconPicker value={node.icon} nodeText={node.text} nodeId={node.id} hasSvg={Boolean(node.customSvg)} targets={iconTargets} onSelectMany={onSetIconMany ? (picks) => { onSetIconMany(picks); setPopover('none'); } : undefined} theme={theme} onSelect={(icon) => { onSetIcon(icon); setPopover('none'); }} onDrawCustom={() => { setPopover('none'); onDrawIcon(); }} />
          )}
        </div>, document.body
      )}
    </div>
  );
};
