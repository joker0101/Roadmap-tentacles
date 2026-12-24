import type { MindMapDoc, MindWorkspace, ThemeId } from '@/legacy/types/mindmap';
import { isSealed, openDoc, openString, sealChange, sealDoc, titleContext } from '../crypto/envelope';
import { newId, type Delta, type Project } from '../protocol';
import { externalizeNode, hasAttachments, toDataUrl, withoutAttachments } from './files';
import { addMapKey, keysForMap, knownKeys, loadKeys, newMapKey, refreshGrants, wrapNewMap } from './keyring';
import { rawApi, RequestFailure, sendJson } from './raw-api';
import { exportMapMarkdown, exportMapPdf, exportMapPng, exportMapSvg, type MapComments } from '@/legacy/utils/mindStorage';

export { RequestFailure, sendJson, deviceId } from './raw-api';

/* ---------- прозрачное шифрование: приложение работает с открытым документом, сервер — с шифртекстом ---------- */

type Obj = Record<string, unknown>;
const versionOf = new Map<string, number>();
export const mapKeyVersion = (id: string) => versionOf.get(id) ?? 0;
export const LOCKED_TITLE = '🔒 Зашифрованная карта';

function openTitle(item: Obj) {
  if (!isSealed(item.title)) return item;
  const id = String(item.id ?? item.projectId);
  try { return { ...item, title: openString(knownKeys(id), item.title, titleContext(id)) }; } catch { return { ...item, title: LOCKED_TITLE, locked: true }; }
}
async function openProject(item: Obj): Promise<Obj> {
  const id = String(item.id);
  if (typeof item.keyVersion === 'number') versionOf.set(id, Math.max(item.keyVersion, versionOf.get(id) ?? 0));
  if (!item.document) return openTitle(item);
  const doc = item.document as MindMapDoc;
  if (!isSealed(doc.title)) return item;
  const keys = await keysForMap(id, mapKeyVersion(id));
  const document = openDoc({ ...doc, id }, keys);
  return { ...item, title: document.title, document };
}
/** Расшифровывает все известные формы ответа: карта, список карт, конфликт правок. */
async function decode(body: unknown): Promise<unknown> {
  if (!body || typeof body !== 'object') return body;
  let out = body as Obj;
  if (out.id && (out.document || isSealed(out.title))) out = await openProject(out);
  if (Array.isArray(out.projects)) {
    if ((out.projects as Obj[]).some((p) => isSealed(p.title))) {
      await loadKeys().catch(() => {});
      if ((out.projects as Obj[]).some((p) => isSealed(p.title) && !knownKeys(String(p.id)).length)) await refreshGrants().catch(() => {});
    }
    out = { ...out, projects: await Promise.all((out.projects as Obj[]).map(openProject)) };
  }
  if (out.project && typeof out.project === 'object') out = { ...out, project: await openProject(out.project as Obj) };
  if (out.projectId && isSealed(out.title)) out = openTitle(out);
  return out;
}

const PATCH_PATH = /^projects\/([0-9a-f-]{36})$/i;
async function sealMutation(id: string, init: RequestInit): Promise<RequestInit> {
  const version = mapKeyVersion(id);
  const body = JSON.parse(String(init.body)) as { changes: Delta[] };
  const changes = [];
  for (const change of body.changes) changes.push(change.scope === 'node' && change.after ? { ...change, after: await externalizeNode(change.after as Obj, id, version > 0) } : change);
  if (!version) return { ...init, body: JSON.stringify({ ...body, changes }) };
  const [key] = await keysForMap(id, version);
  const headers = new Headers(init.headers); headers.set('X-Key-Version', String(version));
  return { ...init, headers, body: JSON.stringify({ ...body, changes: changes.map((c) => sealChange(c, key, id)) }) };
}

