import { createElement } from 'react';
import { store } from '@/collab/client/store';
import { renderToStaticMarkup } from 'react-dom/server';
import { jpegToPdf } from './pdf';
import { MapArtwork } from '../components/MapArtwork';
import { MapBackdrop } from '../components/MapBackgrounds';
import { iconLabel } from '../components/TaskIcon';
import { getAppearance, getCanvasTheme } from './mapAppearance';
import {
  MindMapDoc,
  MindWorkspace,
  THEMES,
  ThemeId,
} from '../types/mindmap';
import {
  computeWorkspaceLayout,
  computeWorkspaceStats,
} from './mindLayout';
import { resolveCollisions } from './collisionLayout';

export const WORKSPACE_STORAGE_KEY = 'tentacles_workspace_v1';
const DEFAULT_FILENAME = 'tentacles-roadmap.json';

export interface LocalFileHandle {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<{
    write: (data: string) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

declare global {
  interface Window {
    showOpenFilePicker?: (options?: {
      multiple?: boolean;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<LocalFileHandle[]>;
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<LocalFileHandle>;
  }
}

export function isValidWorkspace(obj: unknown): obj is MindWorkspace {
  if (!obj || typeof obj !== 'object') return false;
  const w = obj as Partial<MindWorkspace>;
  const shapeOk = (
    Array.isArray(w.maps) &&
    w.maps.length > 0 &&
    typeof w.activeMapId === 'string' &&
    Boolean(w.maps[0]?.nodes && typeof w.maps[0]?.rootId === 'string')
  );
  if (!shapeOk) return false;
  return w.maps!.every((map) => {
    if (!map.nodes || !map.nodes[map.rootId] || !Array.isArray(map.links)) return false;
    const centers = [map.rootId, ...(map.centers ?? []).filter((id) => id !== map.rootId)];
    if (centers.some((id) => !map.nodes[id] || map.nodes[id].parentId !== null)) return false;
    const seen = new Set<string>();
    const visit = (id: string, parentId: string | null): boolean => {
      const n = map.nodes[id];
      if (!n || seen.has(id) || n.id !== id || n.parentId !== parentId || typeof n.text !== 'string' || !Array.isArray(n.children)) return false;
      seen.add(id);
      return n.children.every((child) => typeof child === 'string' && visit(child, id));
    };
    return centers.every((id) => visit(id, null)) && seen.size === Object.keys(map.nodes).length;
  });
}

/** 8.2.7: шевеление ветвей — личная настройка (личный стиль), в карте её быть не должно. Старые записи вырезаем. */
export function withoutSway<T extends object>(appearance: T): T {
  const { branchSwaySpeed: _s, branchSwayAmp: _a, branchSwayAlways: _w, ...rest } = appearance as T & { branchSwaySpeed?: unknown; branchSwayAmp?: unknown; branchSwayAlways?: unknown };
  return rest as T;
}

export function normalizeWorkspace(ws: MindWorkspace): MindWorkspace {
  return {
    ...ws,
    schemaVersion: 4,
    theme: THEMES[ws.theme] ? ws.theme : 'europa',
    activeMapId: ws.maps.some((m) => m.id === ws.activeMapId) ? ws.activeMapId : ws.maps[0].id,
    maps: ws.maps.map((m) => ({
      ...m,
      layout: ({ topDown: 'down', bottomUp: 'up', fishLeft: 'fish-left', fishRight: 'fish-right' } as Record<string, typeof m.layout>)[m.appearance?.style ?? ''] ?? m.layout,
      appearance: withoutSway(getAppearance(m)),
      nodes: Object.fromEntries(Object.entries(m.nodes).map(([id, n]) => [id, {
        ...n,
        offset: n.offset && Number.isFinite(n.offset.x) && Number.isFinite(n.offset.y) ? n.offset : undefined,
      }])),
    })),
  };
}

export function loadWorkspace(): MindWorkspace | null {
  try {
    const raw = store.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (isValidWorkspace(parsed)) return normalizeWorkspace(parsed);
    // Одна повреждённая карта не должна уносить остальные. Исходные данные сохраняем рядом.
    const maps = Array.isArray(parsed?.maps) ? parsed.maps.filter((m: MindMapDoc) => isValidWorkspace({ ...parsed, activeMapId: String(m?.id), maps: [m] })) : [];
    if (Array.isArray(parsed?.maps) && parsed.maps.length > maps.length) store.setItem(`${WORKSPACE_STORAGE_KEY}_damaged`, raw);
    return maps.length ? normalizeWorkspace({ ...parsed, theme: parsed.theme ?? 'europa', maps }) : null;
  } catch {
    return null;
  }
}

export function saveWorkspace(ws: MindWorkspace): boolean {
  try {
    store.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(ws));
    return true;
  } catch {
    return false;
  }
}

function hasFileSystemAccess(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.showSaveFilePicker === 'function' &&
    typeof window.showOpenFilePicker === 'function' &&
    window.isSecureContext
  );
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

/** В файл попадают сами вложения, а не ссылки на сервер и ключи к ним. */
async function portableJson(ws: MindWorkspace): Promise<string> {
  const { offlineDocument } = await import('@/collab/client/api');
  const maps = [];
  for (const map of ws.maps) maps.push(await offlineDocument(map, true));
  return JSON.stringify({ ...ws, maps }, null, 2);
}

export async function saveJsonToHandle(
  handle: LocalFileHandle,
  ws: MindWorkspace
): Promise<void> {
  const json = await portableJson(ws);
  const writable = await handle.createWritable();
  await writable.write(json);
  await writable.close();
}

export async function saveJsonAs(
  ws: MindWorkspace
): Promise<{ handle: LocalFileHandle | null; filename: string; cancelled?: boolean }> {
  if (hasFileSystemAccess() && window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: DEFAULT_FILENAME,
        types: [{ description: 'Интеллект-карта JSON', accept: { 'application/json': ['.json'] } }],
      });
      await saveJsonToHandle(handle, ws);
      return { handle, filename: handle.name };
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        return { handle: null, filename: '', cancelled: true };
      }
    }
  }
  downloadBlob(new Blob([await portableJson(ws)], { type: 'application/json;charset=utf-8' }), DEFAULT_FILENAME);
  return { handle: null, filename: DEFAULT_FILENAME };
}

