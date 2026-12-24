/**
 * Криптоядро ТЕНТАКЛИ (этап 5). Без зависимостей от Next.js и БД:
 * один и тот же код работает в браузере и в Node (тесты tests/crypto.mjs).
 *
 * Модель: escrow владельца (НЕ строгое E2E). Содержимое карт шифруется на клиенте.
 * Приватный ключ пользователя шифруется мастер-ключом из пароля и дополнительно
 * оборачивается публичным ключом восстановления владельца (escrow-копия).
 *
 * Алгоритмы (не изобретаем свои схемы):
 *  - XChaCha20-Poly1305 (libsodium) — карты, вложения, ключи карт;
 *  - X25519 + sealed box (libsodium crypto_box_seal) — обёртки ключей и escrow;
 *  - Argon2id (hash-wasm) — мастер-ключ из пароля: память ≥ 64 MiB, ≥ 3 итераций, parallelism 1;
 *  - BIP-39 (@scure/bip39) — секретная фраза из 24 слов = 256 бит = приватный ключ X25519.
 */
import sodium from 'libsodium-wrappers-sumo';
import { argon2id } from 'hash-wasm';
import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';

export const CRYPTO_VERSION = 1 as const;
export const ALG_AEAD = 'XChaCha20-Poly1305' as const;
export const ALG_SEALED_BOX = 'X25519-SealedBox' as const;
export const SEED_WORDS = 24;

/** Минимальные параметры Argon2id. Ниже этого расшифровка и шифрование отказываются работать. */
export const KDF_PARAMS: KdfParams = { alg: 'argon2id', memoryKiB: 65536, iterations: 3, parallelism: 1, hashLength: 32 };

/** Шифртекст всегда имеет вид { v, alg, nonce, ciphertext } (base64). Поле v обязательно. */
export interface Sealed {
  v: 1;
  alg: string;
  nonce: string;
  ciphertext: string;
}

export interface KdfParams {
  alg: 'argon2id';
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  hashLength: number;
}

export interface WrappedPrivateKey {
  encryptedPrivateKey: Sealed;
  salt: string;
  kdfParams: KdfParams;
}

export class CryptoError extends Error {}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function lib() {
  await sodium.ready;
  return sodium;
}

export async function toB64(bytes: Uint8Array): Promise<string> {
  const s = await lib();
  return s.to_base64(bytes, s.base64_variants.ORIGINAL);
}

export async function fromB64(text: string): Promise<Uint8Array> {
  const s = await lib();
  try {
    return s.from_base64(text, s.base64_variants.ORIGINAL);
  } catch {
    throw new CryptoError('Некорректная base64-строка.');
  }
}

export async function randomBytes(length: number): Promise<Uint8Array> {
  const s = await lib();
  return s.randombytes_buf(length);
}

/** Случайный ключ карты/вложения: 256 бит. */
export async function newContentKey(): Promise<Uint8Array> {
  return randomBytes(32);
}

function assertSealed(box: Sealed): void {
  if (!box || box.v !== CRYPTO_VERSION || box.alg !== ALG_AEAD || typeof box.nonce !== 'string' || typeof box.ciphertext !== 'string') {
    throw new CryptoError('Неизвестный формат шифртекста.');
  }
}

/** XChaCha20-Poly1305. aad (associated data) связывает шифртекст с контекстом, например с id карты. */
export async function encryptBytes(key: Uint8Array, plain: Uint8Array, aad = ''): Promise<Sealed> {
  if (key.length !== 32) throw new CryptoError('Ключ должен быть 256 бит.');
  const s = await lib();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ciphertext = s.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, aad ? encoder.encode(aad) : null, null, nonce, key);
  return { v: CRYPTO_VERSION, alg: ALG_AEAD, nonce: await toB64(nonce), ciphertext: await toB64(ciphertext) };
}

