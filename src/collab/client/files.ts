'use client';

import { useEffect, useState } from 'react';
import type { MindMapDoc, NodeAttachment } from '@/legacy/types/mindmap';
import { cryptoReady, isSealedFile, openFile, sealFile } from '../crypto/envelope';
import { MAX_MODEL_BYTES } from '../protocol';
import { rawFetch, RequestFailure } from './raw-api';

type Obj = Record<string, unknown>;
const bufferCache = new Map<string, Promise<ArrayBuffer>>();
let cachedBytes = 0;
const urlCache = new Map<string, string>();
const fileId = (a: NodeAttachment) => /\/files\/([0-9a-f-]{36})/i.exec(a.dataUrl)?.[1] ?? null;
export const isServerFile = (a: { dataUrl: string }) => /\/api\/board\//.test(a.dataUrl);

function fromDataUrl(url: string): Uint8Array<ArrayBuffer> {
  const comma = url.indexOf(','), head = url.slice(0, comma), body = url.slice(comma + 1);
  if (!/;base64/i.test(head)) return new TextEncoder().encode(decodeURIComponent(body));
  const text = atob(body), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** Содержимое вложения в ArrayBuffer. Шифртекст скачивается и расшифровывается только на устройстве. */
export async function attachmentBytes(a: NodeAttachment): Promise<ArrayBuffer> {
  if (!isServerFile(a)) return fromDataUrl(a.dataUrl).buffer;
  const cacheKey = a.dataUrl;
  let job = bufferCache.get(cacheKey);
  if (!job) {
    job = (async () => {
      const reply = await rawFetch(a.dataUrl.replace(/^.*\/api\/board\//, ''));
      if (!reply.ok) throw new RequestFailure(reply.status, `Не удалось загрузить «${a.name}».`);
      const bytes = new Uint8Array(await reply.arrayBuffer());
      // Файл без заголовка TFE1 ещё ждёт миграции: он лежит на сервере открытым.
      if (!a.fk || !isSealedFile(bytes)) return bytes.buffer;
      await cryptoReady();
      return openFile(bytes, a.fk).buffer;
    })();
    bufferCache.set(cacheKey, job);
    job.then((b) => { cachedBytes += b.byteLength; if (cachedBytes > 120 * 1024 * 1024) { bufferCache.clear(); cachedBytes = 0; } }, () => bufferCache.delete(cacheKey));
  }
  return job;
}
const SAFE_IMAGE = /^image\/(png|jpeg|gif|webp|avif|bmp)$/;
/** Адрес для <img>: data: или blob: с расшифрованной картинкой. */
export async function attachmentUrl(a: NodeAttachment): Promise<string> {
  if (!isServerFile(a) || !a.fk) return a.dataUrl;
  const known = urlCache.get(a.dataUrl);
  if (known) return known;
  const url = URL.createObjectURL(new Blob([await attachmentBytes(a)], { type: SAFE_IMAGE.test(a.mime) || a.mime === 'image/svg+xml' ? a.mime : 'application/octet-stream' }));
  urlCache.set(a.dataUrl, url);
  return url;
}
export function useAttachmentUrl(a: NodeAttachment | null): string {
  const instant = !a ? '' : !isServerFile(a) || !a.fk ? a.dataUrl : urlCache.get(a.dataUrl) ?? a.thumb ?? '';
  const [loaded, setLoaded] = useState<{ for: string; url: string } | null>(null);
  const source = a?.dataUrl ?? '';
  useEffect(() => {
    if (!a || a.kind !== 'image') return;
    let alive = true;
    void attachmentUrl(a).then((url) => { if (alive) setLoaded({ for: source, url }); }, () => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);
  return loaded?.for === source ? loaded.url : instant;
}
export async function toDataUrl(a: NodeAttachment): Promise<string> {
  if (!isServerFile(a)) return a.dataUrl;
  const blob = new Blob([await attachmentBytes(a)], { type: a.mime });
  return new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(new Error('Не удалось прочитать вложение.')); r.readAsDataURL(blob); });
}

/** Загружает файл в карту. encrypted=true: на сервер уходит только шифртекст, ключ — внутри зашифрованного узла. */
export async function uploadAttachment(mapId: string, encrypted: boolean, meta: Omit<NodeAttachment, 'dataUrl' | 'id'>, bytes: Uint8Array<ArrayBuffer>): Promise<NodeAttachment> {
  if (bytes.length > MAX_MODEL_BYTES) throw new Error(`«${meta.name}» больше 50 МБ. Уменьшите файл и попробуйте снова.`);
  await cryptoReady();
  const sealed = encrypted ? sealFile(bytes) : null;
  const reply = await rawFetch(`projects/${mapId}/files`, {
    method: 'POST', body: sealed ? sealed.bytes : bytes,
    headers: sealed ? { 'X-File-Encrypted': '1' } : { 'X-File-Name': encodeURIComponent(meta.name) },
  });
  const body = await reply.json().catch(() => null) as (NodeAttachment & { error?: string }) | null;
  if (!reply.ok || !body) throw new RequestFailure(reply.status, body?.error || (reply.status === 413 ? 'Файл слишком большой для сервера.' : 'Не удалось загрузить файл.'));
  return { ...body, name: meta.name, mime: meta.mime, kind: meta.kind, size: bytes.length, addedAt: meta.addedAt, ...(sealed ? { fk: sealed.key } : {}), ...(meta.thumb ? { thumb: meta.thumb } : {}) };
}

/** Вложения, вставленные прямо в карту (data:) или взятые из другой карты, переносим в файлы этой карты. */
const uploaded = new Map<string, Promise<NodeAttachment>>();
export async function externalizeNode(node: Obj, mapId: string, encrypted: boolean): Promise<Obj> {
  const list = node.attachments as NodeAttachment[] | undefined;
  if (!list?.length || list.every((a) => a.dataUrl.includes(`/projects/${mapId}/files/`))) return node;
  const attachments = await Promise.all(list.map((a) => {
    if (a.dataUrl.includes(`/projects/${mapId}/files/`)) return a;
    const key = `${mapId}:${a.id}:${a.dataUrl.length}`;
    let job = uploaded.get(key);
    if (!job) {
      job = attachmentBytes(a).then((b) => uploadAttachment(mapId, encrypted, a, new Uint8Array(b)));
      uploaded.set(key, job); job.catch(() => uploaded.delete(key));
    }
    return job;
  }));
  return { ...node, attachments };
}
export const withoutAttachments = (doc: MindMapDoc): MindMapDoc => ({ ...doc, nodes: Object.fromEntries(Object.entries(doc.nodes).map(([id, n]) => { const { attachments: _drop, ...rest } = n; return [id, rest]; })) as MindMapDoc['nodes'] });
export const hasAttachments = (doc: MindMapDoc) => Object.values(doc.nodes).some((n) => n.attachments?.length);
export { fileId };
