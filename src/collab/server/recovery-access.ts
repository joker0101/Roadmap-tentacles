import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/db';
import { profiles, recoveryLog, recoveryTickets, userKeys } from '@/db/schema';
import { applyConsent, buildLogEntry, canOwnerRestore, canRequestRecovery, CONSENT_TEXT_VERSION, createTicket, describeLogEntry, markResolved, PASSWORD_LINK_TTL_MS, RecoveryError, refreshExpiry, type RecoveryTicket } from '../crypto/recovery';
import { sealTo, toB64, fromB64, randomBytes } from '../crypto/core';
import { decryptEmail, normalizeLogin, resetPassword } from './accounts';
import { ApiError, hash, sameSecret, token } from './http';
import type { Wrap } from './keys';
import { enqueueMail, smtpConfigured } from './mail-queue';
import { renderMail } from './mail-templates';
import { clearFailures, lockedError, lockSecondsLeft, logSecurity, registerFailure, requestMeta } from './security';
import { publicUrl } from './system';

type Row = typeof recoveryTickets.$inferSelect;
const ms = (d: Date | null) => d?.getTime() ?? null;
const toTicket = (r: Row): RecoveryTicket => ({
  id: r.id, userId: r.userId, status: r.status as RecoveryTicket['status'], createdAt: r.createdAt.getTime(), expiresAt: r.expiresAt.getTime(),
  consentLinkExpiresAt: r.consentLinkExpiresAt.getTime(), consentAt: ms(r.consentAt), consentTextVersion: r.consentTextVersion,
});
const guard = <T>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof RecoveryError) throw new ApiError(409, e.message); throw e; } };
const text = (body: string) => `<p style="margin:0 0 10px;">${body}</p>`;
async function requireAdmin(id: string) {
  const [me] = await db.select({ isAdmin: profiles.isAdmin, name: profiles.name }).from(profiles).where(eq(profiles.id, id));
  if (!me?.isAdmin) throw new ApiError(403, 'Доступно только владельцу сервера.');
  return me;
}

/* ---------- самостоятельно, по фразе из 24 слов ---------- */

const challenges = new Map<string, { profileId: string; answer: string; expires: number }>();
export async function phraseChallenge(loginValue: string) {
  for (const [id, c] of challenges) if (c.expires < Date.now()) challenges.delete(id);
  if (challenges.size > 500) throw new ApiError(429, 'Слишком много запросов. Подождите минуту.');
  const login = normalizeLogin(loginValue);
  const [row] = await db.select({ id: profiles.id, publicKey: userKeys.publicKey }).from(profiles).innerJoin(userKeys, eq(userKeys.userId, profiles.id)).where(eq(profiles.login, login));
  if (!row) throw new ApiError(404, 'Для этого логина нет ключей шифрования. Используйте секретное слово или почту.');
  const secret = await randomBytes(32), id = randomUUID();
  challenges.set(id, { profileId: row.id, answer: await toB64(secret), expires: Date.now() + 5 * 60_000 });
  return { id, publicKey: row.publicKey, challenge: await sealTo(await fromB64(row.publicKey), secret) };
}
export async function phraseFinish(req: Request, body: { id: string; answer: string; newPassword: string; wrap: Wrap; deviceName?: string }) {
  const entry = challenges.get(body.id);
  challenges.delete(body.id);
  if (!entry || entry.expires < Date.now()) throw new ApiError(400, 'Проверка истекла. Повторите ввод фразы.');
  const lock = [`phrase:${entry.profileId}`];
  const left = lockSecondsLeft(lock);
  if (left) { const e = lockedError(left); throw new ApiError(e.status, e.message); }
  if (!sameSecret(entry.answer, body.answer)) {
    registerFailure(lock);
    await logSecurity({ type: 'recover_fail', profileId: entry.profileId, ...requestMeta(req), detail: 'неверная секретная фраза' });
    throw new ApiError(401, 'Фраза не подходит к этому аккаунту.');
  }
  clearFailures(lock);
  return resetPassword(req, entry.profileId, body.newPassword, body.deviceName, body.wrap);
}

/* ---------- через поддержку, только с согласия пользователя ---------- */