export async function decryptBytes(key: Uint8Array, box: Sealed, aad = ''): Promise<Uint8Array> {
  assertSealed(box);
  const s = await lib();
  const nonce = await fromB64(box.nonce);
  const ciphertext = await fromB64(box.ciphertext);
  try {
    return s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ciphertext, aad ? encoder.encode(aad) : null, nonce, key);
  } catch {
    throw new CryptoError('Не удалось расшифровать: неверный ключ или данные повреждены.');
  }
}

export async function encryptJson(key: Uint8Array, value: unknown, aad = ''): Promise<Sealed> {
  return encryptBytes(key, encoder.encode(JSON.stringify(value)), aad);
}

export async function decryptJson<T>(key: Uint8Array, box: Sealed, aad = ''): Promise<T> {
  return JSON.parse(decoder.decode(await decryptBytes(key, box, aad))) as T;
}

/** Текст (название, заметка) шифруется как строка UTF-8. */
export async function encryptText(key: Uint8Array, text: string, aad = ''): Promise<Sealed> {
  return encryptBytes(key, encoder.encode(text), aad);
}

export async function decryptText(key: Uint8Array, box: Sealed, aad = ''): Promise<string> {
  return decoder.decode(await decryptBytes(key, box, aad));
}

/** Пара ключей X25519 пользователя или восстановления владельца. */
export async function generateKeyPair(): Promise<{ publicKey: Uint8Array; privateKey: Uint8Array }> {
  const s = await lib();
  const pair = s.crypto_box_keypair();
  return { publicKey: pair.publicKey, privateKey: pair.privateKey };
}

export async function publicKeyFromPrivate(privateKey: Uint8Array): Promise<Uint8Array> {
  const s = await lib();
  return s.crypto_scalarmult_base(privateKey);
}

/** Sealed box: зашифровать на публичный ключ получателя (отправитель не нужен). */
export async function sealTo(publicKey: Uint8Array, plain: Uint8Array): Promise<string> {
  const s = await lib();
  return toB64(s.crypto_box_seal(plain, publicKey));
}

export async function openSealed(publicKey: Uint8Array, privateKey: Uint8Array, sealedB64: string): Promise<Uint8Array> {
  const s = await lib();
  const cipher = await fromB64(sealedB64);
  try {
    return s.crypto_box_seal_open(cipher, publicKey, privateKey);
  } catch {
    throw new CryptoError('Не удалось открыть sealed box: неверный ключ.');
  }
}

/** Ключ карты оборачивается публичным ключом участника (grant в map_key_grants). */
export async function wrapMapKeyFor(userPublicKey: Uint8Array, mapKey: Uint8Array): Promise<string> {
  return sealTo(userPublicKey, mapKey);
}

export async function unwrapMapKey(userPublicKey: Uint8Array, userPrivateKey: Uint8Array, wrapped: string): Promise<Uint8Array> {
  const key = await openSealed(userPublicKey, userPrivateKey, wrapped);
  if (key.length !== 32) throw new CryptoError('Ключ карты повреждён.');
  return key;
}

/** Мастер-ключ из пароля (Argon2id). Слабые параметры отвергаются. */
export async function deriveMasterKey(password: string, salt: Uint8Array, params: KdfParams = KDF_PARAMS): Promise<Uint8Array> {
  if (params.alg !== 'argon2id' || params.memoryKiB < 65536 || params.iterations < 3 || params.parallelism < 1 || params.hashLength !== 32) {
    throw new CryptoError('Параметры Argon2id ниже минимума (память ≥ 64 MiB, итераций ≥ 3).');
  }
  if (salt.length < 16) throw new CryptoError('Соль слишком короткая.');
  return argon2id({
    password,
    salt,
    memorySize: params.memoryKiB,
    iterations: params.iterations,
    parallelism: params.parallelism,
    hashLength: params.hashLength,
    outputType: 'binary',
  });
}

const PRIVATE_KEY_AAD = 'tentacles:user-private-key:v1';