function parseImportedJson(
  parsed: unknown,
  filename: string
): { workspace: MindWorkspace | null; converted?: boolean; error?: string } {
  if (isValidWorkspace(parsed)) {
    return {
      workspace: normalizeWorkspace(parsed),
    };
  }
  // Support importing a single exported MindMapDoc object as well.
  if (parsed && typeof parsed === 'object' && 'rootId' in parsed && 'nodes' in parsed) {
    const single: MindWorkspace = {
      schemaVersion: 4,
      activeMapId: String((parsed as MindMapDoc).id || 'imported'),
      theme: 'europa',
      maps: [parsed as MindMapDoc],
      updatedAt: new Date().toISOString(),
    };
    if (isValidWorkspace(single)) return { workspace: normalizeWorkspace(single), converted: true };
  }
  return {
    workspace: null,
    error: `Файл «${filename}» не похож на карту «ТЕНТАКЛИ».`,
  };
}

export async function openJsonWithPicker(): Promise<{
  workspace: MindWorkspace | null;
  handle: LocalFileHandle | null;
  filename: string;
  converted?: boolean;
  cancelled?: boolean;
  error?: string;
}> {
  if (hasFileSystemAccess() && window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'Интеллект-карта JSON', accept: { 'application/json': ['.json'] } }],
      });
      const file = await handle.getFile();
      const parsed = JSON.parse(await file.text());
      const res = parseImportedJson(parsed, file.name);
      return {
        ...res,
        handle: res.converted ? null : handle,
        filename: file.name,
      };
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        return { workspace: null, handle: null, filename: '', cancelled: true };
      }
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve({ workspace: null, handle: null, filename: '', cancelled: true });
        return;
      }
      try {
        const parsed = JSON.parse(await file.text());
        const res = parseImportedJson(parsed, file.name);
        resolve({ ...res, handle: null, filename: file.name });
      } catch {
        resolve({
          workspace: null,
          handle: null,
          filename: file.name,
          error: 'Не удалось прочитать JSON-файл.',
        });
      }
    };
    input.click();
  });
}

function slugifyFilename(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'mindmap';
}

export type MapComments = Record<string, { author: string; at: string; text: string }[]>;