export async function requestRecovery(email: string, description: string, req: Request) {
  if (!smtpConfigured()) throw new ApiError(400, 'Почта на сервере не настроена, поэтому письмо согласия отправить нельзя. Обратитесь к владельцу сервера.');
  const address = email.trim().toLowerCase();
  // Ответ одинаков для любых адресов: по нему нельзя узнать, кто зарегистрирован.
  const answer = { ok: true, message: 'Если этот адрес привязан к аккаунту, на него отправлено письмо со ссылкой согласия (24 часа).' };
  const candidates = await db.select({ id: profiles.id, name: profiles.name, emailEnc: profiles.emailEnc }).from(profiles).where(and(isNotNull(profiles.emailEnc), eq(profiles.emailVerified, true)));
  const user = candidates.find((p) => decryptEmail(p.emailEnc)?.toLowerCase() === address);
  if (!user) return answer;
  const [last] = await db.select({ at: recoveryTickets.createdAt }).from(recoveryTickets).where(eq(recoveryTickets.userId, user.id)).orderBy(desc(recoveryTickets.createdAt)).limit(1);
  if (!canRequestRecovery(ms(last?.at ?? null), Date.now()).ok) return answer;
  const ticket = createTicket(randomUUID(), user.id, Date.now()), secret = token();
  await db.insert(recoveryTickets).values({
    id: ticket.id, userId: user.id, email: `${address.slice(0, 1)}***@${address.split('@')[1]}`, description, consentTokenHash: hash(secret),
    consentLinkExpiresAt: new Date(ticket.consentLinkExpiresAt), expiresAt: new Date(ticket.expiresAt), createdAt: new Date(ticket.createdAt),
  });
  await logSecurity({ type: 'recovery_request', profileId: user.id, ...requestMeta(req), detail: 'запрошено восстановление через поддержку' });
  const mail = await renderMail({
    subject: 'ТЕНТАКЛИ: подтвердите восстановление доступа', heading: 'Нужно ваше согласие',
    body: text('Поступил запрос на восстановление доступа к вашему аккаунту. Без вашего согласия владелец сервера ничего сделать не сможет.') + text('Откройте ссылку, прочитайте условия и примите решение.'),
    ctaLabel: 'Прочитать и решить', ctaUrl: `${(await publicUrl()) ?? new URL(req.url).origin}/#consent=${secret}`, note: 'Ссылка действует 24 часа. Если вы не отправляли запрос — нажмите «Отказаться» или просто не открывайте ссылку.',
  });
  await enqueueMail('recovery', address, mail.subject, mail.html, mail.text, { profileId: user.id });
  return answer;
}

async function byConsent(secret: string) {
  const [row] = await db.select().from(recoveryTickets).where(eq(recoveryTickets.consentTokenHash, hash(secret)));
  if (!row) throw new ApiError(404, 'Ссылка согласия недействительна.');
  return row;
}
export async function viewConsent(secret: string) {
  const row = await byConsent(secret);
  const ticket = refreshExpiry(toTicket(row), Date.now());
  return { status: ticket.status, createdAt: row.createdAt.toISOString(), description: row.description, textVersion: CONSENT_TEXT_VERSION };
}
export async function decideConsent(secret: string, req: Request, decision: { accept: boolean; checkbox: boolean; textVersion: number }) {
  const row = await byConsent(secret);
  if (decision.textVersion !== CONSENT_TEXT_VERSION) throw new ApiError(409, 'Текст согласия обновился. Перечитайте страницу.');
  const next = guard(() => applyConsent(toTicket(row), Date.now(), decision));
  const meta = requestMeta(req);
  const saved = await db.update(recoveryTickets).set({
    status: next.status, consentAt: next.consentAt ? new Date(next.consentAt) : null, consentTextVersion: next.consentTextVersion,
    consentIp: String(meta.ip ?? '').slice(0, 64), consentUserAgent: (req.headers.get('user-agent') ?? '').slice(0, 400),
  }).where(and(eq(recoveryTickets.id, row.id), eq(recoveryTickets.status, 'awaiting_consent'))).returning({ id: recoveryTickets.id });
  if (!saved.length) throw new ApiError(409, 'По этому запросу решение уже принято.');
  await logSecurity({ type: decision.accept ? 'recovery_consent' : 'recovery_declined', profileId: row.userId, ...meta, detail: decision.accept ? 'пользователь дал согласие на восстановление' : 'пользователь отказался от восстановления' });
  return { status: next.status };
}