/** Приватный ключ пользователя, зашифрованный мастер-ключом из пароля. */
export async function wrapPrivateKey(password: string, privateKey: Uint8Array, salt?: Uint8Array, params: KdfParams = KDF_PARAMS): Promise<WrappedPrivateKey> {
  const useSalt = salt ?? (await randomBytes(16));
  const master = await deriveMasterKey(password, useSalt, params);
  return {
    encryptedPrivateKey: await encryptBytes(master, privateKey, PRIVATE_KEY_AAD),
    salt: await toB64(useSalt),
    kdfParams: params,
  };
}

export async function unwrapPrivateKey(password: string, wrapped: WrappedPrivateKey): Promise<Uint8Array> {
  const master = await deriveMasterKey(password, await fromB64(wrapped.salt), wrapped.kdfParams);
  return decryptBytes(master, wrapped.encryptedPrivateKey, PRIVATE_KEY_AAD);
}

/** Смена пароля: приватный ключ перешифровывается новым мастер-ключом. Ключи карт не меняются. */
export async function rewrapPrivateKey(oldPassword: string, newPassword: string, wrapped: WrappedPrivateKey): Promise<WrappedPrivateKey> {
  const privateKey = await unwrapPrivateKey(oldPassword, wrapped);
  return wrapPrivateKey(newPassword, privateKey);
}

/** Escrow-копия: тот же приватный ключ, обёрнутый публичным ключом восстановления владельца. */
export async function escrowPrivateKey(recoveryPublicKey: Uint8Array, privateKey: Uint8Array): Promise<string> {
  return sealTo(recoveryPublicKey, privateKey);
}

export async function openEscrow(recoveryPublicKey: Uint8Array, recoveryPrivateKey: Uint8Array, escrowB64: string): Promise<Uint8Array> {
  return openSealed(recoveryPublicKey, recoveryPrivateKey, escrowB64);
}

/** Ключ восстановления владельца: 256 бит, показывается один раз (фраза из 24 слов), на сервере не хранится. */
export async function generateRecoveryKey(): Promise<{ publicKey: string; privateKey: Uint8Array; phrase: string }> {
  const pair = await generateKeyPair();
  return {
    publicKey: await toB64(pair.publicKey),
    privateKey: pair.privateKey,
    phrase: phraseFromPrivateKey(pair.privateKey),
  };
}

/** Секретная фраза (24 слова) — то же 256-битное значение, что и приватный ключ. */
export function phraseFromPrivateKey(privateKey: Uint8Array): string {
  return entropyToMnemonic(privateKey, wordlist);
}

export function privateKeyFromPhrase(phrase: string): Uint8Array {
  const normalized = phrase.trim().toLowerCase().split(/\s+/).join(' ');
  if (!validateMnemonic(normalized, wordlist)) {
    throw new CryptoError('Секретная фраза неверна: проверьте слова и их порядок.');
  }
  return mnemonicToEntropy(normalized, wordlist);
}

/**
 * Восстановление по секретной фразе без участия владельца:
 * фраза → приватный ключ → проверка, что он соответствует сохранённому публичному ключу.
 */
export async function recoverPrivateKeyFromPhrase(phrase: string, expectedPublicKey: string): Promise<Uint8Array> {
  const privateKey = privateKeyFromPhrase(phrase);
  const derived = await toB64(await publicKeyFromPrivate(privateKey));
  if (derived !== expectedPublicKey) throw new CryptoError('Фраза не подходит к этому аккаунту.');
  return privateKey;
}

/** Случайные номера слов для подтверждения фразы (например, 3 из 24). */
export function pickCheckIndexes(total = SEED_WORDS, count = 3): number[] {
  const chosen = new Set<number>();
  const buffer = new Uint32Array(1);
  while (chosen.size < count) {
    globalThis.crypto.getRandomValues(buffer);
    chosen.add(buffer[0] % total);
  }
  return [...chosen].sort((a, b) => a - b);
}

export function checkSeedWords(phrase: string, indexes: number[], answers: string[]): boolean {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  return indexes.every((index, i) => (words[index] ?? '') === (answers[i] ?? '').trim().toLowerCase());
}