/** Карта списком: узлы, сроки, задачи и комментарии. */
export function mapMarkdown(map: MindMapDoc, comments: MapComments = {}): string {
  const lines: string[] = [];
  const day = (v: string) => v.split('-').reverse().join('.');
  const walk = (id: string, depth: number) => {
    const n = map.nodes[id];
    if (!n) return;
    const indent = '  '.repeat(Math.max(0, depth - 2)), inner = depth < 2 ? '' : `${indent}  `;
    const icon = n.icon ? n.icon.startsWith('v:') ? `[${iconLabel(n.icon)}] ` : `${n.icon} ` : '';
    const tail = `${n.meta ? ` _(${n.meta})_` : ''}${n.hours ? ` · ~${n.hours}ч` : ''}${n.dueAt ? ` · срок ${day(n.dueAt)}` : ''}`;
    if (depth < 2) lines.push(`${depth ? '##' : '#'} ${icon}${n.text.replace(/\n/g, ' ')}${tail}`, '');
    else {
      const mark = { done: '- [x]', todo: '- [ ]', in_progress: '- [ ] **[в работе]**', blocked: '- [ ] **[вопрос]**', none: '-' }[n.status];
      lines.push(`${indent}${mark} ${icon}${n.text.replace(/\n/g, ' ')}${tail}`);
    }
    if (n.note?.trim()) lines.push(...n.note.trim().split('\n').map((l) => `${inner}> ${l}`), ...(depth < 2 ? [''] : []));
    for (const t of n.tasks ?? []) lines.push(`${inner}- [${t.done ? 'x' : ' '}] ${t.text}${t.dueAt ? ` · срок ${day(t.dueAt)}` : ''}`);
    for (const att of n.attachments ?? []) lines.push(`${inner}- 📎 ${att.name}`);
    for (const video of n.videos ?? []) lines.push(`${inner}- 🎬 ${video.title || video.provider}: ${video.url}`);
    for (const c of comments[id] ?? []) lines.push(`${inner}- 💬 ${c.author}, ${c.at}: ${c.text.replace(/\n/g, ' ')}`);
    for (const cid of n.children) walk(cid, depth + 1);
    if (depth < 2) lines.push('');
  };
  for (const id of [map.rootId, ...(map.centers ?? [])]) walk(id, 0);
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

export function exportMapMarkdown(map: MindMapDoc, comments?: MapComments): void {
  downloadBlob(new Blob([mapMarkdown(map, comments)], { type: 'text/markdown;charset=utf-8' }), `tentacles-${slugifyFilename(map.title)}.md`);
}

/** Export uses the same vector artwork as the editor, including styles and icons. */
export function buildExportSvg(map: MindMapDoc, themeId: ThemeId): {
  svg: string;
  width: number;
  height: number;
} {
  const appearance = getAppearance(map);
  const theme = getCanvasTheme(THEMES[themeId] ?? THEMES.europa, appearance);
  const stats = computeWorkspaceStats(map);
  const layout = resolveCollisions(computeWorkspaceLayout(map, stats), map);
  const pad = 64;
  const x = Math.floor(layout.bounds.minX - pad);
  const y = Math.floor(layout.bounds.minY - pad);
  const width = Math.ceil(layout.bounds.width + pad * 2);
  const height = Math.ceil(layout.bounds.height + pad * 2);
  const artwork = renderToStaticMarkup(createElement(MapArtwork, { map, layout, stats, theme, appearance }));
  const backdrop = renderToStaticMarkup(createElement(MapBackdrop, { background: appearance.background, theme, id: 'export-pattern', x, y, w: width, h: height }));
  const gradient = appearance.gradient;
  const radians = (gradient?.angle ?? 0) * Math.PI / 180;
  const dx = Math.sin(radians), dy = -Math.cos(radians);
  const reach = (Math.abs(dx) * width + Math.abs(dy) * height) / 2;
  const cx = x + width / 2, cy = y + height / 2;
  const fill = gradient ? 'url(#export-background)' : theme.canvasBg;
  const defs = gradient ? `<defs><linearGradient id="export-background" gradientUnits="userSpaceOnUse" x1="${cx - dx * reach}" y1="${cy - dy * reach}" x2="${cx + dx * reach}" y2="${cy + dy * reach}"><stop stop-color="${gradient.from}"/><stop offset="1" stop-color="${gradient.to}"/></linearGradient></defs>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision">${defs}<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"/>${backdrop}${artwork}</svg>`;
  return { svg, width, height };
}

export function exportMapSvg(map: MindMapDoc, themeId: ThemeId): void {
  const { svg } = buildExportSvg(map, themeId);
  downloadBlob(
    new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    `tentacles-${slugifyFilename(map.title)}.svg`
  );
}

/** Рисует карту на холсте устройства. */
async function mapCanvas(map: MindMapDoc, themeId: ThemeId): Promise<HTMLCanvasElement | null> {
  const { svg, width, height } = buildExportSvg(map, themeId);
  const scale = Math.min(2, 4096 / Math.max(width, height));
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  try { await img.decode(); } catch { return null; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0);
  return canvas;
}
async function exportRaster(map: MindMapDoc, themeId: ThemeId, type: 'image/png' | 'image/jpeg') {
  try {
    const canvas = await mapCanvas(map, themeId);
    const blob = canvas && await new Promise<Blob | null>((done) => canvas.toBlob(done, type, .94));
    if (!canvas || !blob) return false;
    const pdf = type === 'image/jpeg';
    downloadBlob(pdf ? jpegToPdf(new Uint8Array(await blob.arrayBuffer()), canvas.width, canvas.height) : blob, `tentacles-${slugifyFilename(map.title)}.${pdf ? 'pdf' : 'png'}`);
    return true;
  } catch { return false; }
}
export const exportMapPng = (map: MindMapDoc, themeId: ThemeId) => exportRaster(map, themeId, 'image/png');
export const exportMapPdf = (map: MindMapDoc, themeId: ThemeId) => exportRaster(map, themeId, 'image/jpeg');
