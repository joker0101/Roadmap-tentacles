import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { and, eq, inArray, sum } from 'drizzle-orm';
import { db } from '@/db';
import { attachments, members, projects } from '@/db/schema';
import type { MindMapDoc, NodeAttachment } from '@/legacy/types/mindmap';
import { isSealedFile } from '../crypto/envelope';
import { MAX_FILE_BYTES, MAX_SEALED_BYTES } from '../protocol';
import { ApiError } from './http';

type Row = typeof attachments.$inferSelect;
type Reader = Pick<typeof db, 'select'>;
const PROJECT_QUOTA = 500 * 1024 * 1024;
/** Сервер не знает, что внутри: имя, тип и ключ файла лежат в шифртексте узла. */
export const ENCRYPTED_MIME = 'application/x-tentacles-encrypted';
// The volume is provided at runtime; its contents must not enter the Next image.
const root = process.env.UPLOAD_DIR ? resolve(/* turbopackIgnore: true */ process.env.UPLOAD_DIR) : join(process.cwd(), 'data/attachments');
const folder = (projectId: string) => join(/* turbopackIgnore: true */ root, projectId);
const pathOf = (projectId: string, fileId: string) => join(/* turbopackIgnore: true */ folder(projectId), fileId);

export const storedPath = (projectId: string, fileId: string) => pathOf(projectId, fileId);

function imageMime(bytes: Buffer): string | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(bytes.toString('ascii', 8, 12))) return 'image/avif';
}

export function fileMeta(projectId: string, name: string, bytes: Buffer): Row {
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new ApiError(413, 'Допустимый размер вложения — от 1 байта до 10 МБ.');
  const safeName = Array.from(name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim()).slice(0, 95).join('') || 'Вложение';
  return { id: randomUUID(), projectId, name: safeName, mime: imageMime(bytes) || 'application/octet-stream', size: bytes.length, createdAt: new Date() };
}

export const attachmentRef = (row: Row): NodeAttachment => ({
  id: row.id, name: row.name, mime: row.mime, size: row.size, kind: row.mime.startsWith('image/') ? 'image' : 'file',
  dataUrl: `/api/board/projects/${row.projectId}/files/${row.id}`, addedAt: row.createdAt.toISOString(),
});

async function store(row: Row, bytes: Buffer) {
  await mkdir(/* turbopackIgnore: true */ folder(row.projectId), { recursive: true, mode: 0o700 });
  await writeFile(/* turbopackIgnore: true */ pathOf(row.projectId, row.id), bytes, { flag: 'wx', mode: 0o600 });
}

export async function uploadFile(projectId: string, actorId: string, name: string, bytes: Buffer, encrypted = false) {
  if (encrypted && (!isSealedFile(bytes) || bytes.length > MAX_SEALED_BYTES)) throw new ApiError(bytes.length > MAX_SEALED_BYTES ? 413 : 400, bytes.length > MAX_SEALED_BYTES ? 'Файл больше 50 МБ.' : 'Файл не зашифрован.');
  const row: Row = encrypted ? { id: randomUUID(), projectId, name: 'encrypted', mime: ENCRYPTED_MIME, size: bytes.length, createdAt: new Date() } : fileMeta(projectId, name, bytes);
  let wrote = false;
  try {
    await db.transaction(async (tx) => {
      const [project] = await tx.select({ id: projects.id, keyVersion: projects.keyVersion }).from(projects).where(eq(projects.id, projectId)).for('update');
      const [membership] = await tx.select({ role: members.role }).from(members).where(and(eq(members.projectId, projectId), eq(members.profileId, actorId)));
      if (!project || !membership) throw new ApiError(404, 'Проект недоступен.');
      if (membership.role === 'viewer') throw new ApiError(403, 'У вас нет права добавлять вложения.');
      if (project.keyVersion > 0 && !encrypted) throw new ApiError(400, 'Карта зашифрована: вложение должно быть зашифровано на устройстве.');
      const [usage] = await tx.select({ bytes: sum(attachments.size) }).from(attachments).where(eq(attachments.projectId, projectId));
      if (Number(usage.bytes ?? 0) + row.size > PROJECT_QUOTA) throw new ApiError(413, 'Достигнут лимит проекта: 500 МБ вложений.');
      await store(row, bytes);
      wrote = true;
      await tx.insert(attachments).values(row);
    });
  } catch (error) {
    if (wrote) await rm(/* turbopackIgnore: true */ pathOf(projectId, row.id), { force: true }).catch(() => {});
    throw error;
  }
  return attachmentRef(row);
}

