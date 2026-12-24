/**
 * Конечный автомат восстановления доступа через поддержку (этап 5.6).
 * Чистые функции без БД и без времени вне аргументов: их легко проверять тестами.
 *
 * Жизненный цикл тикета:
 *   awaiting_consent --(согласие по ссылке)--> consented --(восстановление владельцем)--> resolved
 *   awaiting_consent --(отказ)--> declined          (данные остаются недоступными)
 *   любой незавершённый --(истёк срок)--> expired
 *
 * Владелец не может инициировать восстановление: canOwnerRestore требует статус consented.
 */

export const TICKET_TTL_MS = 7 * 24 * 3600_000;
export const CONSENT_LINK_TTL_MS = 24 * 3600_000;
export const PASSWORD_LINK_TTL_MS = 3600_000;
export const REQUEST_COOLDOWN_MS = 3600_000;
export const CONSENT_TEXT_VERSION = 1;

export type TicketStatus = 'awaiting_consent' | 'consented' | 'resolved' | 'declined' | 'expired';

export interface RecoveryTicket {
  id: string;
  userId: string;
  status: TicketStatus;
  createdAt: number;
  expiresAt: number;
  consentLinkExpiresAt: number;
  consentAt: number | null;
  consentTextVersion: number | null;
}

export class RecoveryError extends Error {}

/** Не чаще одного запроса на один email в час. */
export function canRequestRecovery(lastRequestAt: number | null, now: number): { ok: true } | { ok: false; retryAt: number } {
  if (lastRequestAt === null) return { ok: true };
  const retryAt = lastRequestAt + REQUEST_COOLDOWN_MS;
  return now >= retryAt ? { ok: true } : { ok: false, retryAt };
}

export function createTicket(id: string, userId: string, now: number): RecoveryTicket {
  return {
    id,
    userId,
    status: 'awaiting_consent',
    createdAt: now,
    expiresAt: now + TICKET_TTL_MS,
    consentLinkExpiresAt: now + CONSENT_LINK_TTL_MS,
    consentAt: null,
    consentTextVersion: null,
  };
}

/** Срок жизни тикета и ссылки согласия: если истёк — тикет закрывается. */
export function refreshExpiry(ticket: RecoveryTicket, now: number): RecoveryTicket {
  if (ticket.status === 'awaiting_consent' && now >= ticket.consentLinkExpiresAt) return { ...ticket, status: 'expired' };
  if ((ticket.status === 'awaiting_consent' || ticket.status === 'consented') && now >= ticket.expiresAt) return { ...ticket, status: 'expired' };
  return ticket;
}

/**
 * Ответ пользователя на экран согласия.
 * Без галочки «Я понимаю и согласен» согласие не засчитывается.
 */
export function applyConsent(ticket: RecoveryTicket, now: number, decision: { accept: boolean; checkbox: boolean; textVersion: number }): RecoveryTicket {
  const current = refreshExpiry(ticket, now);
  if (current.status === 'expired') throw new RecoveryError('Ссылка истекла. Запросите восстановление заново.');
  if (current.status !== 'awaiting_consent') throw new RecoveryError('По этому запросу решение уже принято.');
  if (!decision.accept) return { ...current, status: 'declined' };
  if (!decision.checkbox) throw new RecoveryError('Чтобы подтвердить согласие, отметьте «Я понимаю и согласен».');
  return { ...current, status: 'consented', consentAt: now, consentTextVersion: decision.textVersion };
}

/** Можно ли владельцу сейчас запустить восстановление. Причина возвращается для интерфейса. */
export function canOwnerRestore(ticket: RecoveryTicket, now: number): { ok: true } | { ok: false; reason: string } {
  const current = refreshExpiry(ticket, now);
  if (current.status === 'consented') return { ok: true };
  if (current.status === 'awaiting_consent') return { ok: false, reason: 'Пользователь ещё не дал согласие. Восстановление заблокировано.' };
  if (current.status === 'declined') return { ok: false, reason: 'Пользователь отказался. Без согласия восстановление невозможно.' };
  if (current.status === 'resolved') return { ok: false, reason: 'Доступ уже восстановлен по этому тикету.' };
  return { ok: false, reason: 'Срок тикета истёк.' };
}

/** Закрыть тикет после успешного восстановления. Без согласия — исключение. */
export function markResolved(ticket: RecoveryTicket, now: number): RecoveryTicket {
  const check = canOwnerRestore(ticket, now);
  if (!check.ok) throw new RecoveryError(check.reason);
  return { ...ticket, status: 'resolved' };
}

export interface RecoveryLogEntry {
  userId: string;
  ticketId: string;
  performedBy: string;
  performedAt: number;
  consentAt: number;
  reason: string;
  visibleToUser: true;
}

/** Запись журнала: неудаляемая, всегда видимая пользователю. */
export function buildLogEntry(ticket: RecoveryTicket, performedBy: string, now: number, reason: string): RecoveryLogEntry {
  if (ticket.status !== 'resolved' || ticket.consentAt === null) {
    throw new RecoveryError('В журнал пишется только завершённое восстановление с согласием.');
  }
  return { userId: ticket.userId, ticketId: ticket.id, performedBy, performedAt: now, consentAt: ticket.consentAt, reason, visibleToUser: true };
}

/** Текст строки журнала для кабинета пользователя. */
export function describeLogEntry(entry: { performedAt: number; consentAt: number }): string {
  const fmt = (ms: number) => new Date(ms).toLocaleDateString('ru-RU');
  return `Владелец восстановил доступ ${fmt(entry.performedAt)} по вашему согласию от ${fmt(entry.consentAt)}`;
}
