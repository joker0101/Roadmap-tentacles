/**
 * Шифрование карты «по полям» (этап 5.2). Без зависимостей от Next.js, БД и DOM.
 *
 * Структура дерева (id, порядок, статусы, сроки, цвета) остаётся открытой: сервер сливает правки
 * по узлам и полям. Всё, что написал пользователь, заменяется строкой JSON вида
 * { v, alg, nonce, ciphertext } — серверу она непрозрачна.
 *
 * nonce не случайный, а синтетический: BLAKE2b-192 с ключом от (контекст, текст) — приём SIV.
 * Одинаковое значение ОДНОГО И ТОГО ЖЕ поля даёт одинаковый шифртекст, поэтому трёхстороннее
 * слияние на сервере работает без расшифровки. Утекает только факт «поле вернулось к прежнему
 * значению»; значения разных узлов и полей между собой не сравнимы (контекст входит в nonce).
 */
import sodium from 'libsodium-wrappers-sumo';

const ALG = 'XChaCha20-Poly1305';
const PREFIX = '{"v":1,"alg":"XChaCha20-Poly1305","nonce":"';
const enc = new TextEncoder();
const dec = new TextDecoder();

export class SealError extends Error {}
export const cryptoReady = () => sodium.ready;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v && typeof v === 'object' && !Array.isArray(v));
export const b64 = (bytes: Uint8Array) => sodium.to_base64(bytes, sodium.base64_variants.ORIGINAL);
export const unb64 = (text: string) => sodium.from_base64(text, sodium.base64_variants.ORIGINAL);

export function isSealed(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PREFIX) && /^[A-Za-z0-9+/=]{32}","ciphertext":"[A-Za-z0-9+/=]{24,}"\}$/.test(value.slice(PREFIX.length));
}

const nonceKeys = new WeakMap<Uint8Array, Uint8Array>();
function nonceKey(key: Uint8Array) {
  let derived = nonceKeys.get(key);
  if (!derived) { derived = sodium.crypto_generichash(32, enc.encode('tentacles:siv-nonce:v1'), key); nonceKeys.set(key, derived); }
  return derived;
}

export function sealString(key: Uint8Array, plain: string, context: string): string {
  if (key.length !== 32) throw new SealError('Ключ должен быть 256 бит.');
  const aad = enc.encode(context);
  const body = enc.encode(plain);
  const size = new Uint8Array(4); new DataView(size.buffer).setUint32(0, aad.length);
  const seed = new Uint8Array(4 + aad.length + body.length);
  seed.set(size); seed.set(aad, 4); seed.set(body, 4 + aad.length);
  const nonce = sodium.crypto_generichash(24, seed, nonceKey(key));
  const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(body, aad, null, nonce, key);
  return JSON.stringify({ v: 1, alg: ALG, nonce: b64(nonce), ciphertext: b64(ciphertext) });
}

/** Открытая строка возвращается как есть (карта ещё не мигрирована). keys — от нового ключа к старым. */
export function openString(keys: Uint8Array[], value: string, context: string): string {
  if (!isSealed(value)) return value;
  const box = JSON.parse(value) as { nonce: string; ciphertext: string };
  const nonce = unb64(box.nonce), cipher = unb64(box.ciphertext), aad = enc.encode(context);
  for (const key of keys) {
    try { return dec.decode(sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, cipher, aad, nonce, key)); }
    catch { /* следующий ключ */ }
  }
  throw new SealError('Нет ключа для расшифровки этой карты.');
}

const ctx = (mapId: string, owner: string, field: string) => `tentacles:map:${mapId}:${owner}:${field}`;
export const titleContext = (mapId: string) => ctx(mapId, 'map', 'title');
export const commentContext = (mapId: string, nodeId: string) => ctx(mapId, nodeId, 'comment');
export const viewKeyContext = (mapId: string) => ctx(mapId, 'map', 'view-key');

/* ---------- файлы: «TFE1» | nonce(24) | шифртекст; у каждого файла собственный ключ ---------- */

const FILE_MAGIC = enc.encode('TFE1');
export const FILE_OVERHEAD = 4 + 24 + 16;
const FILE_AAD = enc.encode('tentacles:file:v1');

