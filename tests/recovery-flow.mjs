// Тесты процесса восстановления через поддержку (этап 5.6): согласие, блокировка, журнал.
// Запуск: node tests/recovery-flow.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as r from '../src/collab/crypto/recovery.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 23, 12, 0, 0);

test('тикет без согласия блокирует восстановление владельца', () => {
  const ticket = r.createTicket('t1', 'u1', T0);
  assert.equal(ticket.status, 'awaiting_consent');
  const check = r.canOwnerRestore(ticket, T0 + HOUR);
  assert.equal(check.ok, false);
  assert.match(check.reason, /не дал согласие/);
  assert.throws(() => r.markResolved(ticket, T0 + HOUR), r.RecoveryError);
  // Журнал без согласия не пишется.
  assert.throws(() => r.buildLogEntry(ticket, 'owner', T0 + HOUR, 'поддержка'), r.RecoveryError);
});

test('согласие без галочки «Я понимаю и согласен» не засчитывается', () => {
  const ticket = r.createTicket('t1', 'u1', T0);
  assert.throws(() => r.applyConsent(ticket, T0 + HOUR, { accept: true, checkbox: false, textVersion: 1 }), r.RecoveryError);
  assert.equal(r.canOwnerRestore(ticket, T0 + HOUR).ok, false);
});

test('с согласием восстановление проходит, журнал пишет запись, видимую пользователю', () => {
  const ticket = r.createTicket('t1', 'u1', T0);
  const consented = r.applyConsent(ticket, T0 + HOUR, { accept: true, checkbox: true, textVersion: r.CONSENT_TEXT_VERSION });
  assert.equal(consented.status, 'consented');
  assert.equal(consented.consentTextVersion, 1);
  assert.equal(r.canOwnerRestore(consented, T0 + 2 * HOUR).ok, true);

  const resolved = r.markResolved(consented, T0 + 2 * HOUR);
  assert.equal(resolved.status, 'resolved');
  const entry = r.buildLogEntry(resolved, 'owner', T0 + 2 * HOUR, 'пользователь потерял пароль и фразу');
  assert.equal(entry.visibleToUser, true);
  assert.equal(entry.consentAt, T0 + HOUR);
  assert.equal(entry.userId, 'u1');
  assert.match(r.describeLogEntry(entry), /Владелец восстановил доступ .* по вашему согласию от/);
  // Повторное восстановление по тому же тикету запрещено.
  assert.equal(r.canOwnerRestore(resolved, T0 + 3 * HOUR).ok, false);
});

test('отказ: тикет закрыт, восстановление невозможно', () => {
  const ticket = r.createTicket('t1', 'u1', T0);
  const declined = r.applyConsent(ticket, T0 + HOUR, { accept: false, checkbox: false, textVersion: 1 });
  assert.equal(declined.status, 'declined');
  assert.equal(r.canOwnerRestore(declined, T0 + 2 * HOUR).ok, false);
  assert.throws(() => r.applyConsent(declined, T0 + 2 * HOUR, { accept: true, checkbox: true, textVersion: 1 }), r.RecoveryError);
});

test('ссылка согласия истекает через 24 часа; тикет — через 7 дней', () => {
  const ticket = r.createTicket('t1', 'u1', T0);
  assert.throws(() => r.applyConsent(ticket, T0 + 25 * HOUR, { accept: true, checkbox: true, textVersion: 1 }), r.RecoveryError);
  assert.equal(r.refreshExpiry(ticket, T0 + 25 * HOUR).status, 'expired');
  const consented = r.applyConsent(ticket, T0 + HOUR, { accept: true, checkbox: true, textVersion: 1 });
  assert.equal(r.refreshExpiry(consented, T0 + 8 * DAY).status, 'expired');
  assert.equal(r.canOwnerRestore(consented, T0 + 8 * DAY).ok, false);
});

test('rate limit: не чаще одного запроса в час на email', () => {
  assert.deepEqual(r.canRequestRecovery(null, T0), { ok: true });
  const blocked = r.canRequestRecovery(T0, T0 + 30 * 60_000);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.retryAt, T0 + HOUR);
  assert.deepEqual(r.canRequestRecovery(T0, T0 + HOUR), { ok: true });
});
