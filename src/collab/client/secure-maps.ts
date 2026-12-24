'use client';

import type { MindMapDoc } from '@/legacy/types/mindmap';
import { cryptoReady, legacyFileKey, openString, sealDoc, sealFile, sealString, viewKeyContext } from '../crypto/envelope';
import { fromB64, toB64 } from '../crypto/core';
import { newId, type Directory, type Project } from '../protocol';
import { api, downloadData, mapKeyVersion, offlineDocument } from './api';
import { addMapKey, keysForMap, keyToHash, newMapKey, wrapForMembers } from './keyring';
import { rawApi, rawFetch, RequestFailure, sendJson } from './raw-api';

const withLegacyKeys = (doc: MindMapDoc, key: Uint8Array): MindMapDoc => ({ ...doc, nodes: Object.fromEntries(Object.entries(doc.nodes).map(([id, n]) => [id, n.attachments ? { ...n, attachments: n.attachments.map((a) => (a.fk ? a : { ...a, fk: legacyFileKey(key, a.id) })) } : n])) });

/** Смена ключа карты. Первый раз — шифрование открытой карты, дальше — ротация (например, при отзыве участника). */
async function rekey(id: string): Promise<{ key: Uint8Array; version: number }> {
  for (let attempt = 0; ; attempt++) {
    const project = await api<Project>(`projects/${id}`);
    const version = (project.keyVersion ?? 0) + 1, key = await newMapKey();
    const document = version === 1 ? withLegacyKeys(project.document, key) : project.document;
    // Ключ сохраняем до запроса: если ответ потеряется, карта всё равно откроется.
    const grants = await wrapForMembers(id, key);
    try {
      await rawApi(`projects/${id}/rekey`, sendJson('POST', { operationId: newId(), current: project.revision, keyVersion: version, document: sealDoc(document, key), grants }));
      await addMapKey(id, version, key);
      await api(`projects/${id}`);
      window.dispatchEvent(new CustomEvent('tentacles:shared-revision', { detail: { projectId: id } }));
      return { key, version };
    } catch (e) { if (!(e instanceof RequestFailure && e.status === 409) || attempt >= 3) throw e; }
  }
}
export const rotateMapKey = (id: string) => rekey(id);

/** Шифрует карту вместе с историей версий, копиями и файлами. Прерванную работу можно запустить снова. */
export async function encryptMap(id: string, onStep: (text: string) => void) {
  await cryptoReady();
  if (!mapKeyVersion(id)) await api(`projects/${id}`);
  if (!mapKeyVersion(id)) { onStep('шифруем карту'); await rekey(id); }
  const keys = await keysForMap(id, mapKeyVersion(id));
  // Архив открытого периода шифруем самым первым ключом: им же выведены ключи старых файлов.
  const key = keys[keys.length - 1];
  const rest = await rawApi<{ versions: string[]; backups: string[]; files: { id: string }[] }>(`projects/${id}/archive`);
  let done = 0;
  const total = rest.versions.length + rest.backups.length + rest.files.length;
  for (const kind of ['versions', 'backups'] as const) for (const item of rest[kind]) {
    onStep(`архив ${++done} из ${total}`);
    const { archived } = await rawApi<{ archived: MindMapDoc }>(`projects/${id}/archive/${kind}/${item}`);
    await rawApi(`projects/${id}/archive/${kind}/${item}`, sendJson('PUT', sealDoc(withLegacyKeys({ ...archived, id }, key), key)));
  }
  for (const file of rest.files) {
    onStep(`архив ${++done} из ${total}`);
    const reply = await rawFetch(`projects/${id}/files/${file.id}`);
    if (!reply.ok) continue; // файла уже нет на диске
    const sealed = sealFile(new Uint8Array(await reply.arrayBuffer()), legacyFileKey(key, file.id));
    await rawApi(`projects/${id}/archive/files/${file.id}`, { method: 'PUT', body: sealed.bytes });
  }
}

export async function plainMaps() {
  const dir = await api<Directory>('directory');
  return dir.projects.filter((p) => p.role === 'owner' && !p.keyVersion);
}
/** «Зашифровать мои карты»: сначала копия на устройство, потом миграция. */
export async function encryptAllMaps(onStep: (text: string) => void) {
  const list = await plainMaps();
  if (!list.length) return 0;
  onStep('сохраняем копию карт на устройство');
  const maps = [];
  for (const p of list) maps.push(await offlineDocument((await api<Project>(`projects/${p.id}`)).document, true));
  downloadData(new Blob([JSON.stringify({ schemaVersion: 4, activeMapId: maps[0].id, theme: 'europa', maps, updatedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' }), `ТЕНТАКЛИ — копия до шифрования ${new Date().toISOString().slice(0, 10)}.json`);
  for (const [i, p] of list.entries()) await encryptMap(p.id, (s) => onStep(`карта ${i + 1} из ${list.length}: ${s}`));
  window.dispatchEvent(new CustomEvent('tentacles:auth-changed'));
  return list.length;
}

/* ---------- гостевая ссылка: снимок зашифрован отдельным ключом, который есть только в адресе ---------- */

export interface Publication { published: boolean; token: string | null; publishedAt: string | null; publishedRevision: number | null; revision: number; keyEnc?: string | null; id?: string; keyVersion?: number }
export async function publicationUrl(origin: string, pub: Publication): Promise<string> {
  if (!pub.keyVersion || !pub.id) return `${origin}/published/${pub.token}`;
  if (!pub.keyEnc) return `${origin}/view/${pub.token}`;
  const key = openString(await keysForMap(pub.id, pub.keyVersion), pub.keyEnc, viewKeyContext(pub.id));
  return `${origin}/view/${pub.token}#key=${await keyToHash(await fromB64(key))}`;
}
export async function publishMap(id: string, current: Publication | null): Promise<Publication> {
  const project = await api<Project>(`projects/${id}`);
  if (!project.keyVersion) return rawApi<Publication>(`projects/${id}/publish`, { method: 'POST' });
  const keys = await keysForMap(id, project.keyVersion);
  const viewKey = current?.published && current.keyEnc ? await fromB64(openString(keys, current.keyEnc, viewKeyContext(id))) : await newMapKey();
  return rawApi<Publication>(`projects/${id}/publish`, sendJson('POST', { document: sealDoc(project.document, viewKey), keyEnc: sealString(keys[0], await toB64(viewKey), viewKeyContext(id)) }));
}
/** Часть адреса приглашения с ключом. Ключ после # не уходит на сервер. */
export async function inviteKeyPart(id: string): Promise<string> {
  const version = mapKeyVersion(id);
  if (!version) return '';
  const [key] = await keysForMap(id, version);
  return `&map=${id}&v=${version}&key=${await keyToHash(key)}`;
}
