import { fromB64, newContentKey, openSealed, sealTo, toB64 } from './core';
import { openString, sealString } from './envelope';

/**
 * Обращение в поддержку: текст закрыт случайным ключом, ключ обёрнут автору и владельцу сервера.
 * Если у получателя ещё нет ключей, обёртку держит сервер («srv:…») до его первого входа.
 */
const PREFIX = 'sup1:';
const CONTEXT = 'tentacles:support:v1';
interface Box { a: string; o: string; c: string }
export const isSupportSealed = (text: string | null | undefined) => Boolean(text?.startsWith(PREFIX));
export const readBox = (text: string) => JSON.parse(text.slice(PREFIX.length)) as Box;
export const writeBox = (box: Box) => PREFIX + JSON.stringify(box);

type Wrap = (key: Uint8Array) => Promise<string>;
export const wrapWith = (publicKey: string): Wrap => async (key) => sealTo(await fromB64(publicKey), key);
export async function sealSupport(text: string, author: Wrap, owner: Wrap) {
  const key = await newContentKey();
  return writeBox({ a: await author(key), o: await owner(key), c: sealString(key, text, CONTEXT) });
}
export async function openSupport(text: string, side: 'a' | 'o', publicKey: Uint8Array, privateKey: Uint8Array) {
  if (!isSupportSealed(text)) return text;
  const box = readBox(text), wrapped = box[side];
  const key = wrapped.startsWith('raw:') ? await fromB64(wrapped.slice(4)) : await openSealed(publicKey, privateKey, wrapped);
  return openString([key], box.c, CONTEXT);
}
export const rawWrap = async (key: Uint8Array) => `raw:${await toB64(key)}`;
