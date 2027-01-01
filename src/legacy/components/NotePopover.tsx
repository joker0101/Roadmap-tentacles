import React, { useMemo, useState } from 'react';
import {
  Box,
  Clock,
  Download,
  FileText,
  Hash,
  Link2,
  Paperclip,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { MindNode, NodeAttachment, ThemeDef } from '../types/mindmap';
import { downloadAttachment, formatBytes } from '../utils/attachments';
import { extractVideoLinks } from '../utils/videoEmbeds';
import { TaskIcon } from './TaskIcon';
import { modelFormat } from '@/collab/model-format';
import type { Member } from '@/collab/protocol';
import { ModelViewer } from './ModelViewer';
import { NodeComments } from './NodeComments';
import { NodeTasks } from './NodeTasks';
import { AttachmentImage } from './AttachmentImage';
import { CustomIconMark } from './CustomIconMark';
import { VideoEmbedCard } from './VideoEmbedCard';
import { SvgIconImage } from './CustomSvgIcon';

interface NotePopoverProps {
  node: MindNode;
  theme: ThemeDef;
  accentColor: string;
  onUpdate: (patch: Partial<MindNode>) => void;
  onAttach: () => void;
  onAi: () => void;
  onIcon: () => void;
  /** Ветку сейчас правит другой участник. */
  readOnly?: boolean;
  projectId: string | null;
  members: Member[];
  me: string | null;
  onRemoveAttachment: (attachmentId: string) => void;
  onClose: () => void;
}

export const NotePopover: React.FC<NotePopoverProps> = ({
  node,
  theme,
  accentColor,
  onUpdate,
  onAttach,
  onAi,
  onIcon,
  onRemoveAttachment,
  onClose,
  readOnly = false,
  projectId,
  members,
  me,
}) => {
  const [model, setModel] = useState<NodeAttachment | null>(null);
  const [preview, setPreview] = useState<NodeAttachment | null>(null);
  const attachments = node.attachments ?? [];
  const videoLinks = useMemo(() => {
    const source = `${node.text ?? ''}\n${node.note ?? ''}`;
    const found = extractVideoLinks(source);
    const byKey = new Map<string, (typeof found)[number]>();
    found.forEach((link) => byKey.set(`${link.provider}:${link.id}`, link));
    (node.videos ?? []).forEach((video) => {
      const key = `${video.provider}:${video.id}`;
      if (!byKey.has(key)) byKey.set(key, video);
    });
    return Array.from(byKey.values());
  }, [node.text, node.note, node.videos]);

  return (
    <>
      <div
        data-testid="note-popover"
        className="animate-pop-in thin-scroll fixed right-4 top-[104px] z-30 max-h-[calc(100dvh-7rem)] w-[min(340px,calc(100vw-32px))] overflow-y-auto rounded-2xl border backdrop-blur-md"
        // 8.2.0 · 4C-1: pan-y — прокрутка карточки остаётся, а щипок двумя пальцами не отдаётся браузеру (иначе отменяет касания карты).
        style={{
          touchAction: 'pan-y',
          backgroundColor: theme.surface,
          borderColor: theme.borderStrong,
          boxShadow: theme.shadow,
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-start justify-between gap-2 border-b px-3.5 py-2.5"
          style={{ borderColor: theme.border }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: accentColor }}
              />
              <span
                className="font-mono text-[10px] uppercase tracking-wider"
                style={{ color: theme.textMuted }}
              >
                Заметка и вложения
              </span>
            </div>
            <p
              className="mt-0.5 truncate text-xs font-semibold"
              style={{ color: theme.text }}
              title={node.text}
            >
              {node.customSvg && <span className="mr-1 inline-flex align-middle"><SvgIconImage svg={node.customSvg} size={13} /></span>}
              {node.customIcon && <span className="mr-1 inline-flex align-middle"><CustomIconMark icon={node.customIcon} size={13} /></span>}
              {!node.customIcon && node.icon && <span className="mr-1 inline-flex align-middle"><TaskIcon value={node.icon} size={13} color={accentColor} /></span>}
              {node.text}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 transition-colors hover:bg-sky-500/15"
            style={{ color: theme.textMuted }}
            aria-label="Закрыть заметку"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="p-3.5 space-y-2.5">
          {readOnly && <p className="rounded-lg bg-amber-400/15 px-2 py-1.5 text-[10.5px]" style={{ color: theme.isDark ? '#fcd34d' : '#92400e' }}>Ветку сейчас правит другой участник. Можно читать и комментировать.</p>}
          <fieldset disabled={readOnly} className="min-w-0 space-y-2.5">
          <textarea
            rows={5}
            value={node.note ?? ''}
            onChange={(e) => onUpdate({ note: e.target.value })}
            placeholder="Подробности, размеры, ссылки, идеи…"
            className="thin-scroll w-full resize-y rounded-xl border p-2.5 text-xs leading-relaxed focus:outline-none"
            style={{
              backgroundColor: theme.isDark ? 'rgba(0,0,0,0.24)' : 'rgba(15,23,42,0.03)',
              borderColor: theme.border,
              color: theme.text,
            }}
          />

          {videoLinks.length > 0 && (
            <div className="space-y-2 rounded-xl border p-2.5" style={{ borderColor: `${accentColor}35`, backgroundColor: theme.isDark ? 'rgba(10,18,32,0.55)' : 'rgba(56,189,248,0.04)' }}>
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: theme.textMuted }}>
                <Link2 className="h-3 w-3" style={{ color: accentColor }} />
                Видео по ссылке
                <span className="font-mono text-[9px] font-normal opacity-70">{videoLinks.length}</span>
              </div>
              <div className="space-y-2">
                {videoLinks.map((link) => {
                  const key = `${link.provider}:${link.id}`;
                  const isStoredVideo = (node.videos ?? []).some((video) => `${video.provider}:${video.id}` === key);
                  return (
                    <div key={key} className="relative">
                      <VideoEmbedCard link={link} theme={theme} />
                      {isStoredVideo && (
                        <button
                          type="button"
                          title="Удалить видео из задачи"
                          aria-label="Удалить видео из задачи"
                          onClick={() => onUpdate({ videos: (node.videos ?? []).filter((video) => `${video.provider}:${video.id}` !== key) })}
                          className="absolute right-2 top-2 z-10 rounded-md border border-slate-600/60 bg-[#0d1828]/90 p-1 text-slate-300 shadow-md transition-colors hover:border-rose-400 hover:text-rose-300"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label
              className="flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px]"
              style={{
                borderColor: theme.border,
                backgroundColor: theme.isDark ? 'rgba(0,0,0,0.18)' : 'rgba(15,23,42,0.02)',
              }}
            >
              <Hash className="h-3 w-3 shrink-0" style={{ color: theme.textMuted }} />
              <input
                type="text"
                value={node.meta ?? ''}
                onChange={(e) => onUpdate({ meta: e.target.value || undefined })}
                placeholder="Ход / метка"
                className="w-full bg-transparent font-mono text-[11px] focus:outline-none"
                style={{ color: theme.text }}
              />
            </label>

            <label
              className="flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px]"
              style={{
                borderColor: theme.border,
                backgroundColor: theme.isDark ? 'rgba(0,0,0,0.18)' : 'rgba(15,23,42,0.02)',
              }}
            >
              <Clock className="h-3 w-3 shrink-0" style={{ color: theme.textMuted }} />
              <input
                type="number"
                min={0}
                value={node.hours ?? ''}
                onChange={(e) => {
                  const v = e.target.value;
                  onUpdate({ hours: v === '' ? undefined : Math.max(0, Number(v)) });
                }}
                placeholder="Часы"
                className="w-full bg-transparent font-mono text-[11px] focus:outline-none"
                style={{ color: theme.text }}
              />
            </label>
          </div>

          <div className="flex items-center gap-1.5 pt-0.5">
            <span className="text-[10px]" style={{ color: theme.textMuted }}>Метка:</span>
            {([{ id: '3d', label: '3D' }, { id: 'texturing', label: 'Текстуры' }] as const).map((tag) => {
              const active = node.kind === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => onUpdate({ kind: active ? undefined : tag.id })}
                  className="rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors"
                  style={{
                    borderColor: active ? accentColor : theme.border,
                    backgroundColor: active ? `${accentColor}22` : 'transparent',
                    color: active ? accentColor : theme.textMuted,
                  }}
                >
                  {tag.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onAi} className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-400/45 bg-indigo-400/15 py-2 text-[12px] font-semibold hover:bg-indigo-400/25" style={{ color: theme.text }}>🧠 Развить с ИИ</button>
            <button type="button" onClick={onIcon} className="flex items-center justify-center gap-1.5 rounded-xl border py-2 text-[12px] font-semibold hover:bg-sky-500/10" style={{ borderColor: theme.border, color: theme.text }}>🎨 Иконка</button>
          </div>

          <NodeTasks node={node} theme={theme} accentColor={accentColor} members={members} onUpdate={onUpdate} />

          {/* ===== Attachments ===== */}
          <div className="space-y-2 border-t pt-2.5" style={{ borderColor: theme.border }}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: theme.text }}>
                <Paperclip className="h-3.5 w-3.5" style={{ color: accentColor }} />
                Вложения
                <span className="font-mono text-[10px] font-normal" style={{ color: theme.textMuted }}>
                  {attachments.length}
                </span>
              </span>
              <button
                type="button"
                onClick={onAttach}
                className="flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium transition-colors hover:bg-sky-500/10"
                style={{ borderColor: theme.border, color: accentColor }}
                title="Прикрепить файлы и картинки"
              >
                <Plus className="h-3 w-3" />
                Добавить
              </button>
            </div>
            <p className="text-[10px] leading-snug" style={{ color: theme.textMuted }}>
              Ctrl+V — вставить скриншот или файл из буфера обмена. 3D-модели (GLB, GLTF, OBJ, STL, FBX) — до 50 МБ. Файлы шифруются на этом устройстве.
            </p>

            {attachments.length > 0 && (
              <div className="thin-scroll flex max-h-52 flex-col gap-1.5 overflow-y-auto pr-0.5">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    data-testid="attachment-item"
                    data-attachment-name={att.name}
                    className="flex items-center gap-2 rounded-xl border p-1.5"
                    style={{ borderColor: theme.border, backgroundColor: theme.isDark ? 'rgba(0,0,0,.16)' : 'rgba(15,23,42,.02)' }}
                  >
                    {att.kind === 'image' ? (
                      <button
                        type="button"
                        onClick={() => setPreview(att)}
                        title={`Открыть ${att.name}`}
                        className="h-10 w-12 shrink-0 overflow-hidden rounded-lg border bg-cover"
                        style={{ borderColor: theme.border }}
                      >
                        <AttachmentImage item={att} className="h-full w-full object-cover" />
                      </button>
                    ) : modelFormat(att.name) ? (
                      <button type="button" data-testid="open-model" onClick={() => setModel(att)} title={`Открыть 3D: ${att.name}`} aria-label={`Открыть 3D: ${att.name}`} className="grid h-10 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border" style={{ borderColor: accentColor, color: accentColor }}>
                        {att.thumb ? <img src={att.thumb} alt="" className="h-full w-full object-cover" /> : <Box className="h-4 w-4" />}
                      </button>
                    ) : (
                      <span
                        className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg border"
                        style={{ borderColor: theme.border, color: accentColor }}
                      >
                        <FileText className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium" style={{ color: theme.text }} title={att.name}>
                        {att.name}
                      </div>
                      <div className="font-mono text-[9px]" style={{ color: theme.textMuted }}>
                        {formatBytes(att.size)} · {att.kind === 'image' ? 'картинка' : modelFormat(att.name) ? '3D-модель' : 'файл'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => { void downloadAttachment(att).catch(() => {}); }}
                      title={`Скачать ${att.name}`}
                      aria-label={`Скачать ${att.name}`}
                      className="rounded-md p-1 transition-colors hover:bg-sky-500/15"
                      style={{ color: theme.textMuted }}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment(att.id)}
                      title={`Удалить ${att.name}`}
                      aria-label={`Удалить ${att.name}`}
                      className="rounded-md p-1 text-rose-400 transition-colors hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          </fieldset>
          <NodeComments projectId={projectId} nodeId={node.id} theme={theme} accentColor={accentColor} members={members} me={me} isOwner={members.some((m) => m.id === me && m.role === 'owner')} />
        </div>
      </div>

      {model && <ModelViewer item={model} onClose={() => setModel(null)} />}
      {preview && (
        <div
          data-testid="attachment-preview"
          className="animate-pop-in fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 bg-black/80 p-6 backdrop-blur-sm"
          onClick={() => setPreview(null)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <AttachmentImage
            item={preview}
            className="max-h-[80vh] max-w-[90vw] rounded-xl border border-white/20 object-contain shadow-2xl"
          />
          <div className="flex items-center gap-3 text-xs text-slate-200">
            <span className="max-w-[50vw] truncate">{preview.name}</span>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void downloadAttachment(preview).catch(() => {}); }}
              className="rounded-lg border border-white/25 px-2.5 py-1 hover:bg-white/10"
            >
              Скачать
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="rounded-lg border border-white/25 px-2.5 py-1 hover:bg-white/10"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}
    </>
  );
};