export async function stageImport(projectId: string, map: MindMapDoc) {
  const rows: Row[] = [];
  const nodes = { ...map.nodes };
  const seen = new Map<string, { data: string; ref: NodeAttachment }>();
  try {
    for (const node of Object.values(nodes)) {
      if (!node.attachments?.length) continue;
      const refs: NodeAttachment[] = [];
      for (const entry of node.attachments) {
        const previous = seen.get(entry.id);
        if (previous?.data === entry.dataUrl) { refs.push(previous.ref); continue; }
        const match = /^data:[^,;\r\n]*;base64,([A-Za-z0-9+/]+={0,2})$/.exec(entry.dataUrl);
        if (!match) throw new ApiError(400, 'В JSON должны быть встроенные вложения, а не ссылки на чужой сервер.');
        const bytes = Buffer.from(match[1], 'base64');
        const row = fileMeta(projectId, entry.name, bytes);
        await store(row, bytes);
        rows.push(row);
        const ref = attachmentRef(row);
        seen.set(entry.id, { data: entry.dataUrl, ref });
        refs.push(ref);
      }
      nodes[node.id] = { ...node, attachments: refs };
    }
    return { rows, nodes };
  } catch (error) {
    await cleanupImport(projectId, rows);
    throw error;
  }
}
export async function cleanupImport(projectId: string, rows: Row[]) {
  await Promise.all(rows.map((row) => rm(/* turbopackIgnore: true */ pathOf(projectId, row.id), { force: true }).catch(() => {})));
}

export async function canonicalAttachments(tx: Reader, projectId: string, doc: MindMapDoc): Promise<MindMapDoc> {
  const list = Object.values(doc.nodes).flatMap((n) => n.attachments ?? []);
  if (!list.length) return doc;
  const ids = [...new Set(list.map((a) => a.id))];
  if (ids.length > 2000 || ids.some((id) => !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))) throw new ApiError(400, 'Некорректное вложение.');
  const rows = await tx.select().from(attachments).where(and(eq(attachments.projectId, projectId), inArray(attachments.id, ids)));
  const refs = new Map(rows.map((row) => [row.id, row]));
  if (refs.size !== ids.length) throw new ApiError(400, 'Вложения не найдены в этом проекте.');
  const nodes = Object.fromEntries(Object.entries(doc.nodes).map(([id, n]) => [id, n.attachments?.length ? { ...n, attachments: n.attachments.map((a) => {
    const row = refs.get(a.id)!;
    // Имя и тип зашифрованного файла знает только клиент; адрес всегда задаёт сервер.
    return row.mime === ENCRYPTED_MIME || a.name.startsWith('{"v":1,') ? { ...a, dataUrl: attachmentRef(row).dataUrl } : attachmentRef(row);
  }) } : n]));
  return { ...doc, nodes };
}

export async function serveFile(projectId: string, fileId: string, download: boolean) {
  const [row] = await db.select().from(attachments).where(and(eq(attachments.id, fileId), eq(attachments.projectId, projectId)));
  if (!row) throw new ApiError(404, 'Вложение не найдено.');
  const bytes = await readFile(/* turbopackIgnore: true */ pathOf(projectId, fileId)).catch(() => null);
  if (!bytes) throw new ApiError(404, 'Файл отсутствует в папке вложений.');
  const name = encodeURIComponent(row.name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(new Uint8Array(bytes), { headers: {
    'Content-Type': row.mime, 'Content-Length': String(bytes.length), 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, no-store',
    'Content-Disposition': `${download || !row.mime.startsWith('image/') ? 'attachment' : 'inline'}; filename*=UTF-8''${name}`,
  } });
}
