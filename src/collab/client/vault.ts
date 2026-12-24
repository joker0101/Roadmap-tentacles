/**
 * Хранилище ключей на устройстве. В HTTPS и на localhost: IndexedDB, данные зашифрованы неизвлекаемым
 * ключом WebCrypto (его нельзя прочитать из JavaScript). На обычном http:// WebCrypto недоступен —
 * тогда ключи живут только в sessionStorage этой вкладки.
 */
const DB = 'tentacles-vault';
const secure = () => typeof indexedDB !== 'undefined' && Boolean(globalThis.crypto?.subtle);

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('items');
    req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error);
  });
}
async function run<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((ok, fail) => { const req = action(db.transaction('items', mode).objectStore('items')); req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); }); }
  finally { db.close(); }
}
async function wrapKey(): Promise<CryptoKey> {
  const saved = await run<CryptoKey | undefined>('readonly', (s) => s.get('wrap-key'));
  if (saved) return saved;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  try { await run('readwrite', (s) => s.add(key, 'wrap-key')); return key; }
  catch { return (await run<CryptoKey | undefined>('readonly', (s) => s.get('wrap-key'))) ?? key; }
}

export async function vaultGet<T>(name: string): Promise<T | null> {
  try {
    if (!secure()) return JSON.parse(sessionStorage.getItem(`${DB}:${name}`) || 'null') as T | null;
    const item = await run<{ iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer } | undefined>('readonly', (s) => s.get(name));
    if (!item) return null;
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: item.iv }, await wrapKey(), item.data))) as T;
  } catch { return null; }
}
export async function vaultSet(name: string, value: unknown): Promise<void> {
  try {
    if (!secure()) { sessionStorage.setItem(`${DB}:${name}`, JSON.stringify(value)); return; }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKey(), new TextEncoder().encode(JSON.stringify(value)));
    await run('readwrite', (s) => s.put({ iv, data }, name));
  } catch { /* приватный режим: ключи останутся в памяти до закрытия вкладки */ }
}
export async function vaultDelete(name: string): Promise<void> {
  try { if (secure()) await run('readwrite', (s) => s.delete(name)); else sessionStorage.removeItem(`${DB}:${name}`); } catch { /* ignore */ }
}
/** Сессию отозвали или вышли из аккаунта: ключей на устройстве не остаётся. */
export async function vaultClear(): Promise<void> {
  try {
    if (secure()) await run('readwrite', (s) => s.clear());
    else for (const name of Object.keys(sessionStorage)) if (name.startsWith(`${DB}:`)) sessionStorage.removeItem(name);
  } catch { /* ignore */ }
}
