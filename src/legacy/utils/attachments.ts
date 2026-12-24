import { attachmentBytes } from '@/collab/client/files';
import { NodeAttachment, uid } from '../types/mindmap';

/** Base64 enlarges binary by ~33%; keep each attachment small enough for localStorage. */
export const MAX_ATTACHMENT_DATA = 1_700_000;
export const MAX_RAW_FILE = 1_200_000;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

function readAsDataURL(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось открыть картинку'));
    img.src = url;
  });
}

/** Downscale screenshots so a 4K clipboard image still fits into a single HTML workspace. */
async function compressImage(file: File): Promise<{ dataUrl: string; mime: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    const maxSide = 1600;
    const ratio = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas недоступен');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.82, 0.66, 0.5, 0.38]) {
      const dataUrl = canvas.toDataURL('image/webp', quality);
      if (dataUrl.length <= MAX_ATTACHMENT_DATA) {
        return { dataUrl, mime: dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/png' };
      }
      // Halve the resolution and try again if the screenshot is very detailed.
      canvas.width = Math.max(1, Math.round(canvas.width * .75));
      canvas.height = Math.max(1, Math.round(canvas.height * .75));
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    }
    throw new Error('Картинка слишком большая — уменьшите её перед вставкой');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function friendlyName(file: File, isPaste: boolean): string {
  const original = file.name || '';
  if (isPaste && (!original || /^(image|clipboard|screenshot|изображение)/i.test(original))) {
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}-${String(d.getSeconds()).padStart(2, '0')}`;
    return `Скриншот ${stamp}.webp`;
  }
  return original || `Вложение ${new Date().toLocaleTimeString('ru-RU')}`;
}

export async function fileToAttachment(
  file: File,
  isPaste = false
): Promise<{ attachment?: NodeAttachment; error?: string }> {
  const isImage = file.type.startsWith('image/');
  try {
    let dataUrl: string;
    let mime = file.type || 'application/octet-stream';
    if (isImage) {
      try {
        const compressed = await compressImage(file);
        dataUrl = compressed.dataUrl;
        mime = compressed.mime;
      } catch {
        // SVG and unusual formats may not rasterize; keep them as-is if small.
        if (file.size > MAX_RAW_FILE) throw new Error('Картинка слишком большая');
        dataUrl = await readAsDataURL(file);
      }
    } else {
      if (file.size > MAX_RAW_FILE) {
        return { error: `«${file.name}» больше 1.2 МБ — для локального хранения файл слишком большой` };
      }
      dataUrl = await readAsDataURL(file);
    }
    if (dataUrl.length > MAX_ATTACHMENT_DATA) {
      return { error: `«${file.name}» слишком большой после кодирования` };
    }
    return {
      attachment: {
        id: uid('att'),
        name: friendlyName(file, isPaste),
        mime,
        size: Math.round((dataUrl.length * 3) / 4),
        dataUrl,
        kind: isImage ? 'image' : 'file',
        addedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Не удалось добавить вложение' };
  }
}

export function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.pdf,.txt,.md,.json,.zip,.doc,.docx,.xls,.xlsx,.glb,.gltf,.stl,.fbx,.max,.obj,.csv';
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}

export async function downloadAttachment(att: NodeAttachment): Promise<void> {
  const url = URL.createObjectURL(new Blob([await attachmentBytes(att)], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = att.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