export async function ownerTickets(actorId: string) {
  await requireAdmin(actorId);
  const rows = await db.select({ t: recoveryTickets, name: profiles.name, login: profiles.login, hasEscrow: sql<boolean>`coalesce(${userKeys.escrowedPrivateKey}, '') <> ''` })
    .from(recoveryTickets).innerJoin(profiles, eq(profiles.id, recoveryTickets.userId)).leftJoin(userKeys, eq(userKeys.userId, recoveryTickets.userId))
    .orderBy(desc(recoveryTickets.createdAt)).limit(100);
  const now = Date.now();
  return { tickets: rows.map(({ t, name, login, hasEscrow }) => {
    const live = refreshExpiry(toTicket(t), now), check = canOwnerRestore(live, now);
    return { id: t.id, userName: name, login, email: t.email, description: t.description, status: live.status, createdAt: t.createdAt.toISOString(), consentAt: t.consentAt?.toISOString() ?? null, canRestore: check.ok && hasEscrow, reason: check.ok ? (hasEscrow ? '' : 'У пользователя нет escrow-копии ключа.') : check.reason };
  }) };
}
/** Escrow-копия выдаётся владельцу только по тикету с согласием. */
export async function ticketEscrow(actorId: string, ticketId: string) {
  await requireAdmin(actorId);
  const [row] = await db.select().from(recoveryTickets).where(eq(recoveryTickets.id, ticketId));
  if (!row) throw new ApiError(404, 'Тикет не найден.');
  const check = canOwnerRestore(toTicket(row), Date.now());
  if (!check.ok) throw new ApiError(403, check.reason);
  const [keys] = await db.select().from(userKeys).where(eq(userKeys.userId, row.userId));
  if (!keys?.escrowedPrivateKey) throw new ApiError(404, 'У пользователя нет escrow-копии ключа.');
  await logSecurity({ type: 'recovery_escrow_read', profileId: row.userId, detail: `владелец открыл escrow-копию по тикету ${ticketId}` });
  return { escrow: keys.escrowedPrivateKey, escrowVersion: keys.escrowVersion, publicKey: keys.publicKey };
}
/** Владелец прислал приватный ключ, обёрнутый одноразовым кодом. Пользователю уходит ссылка; код владелец сообщает лично. */
export async function completeRecovery(actorId: string, ticketId: string, wrap: Wrap, reason: string, req: Request) {
  const admin = await requireAdmin(actorId), secret = token();
  const { row, entry } = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(recoveryTickets).where(eq(recoveryTickets.id, ticketId)).for('update');
    if (!row) throw new ApiError(404, 'Тикет не найден.');
    const now = Date.now();
    const done = guard(() => markResolved(toTicket(row), now));
    const entry = buildLogEntry(done, admin.name, now, reason);
    await tx.update(recoveryTickets).set({ status: 'resolved', resolvedAt: new Date(now), resetTokenHash: hash(secret), resetExpiresAt: new Date(now + PASSWORD_LINK_TTL_MS), resetWrapped: wrap }).where(eq(recoveryTickets.id, ticketId));
    await tx.insert(recoveryLog).values({ userId: entry.userId, ticketId, performedBy: entry.performedBy, performedAt: new Date(now), consentAt: new Date(entry.consentAt), reason });
    return { row, entry };
  });
  await logSecurity({ type: 'recovery_done', profileId: row.userId, detail: describeLogEntry(entry) });
  const url = `${(await publicUrl()) ?? new URL(req.url).origin}/#recover=${secret}`;
  const [user] = await db.select({ emailEnc: profiles.emailEnc }).from(profiles).where(eq(profiles.id, row.userId));
  const address = decryptEmail(user?.emailEnc);
  if (address) {
    const mail = await renderMail({
      subject: 'ТЕНТАКЛИ: доступ восстановлен, задайте новый пароль', heading: 'Задайте новый пароль',
      body: text(`${describeLogEntry(entry)}.`) + text('Откройте ссылку и введите одноразовый код. Код владелец сервера сообщит вам лично: по почте он не отправляется.'),
      ctaLabel: 'Установить новый пароль', ctaUrl: url, note: 'Ссылка действует 1 час и срабатывает один раз. Запись о восстановлении останется в вашем кабинете.',
    });
    await enqueueMail('recovery', address, mail.subject, mail.html, mail.text, { profileId: row.userId });
  }
  return { url, emailed: Boolean(address) };
}
async function byReset(secret: string) {
  const [row] = await db.select().from(recoveryTickets).where(eq(recoveryTickets.resetTokenHash, hash(secret)));
  if (!row || !row.resetWrapped || !row.resetExpiresAt || row.resetExpiresAt.getTime() < Date.now()) throw new ApiError(404, 'Ссылка уже использована или истекла.');
  return row;
}
export async function resetView(secret: string) {
  const row = await byReset(secret);
  const [keys] = await db.select({ publicKey: userKeys.publicKey }).from(userKeys).where(eq(userKeys.userId, row.userId));
  return { wrap: row.resetWrapped, publicKey: keys?.publicKey ?? '' };
}
export async function resetFinish(req: Request, body: { token: string; newPassword: string; wrap: Wrap; deviceName?: string }) {
  const row = await byReset(body.token);
  const used = await db.update(recoveryTickets).set({ resetTokenHash: null, resetWrapped: null, resetExpiresAt: null })
    .where(and(eq(recoveryTickets.id, row.id), eq(recoveryTickets.resetTokenHash, hash(body.token)))).returning({ id: recoveryTickets.id });
  if (!used.length) throw new ApiError(409, 'Ссылка уже использована.');
  return resetPassword(req, row.userId, body.newPassword, body.deviceName, body.wrap);
}
export async function myRecoveryLog(actorId: string) {
  const rows = await db.select().from(recoveryLog).where(eq(recoveryLog.userId, actorId)).orderBy(desc(recoveryLog.performedAt));
  const open = await db.select({ id: recoveryTickets.id, status: recoveryTickets.status, createdAt: recoveryTickets.createdAt }).from(recoveryTickets)
    .where(and(eq(recoveryTickets.userId, actorId), inArray(recoveryTickets.status, ['awaiting_consent', 'consented'])));
  return { log: rows.map((r) => ({ id: r.id, text: describeLogEntry({ performedAt: r.performedAt.getTime(), consentAt: r.consentAt?.getTime() ?? 0 }), reason: r.reason })), open };
}