/** Ключ файла, который уже лежал на сервере открытым: выводится из ключа карты, поэтому прерванную миграцию можно продолжить. */
export const legacyFileKey = (mapKey: Uint8Array, fileId: string) => b64(sodium.crypto_generichash(32, enc.encode(`tentacles:legacy-file:${fileId}`), mapKey));
export function sealFile(plain: Uint8Array, fixedKey?: string): { bytes: Uint8Array<ArrayBuffer>; key: string } {
  const key = fixedKey ? unb64(fixedKey) : sodium.randombytes_buf(32), nonce = sodium.randombytes_buf(24);
  const cipher = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, FILE_AAD, null, nonce, key);
  const bytes = new Uint8Array(4 + 24 + cipher.length);
  bytes.set(FILE_MAGIC); bytes.set(nonce, 4); bytes.set(cipher, 28);
  return { bytes, key: b64(key) };
}
export const isSealedFile = (bytes: Uint8Array) => bytes.length > FILE_OVERHEAD - 1 && FILE_MAGIC.every((v, i) => bytes[i] === v);
export function openFile(bytes: Uint8Array, key: string): Uint8Array<ArrayBuffer> {
  if (!isSealedFile(bytes)) throw new SealError('Неизвестный формат зашифрованного файла.');
  try { return new Uint8Array(sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, bytes.subarray(28), FILE_AAD, bytes.subarray(4, 28), unb64(key))); }
  catch { throw new SealError('Файл повреждён или ключ не подходит.'); }
}

/* ---------- узлы и документ ---------- */

const TEXT_FIELDS = ['text', 'note', 'meta'] as const;

export function sealNode(node: Obj, key: Uint8Array, mapId: string): Obj {
  const id = String(node.id);
  const out: Obj = { ...node };
  const seal = (value: string, field: string) => sealString(key, value, ctx(mapId, id, field));
  for (const field of TEXT_FIELDS) if (typeof out[field] === 'string' && out[field]) out[field] = seal(out[field] as string, field);
  if (Array.isArray(out.videos) && out.videos.length) out.videos = seal(JSON.stringify(out.videos), 'videos');
  if (isObj(out.customIcon)) { out.customIconEnc = seal(JSON.stringify(out.customIcon), 'customIcon'); delete out.customIcon; }
  if (typeof out.customSvg === 'string' && out.customSvg) { out.customSvgEnc = seal(out.customSvg, 'customSvg'); delete out.customSvg; }
  if (Array.isArray(out.stickerItems) && out.stickerItems.length) out.stickerItems = seal(JSON.stringify(out.stickerItems), 'stickerItems');
  if (Array.isArray(out.tasks)) out.tasks = out.tasks.map((t: Obj) => ({ ...t, text: t.text ? seal(String(t.text), `task:${t.id}`) : '' }));
  if (Array.isArray(out.attachments)) out.attachments = out.attachments.map((a: Obj) => {
    // Имя, тип, ключ файла и миниатюра — внутри шифртекста. Серверу остаются id и размер.
    const { fk, thumb, ...rest } = a;
    const secret = { n: a.name, m: a.mime, d: a.kind, ...(fk ? { k: fk } : {}), ...(thumb ? { t: thumb } : {}) };
    return { ...rest, name: seal(JSON.stringify(secret), `attachment:${a.id}`), mime: 'application/octet-stream', kind: 'file' };
  });
  return out;
}

export function openNode(node: Obj, keys: Uint8Array[], mapId: string): Obj {
  const id = String(node.id);
  const out: Obj = { ...node };
  const open = (value: string, field: string) => openString(keys, value, ctx(mapId, id, field));
  for (const field of TEXT_FIELDS) if (typeof out[field] === 'string') out[field] = open(out[field] as string, field);
  if (typeof out.videos === 'string') out.videos = JSON.parse(open(out.videos, 'videos'));
  if (typeof out.customIconEnc === 'string') { out.customIcon = JSON.parse(open(out.customIconEnc, 'customIcon')); delete out.customIconEnc; }
  if (typeof out.customSvgEnc === 'string') { out.customSvg = open(out.customSvgEnc, 'customSvg'); delete out.customSvgEnc; }
  if (typeof out.stickerItems === 'string') out.stickerItems = JSON.parse(open(out.stickerItems, 'stickerItems'));
  if (Array.isArray(out.tasks)) out.tasks = out.tasks.map((t: Obj) => ({ ...t, text: open(String(t.text ?? ''), `task:${t.id}`) }));
  if (Array.isArray(out.attachments)) out.attachments = out.attachments.map((a: Obj) => {
    if (!isSealed(a.name)) return a;
    const s = JSON.parse(open(a.name, `attachment:${a.id}`)) as Obj;
    return { ...a, name: s.n, mime: s.m, kind: s.d, ...(s.k ? { fk: s.k } : {}), ...(s.t ? { thumb: s.t } : {}) };
  });
  return out;
}

