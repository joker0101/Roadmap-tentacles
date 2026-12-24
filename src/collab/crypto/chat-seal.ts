import type { NodeAttachment } from '@/legacy/types/mindmap';
import type { ChatMessage } from '../protocol';
import { isSealed, openString } from './envelope';

/** Контексты шифрования диалога. Номер версии ключа в них не входит: старые сообщения открываются старым ключом. */
export const groupContext = (groupId: string) => `tentacles:chat:${groupId}:title`;
export const messageContext = (groupId: string) => `tentacles:chat:${groupId}:message`;
export const LOCKED_CHAT = '🔒 Зашифрованный чат';
export const LOCKED_MESSAGE = '🔒 Нет ключа для этого сообщения';

export function openMessage(m: ChatMessage, keys: Uint8Array[]): ChatMessage {
  const ctx = messageContext(m.groupId);
  const open = (text: string) => openString(keys, text, ctx);
  try {
    return {
      ...m, text: m.text ? open(m.text) : '',
      attachments: m.attachments.map((a): NodeAttachment => {
        if (!isSealed(a.name)) return a;
        const s = JSON.parse(open(a.name)) as { n: string; m: string; d: 'image' | 'file'; k: string };
        return { ...a, name: s.n, mime: s.m, kind: s.d, fk: s.k };
      }),
    };
  } catch { return { ...m, text: LOCKED_MESSAGE, attachments: [] }; }
}