export async function api<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  const target = init?.method === 'PATCH' ? PATCH_PATH.exec(path)?.[1] : undefined;
  if (target && !versionOf.has(target)) await openProject(await rawApi<Obj>(`projects/${target}`));
  try { return await decode(await rawApi<unknown>(path, target ? await sealMutation(target, init!) : init)) as T; }
  catch (error) {
    if (error instanceof RequestFailure) {
      if (target && error.details.code === 'key_rotated' && !retried) {
        // Владелец сменил ключ. Перечитываем версию и повторяем: содержимое полей не изменилось.
        versionOf.delete(target);
        return api<T>(path, init, true);
      }
      if (error.details.project) error.details = await decode(error.details) as Obj;
      if (error.details.projectDocument && target) error.details = { ...error.details, projectDocument: (await openProject({ id: target, document: error.details.projectDocument })).document };
    }
    throw error;
  }
}

/** Создаёт приватную зашифрованную копию карты на сервере. Вложения отправляются следом, отдельными файлами. */
export async function createServerMap(doc: MindMapDoc): Promise<Project> {
  const key = await newMapKey(), wrapped = await wrapNewMap(key);
  const [made] = (await rawApi<{ projects: Project[] }>('import', sendJson('POST', { maps: [sealDoc(withoutAttachments(doc), key)], grants: { [doc.id]: wrapped } }))).projects;
  versionOf.set(doc.id, 1);
  await addMapKey(doc.id, 1, key);
  let project = await openProject(made as unknown as Obj) as unknown as Project;
  if (hasAttachments(doc)) {
    const changes = Object.values(doc.nodes).filter((n) => n.attachments?.length).map((n): Delta => ({ scope: 'node', key: n.id, before: JSON.parse(JSON.stringify(project.document.nodes[n.id])), after: n }));
    project = await api<Project>(`projects/${doc.id}`, sendJson('PATCH', { operationId: newId(), label: 'Добавлены вложения', changes }));
  }
  return project;
}

export function downloadData(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function offlineDocument(doc: MindMapDoc, tolerant: boolean) {
  const nodes = { ...doc.nodes };
  const cached = new Map<string, string>();
  for (const n of Object.values(doc.nodes)) {
    if (!n.attachments?.length) continue;
    const attachments = [];
    for (const a of n.attachments) {
      if (a.dataUrl.startsWith('data:')) { attachments.push(a); continue; }
      try {
        let dataUrl = cached.get(a.id);
        if (!dataUrl) {
          dataUrl = await toDataUrl(a);
          cached.set(a.id, dataUrl);
        }
        { const { fk: _key, ...plain } = a; attachments.push({ ...plain, dataUrl }); }
      } catch (error) { if (!tolerant) throw error; }
    }
    nodes[n.id] = { ...n, attachments };
  }
  return { ...doc, nodes };
}

export type ExportFormat = 'png' | 'svg' | 'pdf' | 'md' | 'json';
/** Файл собирается на этом устройстве из открытой карты. На сервер содержимое не отправляется. */
export async function exportDocument(doc: MindMapDoc, format: ExportFormat, theme: ThemeId, comments?: MapComments) {
  if (format === 'md') return exportMapMarkdown(doc, comments);
  const portable = await offlineDocument(doc, true);
  if (format === 'svg') return exportMapSvg(portable, theme);
  if (format === 'png' || format === 'pdf') {
    if (!await (format === 'png' ? exportMapPng : exportMapPdf)(portable, theme)) throw new Error(`Браузер не смог создать ${format.toUpperCase()}. Попробуйте SVG.`);
    return;
  }
  const workspace: MindWorkspace = { schemaVersion: 4, activeMapId: portable.id, theme, maps: [portable], updatedAt: new Date().toISOString() };
  downloadData(new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' }), `${portable.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 85) || 'Карта'}.json`);
}

export async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) { try { await navigator.clipboard.writeText(text); return; } catch { /* запрещено браузером: пробуем старый способ */ } }
  const el = document.createElement('textarea');
  el.value = text;
  el.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none';
  document.body.append(el); el.focus(); el.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } finally { el.remove(); }
  if (!copied) throw new Error('Скопируйте ссылку из поля вручную.');
}