const sealLinks = (links: unknown, key: Uint8Array, mapId: string) =>
  Array.isArray(links) ? links.map((l: Obj) => (l.label ? { ...l, label: sealString(key, String(l.label), ctx(mapId, String(l.id), 'link')) } : l)) : links;
const openLinks = (links: unknown, keys: Uint8Array[], mapId: string) =>
  Array.isArray(links) ? links.map((l: Obj) => (l.label ? { ...l, label: openString(keys, String(l.label), ctx(mapId, String(l.id), 'link')) } : l)) : links;

export function sealDoc<T extends { id: string }>(input: T, key: Uint8Array): T {
  const doc = input as unknown as Obj;
  return {
    ...doc, title: sealString(key, String(doc.title), titleContext(input.id)), links: sealLinks(doc.links, key, input.id),
    nodes: Object.fromEntries(Object.entries(doc.nodes as Obj).map(([id, n]) => [id, sealNode(n as Obj, key, input.id)])),
  } as unknown as T;
}
export function openDoc<T extends { id: string }>(input: T, keys: Uint8Array[]): T {
  const doc = input as unknown as Obj;
  return {
    ...doc, title: openString(keys, String(doc.title), titleContext(input.id)), links: openLinks(doc.links, keys, input.id),
    nodes: Object.fromEntries(Object.entries(doc.nodes as Obj).map(([id, n]) => [id, openNode(n as Obj, keys, input.id)])),
  } as unknown as T;
}

/** Правка (diff) шифруется так же, как документ: before совпадает с шифртекстом на сервере. */
export function sealChange<T extends { scope: string; key: string; before: unknown; after: unknown }>(change: T, key: Uint8Array, mapId: string): T {
  const one = (value: unknown) => {
    if (value === null || value === undefined) return value;
    if (change.scope === 'node') return sealNode(value as Obj, key, mapId);
    if (change.key === 'title') return sealString(key, String(value), titleContext(mapId));
    if (change.key === 'links') return sealLinks(value, key, mapId);
    return value;
  };
  return { ...change, before: one(change.before), after: one(change.after) };
}

/** Первое поле, где в зашифрованной карте остался открытый текст (null — всё в порядке). Работает без ключа. */
export function findPlaintext(input: unknown): string | null {
  const doc = input as Obj;
  const bad = (v: unknown) => typeof v === 'string' && v !== '' && !isSealed(v);
  if (bad(doc.title)) return 'title';
  for (const l of (doc.links as Obj[] | undefined) ?? []) if (bad(l.label)) return 'links';
  for (const n of Object.values(doc.nodes as Record<string, Obj>)) {
    for (const field of TEXT_FIELDS) if (bad(n[field])) return field;
    if (n.customIcon || (n.customIconEnc !== undefined && !isSealed(n.customIconEnc))) return 'customIcon';
    if (n.customSvg || (n.customSvgEnc !== undefined && !isSealed(n.customSvgEnc))) return 'customSvg';
    if (n.videos !== undefined && n.videos !== null && !isSealed(n.videos) && !(Array.isArray(n.videos) && !n.videos.length)) return 'videos';
    if (n.stickerItems !== undefined && n.stickerItems !== null && !isSealed(n.stickerItems) && !(Array.isArray(n.stickerItems) && !n.stickerItems.length)) return 'stickerItems';
    for (const t of (n.tasks as Obj[] | undefined) ?? []) if (bad(t.text)) return 'tasks';
    for (const a of (n.attachments as Obj[] | undefined) ?? []) if (!isSealed(a.name)) return 'attachments';
  }
  return null;
}
