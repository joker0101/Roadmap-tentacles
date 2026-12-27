import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import type { MindMapDoc, MindWorkspace } from '@/legacy/types/mindmap';
import { b64, cryptoReady, legacyFileKey, openFile, sealFile, unb64 } from '../crypto/envelope';
import { vaultGet } from './vault';

/**
 * localStorage с шифрованием. Карты, черновики и список карт лежат на диске шифртекстом,
 * открытые значения живут только в памяти вкладки. Ключ выводится из личного ключа пользователя,
 * который открывает мастер-ключ из пароля. Пока ключа нет (не вошли), прежние данные не читаются:
 * они отложены под именем «tentacles-locked:…» и вернутся после входа.
 */
const WORKSPACE = 'tentacles_workspace_v1';
const guarded = (name: string) => name === WORKSPACE || name === `${WORKSPACE}_damaged` || name === 'tentacles_directory_cache_v1' || name === 'tentacles_local_backup' || name.startsWith('tentacles-shared-base:') || name.startsWith('tentacles-offline-draft:') || name.startsWith('tentacles-offline-copy:');
const PREFIX = 'tl1:';
const STASH = 'tentacles-locked:';
const memory = new Map<string, string>();
let key: string | null = null;
let owner: string | null = null;
export const storeOwner = () => owner;

const deriveKey = (privateKey: Uint8Array) => legacyFileKey(privateKey, 'local-storage');
const ownerOf = (raw: string) => raw.slice(PREFIX.length, raw.indexOf(':', PREFIX.length));
const seal = (name: string, value: string) => `${PREFIX}${owner}:${b64(sealFile(deflateSync(strToU8(`${name}\n${value}`), { level: 1 }), key!).bytes)}`;
function open(name: string, raw: string): string | null {
  try {
    const text = strFromU8(inflateSync(openFile(unb64(raw.slice(raw.indexOf(':', PREFIX.length) + 1)), key!)));
    return text.startsWith(`${name}\n`) ? text.slice(name.length + 1) : null;
  } catch { return null; }
}
/** Отложенное при выходе без ключа лежит открытым, как лежало и раньше: закроется при первом же входе с ключом. */
const reopen = (name: string, raw: string) => (raw.startsWith(PREFIX) ? open(name, raw) : raw);
const names = () => { try { return Object.keys(localStorage); } catch { return []; } };

function readDisk() {
  for (const name of names()) {
    if (!guarded(name) || memory.has(name)) continue;
    const raw = localStorage.getItem(name)!;
    if (!raw.startsWith(PREFIX)) { memory.set(name, raw); continue; }
    const value = key && ownerOf(raw) === owner ? open(name, raw) : null;
    if (value !== null) memory.set(name, value);
    else try { localStorage.setItem(`${STASH}${ownerOf(raw)}:${name}`, raw); localStorage.removeItem(name); } catch { /* места нет: шифртекст остаётся на месте */ }
  }
}
function sealDisk() {
  for (const [name, value] of memory) { try { if (!localStorage.getItem(name)?.startsWith(`${PREFIX}${owner}:`)) localStorage.setItem(name, seal(name, value)); } catch { /* места нет: повторим при следующей записи */ } }
}

/** До запуска редактора: ключ из хранилища устройства открывает локальные карты. */
export async function bootStore() {
  await cryptoReady();
  const found = names().filter(guarded).map((n) => localStorage.getItem(n)!).find((v) => v.startsWith(PREFIX));
  if (found) {
    const saved = await vaultGet<{ privateKey: string | null }>(`profile:${ownerOf(found)}`);
    if (saved?.privateKey) { key = deriveKey(unb64(saved.privateKey)); owner = ownerOf(found); }
  }
  readDisk();
  if (key) sealDisk();
}
/** Ключ открыт (вход, пароль, другое устройство): возвращаем отложенные карты и закрываем всё, что лежало открытым. */
export function unlockStore(profileId: string, privateKey: Uint8Array) {
  const next = deriveKey(privateKey);
  if (key === next && owner === profileId) return;
  key = next; owner = profileId;
  const prefix = `${STASH}${owner}:`, extra: MindMapDoc[] = [];
  for (const name of names()) {
    if (!name.startsWith(prefix)) continue;
    const target = name.slice(prefix.length), value = reopen(target, localStorage.getItem(name)!);
    if (value === null) continue;
    if (target === WORKSPACE && memory.has(WORKSPACE)) {
      try {
        const now = JSON.parse(memory.get(WORKSPACE)!) as MindWorkspace, old = JSON.parse(value) as MindWorkspace;
        const have = new Set(now.maps.map((m) => m.id));
        extra.push(...old.maps.filter((m) => !have.has(m.id)));
        memory.set(WORKSPACE, JSON.stringify({ ...now, maps: [...now.maps, ...old.maps.filter((m) => !have.has(m.id))] }));
      } catch { continue; }
    } else {
      if (target === WORKSPACE) { try { extra.push(...(JSON.parse(value) as MindWorkspace).maps); } catch { /* повреждено */ } }
      if (!memory.has(target)) memory.set(target, value);
    }
    try { localStorage.setItem(target, seal(target, memory.get(target)!)); localStorage.removeItem(name); } catch { /* места нет: отложенная копия остаётся */ }
  }
  sealDisk();
  if (extra.length) window.dispatchEvent(new CustomEvent('tentacles:maps-unlocked', { detail: { maps: extra } }));
}

export const store = {
  getItem: (name: string): string | null => (guarded(name) ? memory.get(name) ?? null : localStorage.getItem(name)),
  setItem(name: string, value: string) {
    if (!guarded(name)) { localStorage.setItem(name, value); return; }
    memory.set(name, value);
    localStorage.setItem(name, key ? seal(name, value) : value);
  },
  /** Выход из аккаунта: оставшиеся карты откладываем до следующего входа, чтобы гость их не видел. */
  park(profileId: string) {
    const value = memory.get(WORKSPACE);
    if (value === undefined) return;
    localStorage.setItem(`${STASH}${profileId}:${WORKSPACE}`, key ? seal(WORKSPACE, value) : value);
    memory.delete(WORKSPACE); localStorage.removeItem(WORKSPACE);
  },
  removeItem(name: string) { memory.delete(name); localStorage.removeItem(name); },
  /** Имена с префиксом по возрастанию (ISO-время в конце — по дате). Значения читаются через getItem, то есть расшифрованы. */
  keys: (prefix: string): string[] => [...new Set([...names(), ...memory.keys()])].filter((n) => n.startsWith(prefix)).sort(),
};

// Другая вкладка записала данные: обновляем память раньше, чем их прочитает редактор.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (!e.key || !guarded(e.key)) return;
  if (e.newValue === null) { if (!names().some((n) => n.startsWith(STASH) && n.endsWith(`:${e.key}`))) memory.delete(e.key); return; }
  const value = !e.newValue.startsWith(PREFIX) ? e.newValue : key && ownerOf(e.newValue) === owner ? open(e.key, e.newValue) : null;
  if (value !== null) memory.set(e.key, value);
});
