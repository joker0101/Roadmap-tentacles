import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { chatGroups, chatMessages, dialogKeys, mapKeys, members, profiles, projects, recoveryLog, recoveryTickets, resetCodes, userKeys } from '@/db/schema';
import { describeLogEntry } from '../crypto/recovery';
import { canRestore, canView, CHECK_ITEMS, CODE_TTL_MS, DESK_CONSENT_VERSION, DESK_TTL_MS, isOpen, liveStatus, normalizeWord, threshold, VIEW_TTL_MS, type CheckItem, type DeskTicket } from '../crypto/recovery-desk';
import { decryptEmail, encryptEmail, maskEmail, normalizeLogin, resetPassword, verifySecret } from './accounts';
import { ApiError, hash, sameSecret } from './http';
import type { Wrap } from './keys';
import { enqueueMail, smtpConfigured } from './mail-queue';
import { esc, renderMail } from './mail-templates';
import { addNotice, issueAction, origin, takeAction } from './notices';
import { serverOpen, isServerSealed } from './secrets';
import { clearFailures, lockedError, lockSecondsLeft, logSecurity, registerFailure, requestMeta } from './security';
import { publishUsers } from './realtime';
import { deskPolicy, mailRecoveryOn, recoveryKey, requireAdmin, setSetting } from './settings';
import { publicUrl } from './system';

type Row = typeof recoveryTickets.$inferSelect;
const ms = (d: Date | null) => d?.getTime() ?? null;
const toDesk = (r: Row): DeskTicket => ({ status: r.status, expiresAt: r.expiresAt.getTime(), consentAt: ms(r.consentAt), waitUntil: ms(r.waitUntil), waitSkippedAt: ms(r.waitSkippedAt), wordOk: r.wordOk, checks: r.checks as DeskTicket['checks'] });
const p = (body: string) => `<p style="margin:0 0 10px;">${body}</p>`;
const site = async (req: Request) => (await publicUrl()) ?? new URL(req.url).origin;
const stamp = (d: Date) => `${d.toLocaleString('ru-RU', { timeZone: 'Asia/Krasnoyarsk', dateStyle: 'short', timeStyle: 'short' })} (Красноярск)`;

/* ---------- настройки владельца ---------- */

export async function deskSettings(actorId: string) {
  await requireAdmin(actorId);
  return { ...await deskPolicy(), mailRecovery: await mailRecoveryOn() };
}
export async function saveDeskSettings(actorId: string, body: { minItems?: number; waitHours?: number; mailRecovery?: boolean }) {
  await requireAdmin(actorId);
  const { mailRecovery, ...policy } = body;
  if (Object.keys(policy).length) await setSetting('desk_policy', JSON.stringify({ ...await deskPolicy(), ...policy }));
  if (mailRecovery !== undefined) {
    await setSetting('mail_recovery', mailRecovery ? '1' : null);
    // Выключили — копии под секретом сервера сразу удаляются.
    if (!mailRecovery) await db.update(userKeys).set({ mailCopy: null });
  }
  await logSecurity({ type: 'settings_changed', profileId: actorId, actor: 'owner', detail: `восстановление: порог ${policy.minItems ?? '—'}, ожидание ${policy.waitHours ?? '—'} ч, одним письмом ${mailRecovery === undefined ? '—' : mailRecovery ? 'включено' : 'выключено'}` });
  return deskSettings(actorId);
}

/* ---------- пользователь: опросник ---------- */

const lastAsk = new Map<string, number>();
export interface DeskRequest { login: string; lostEmail: string; contactEmail: string; word?: string; answers?: string; consent: boolean; textVersion: number }

export async function requestDesk(req: Request, body: DeskRequest) {
  if (!body.consent || body.textVersion !== DESK_CONSENT_VERSION) throw new ApiError(400, 'Без согласия на просмотр данных запрос не отправляется.');
  if (!smtpConfigured()) throw new ApiError(400, 'Почта на сервере не настроена: код восстановления отправить нельзя. Обратитесь к владельцу сервера лично.');
  if (!(await recoveryKey())) throw new ApiError(409, 'Владелец ещё не создал ключ сервера. Восстановить данные через поддержку пока нельзя.');
  const login = normalizeLogin(body.login), now = Date.now();
  // Лимит и ответ одинаковы для любых логинов: по ним нельзя узнать, есть ли такой аккаунт.
  if (now - (lastAsk.get(login) ?? 0) < 3600_000) throw new ApiError(429, 'Запрос по этому логину уже отправлен. Повторить можно через час.');
  lastAsk.set(login, now);
  if (lastAsk.size > 5000) for (const [k, t] of lastAsk) if (now - t > 3600_000) lastAsk.delete(k);
  const answer = { ok: true, message: 'Запрос принят. Если такой логин существует, владелец сервера сверит ответы. Код придёт на указанную вами доступную почту. Срок запроса — 7 дней.' };

  const [user] = await db.select().from(profiles).where(eq(profiles.login, login));
  // Хэш считаем всегда: время ответа не выдаёт, существует ли логин.
  const wordOk = body.word ? await verifySecret(normalizeWord(body.word), user?.secretHash ?? `s1$${'A'.repeat(22)}==$${'A'.repeat(86)}==`) : false;
  if (!user) return answer;
  const [last] = await db.select({ at: recoveryTickets.createdAt }).from(recoveryTickets).where(eq(recoveryTickets.userId, user.id)).orderBy(desc(recoveryTickets.createdAt)).limit(1);
  if (last && now - last.at.getTime() < 3600_000) return answer;

  const policy = await deskPolicy(), from = origin(req), id = randomUUID(), oldEmail = decryptEmail(user.emailEnc);
  const waitUntil = new Date(now + policy.waitHours * 3600_000);
  const lost = body.lostEmail.trim().toLowerCase(), contact = body.contactEmail.trim().toLowerCase();
  await db.insert(recoveryTickets).values({
    id, userId: user.id, email: (maskEmail(lost) ?? '***').slice(0, 254), status: 'review', consentTokenHash: hash(id), consentLinkExpiresAt: new Date(now), expiresAt: new Date(now + DESK_TTL_MS), createdAt: new Date(now),
    consentAt: new Date(now), consentIp: from.ip.slice(0, 64), consentUserAgent: (req.headers.get('user-agent') ?? '').slice(0, 400), consentTextVersion: body.textVersion,
    lostEmailEnc: encryptEmail(lost), contactEmailEnc: encryptEmail(contact), answers: body.answers ?? null, wordOk, emailOk: Boolean(oldEmail && oldEmail.toLowerCase() === lost), waitUntil,
  });
  const base = { profileId: user.id, login, ticketId: id, ...requestMeta(req) };
  await logSecurity({ ...base, type: 'recovery_request', detail: `запрос через поддержку: ${from.device}, регион: ${from.region}` });
  await logSecurity({ ...base, type: 'recovery_consent', detail: `согласие на просмотр данных, версия текста ${body.textVersion}` });
  await addNotice(user.id, 'desk', 'Запрошено восстановление вашего аккаунта', `${stamp(new Date(now))}. Устройство: ${from.device}, регион: ${from.region}. Если это не вы — отмените запрос. Без отмены владелец сможет продолжить после ${stamp(waitUntil)} или раньше, если лично убедится, что это вы.`, id);
  await tellOwner(login, new Date(now), await site(req));
  if (oldEmail && user.emailVerified) {
    const mail = await renderMail({
      subject: 'ТЕНТАКЛИ: запрошено восстановление вашего аккаунта', heading: 'Это вы восстанавливаете доступ?',
      body: p(`Для аккаунта <b>${esc(login)}</b> отправлен запрос на восстановление. Заявитель согласился, чтобы владелец сервера просмотрел данные аккаунта.`) + p(`Время: ${stamp(new Date(now))}. Устройство: ${esc(from.device)}. Регион: ${esc(from.region)}.`),
      ctaLabel: 'Отменить восстановление', ctaUrl: `${await site(req)}/#cancel-recovery=${await issueAction('cancel_desk', user.id, DESK_TTL_MS, { refId: id })}`,
      note: `Если это вы — ничего делать не нужно. Если не вы — отмените запрос. Ожидание: до ${stamp(waitUntil)}, но владелец может сократить его, если лично убедится, кто отправил запрос.`,
    });
    await enqueueMail('recovery', oldEmail, mail.subject, mail.html, mail.text, { profileId: user.id });
  }
  return answer;
}

/** Владелец узнаёт о запросе сразу: событие для счётчика, уведомление в программе и письмо. */
async function tellOwner(login: string, when: Date, base: string) {
  try {
    const admins = await db.select().from(profiles).where(eq(profiles.isAdmin, true));
    const text = `Логин: ${login}. Время: ${stamp(when)}. Проверьте ответы: кабинет → «Шифрование» → «Не могут войти».`;
    for (const a of admins) {
      await addNotice(a.id, 'desk-new', 'Новый запрос на восстановление', text);
      const address = a.emailVerified ? decryptEmail(a.emailEnc) : null;
      if (!address) continue;
      const mail = await renderMail({ subject: `ТЕНТАКЛИ: новый запрос на восстановление, ${login}`, heading: 'Новый запрос на восстановление', body: p(`Логин: <b>${esc(login)}</b>`) + p(`Время: ${stamp(when)}`), ctaLabel: 'Открыть запросы', ctaUrl: `${base}/#account=encryption`, note: 'Сверьте ответы пользователя, прежде чем возвращать доступ.' });
      await enqueueMail('recovery', address, mail.subject, mail.html, mail.text, { profileId: a.id });
    }
    await publishUsers(admins.map((a) => a.id), { kind: 'recovery_request' });
  } catch (error) { console.error('Owner was not told about the recovery request:', error); }
}
/** Сколько запросов ждут владельца: число на значке кабинета. */
export async function waitingTickets() {
  const rows = await db.select().from(recoveryTickets).where(eq(recoveryTickets.status, 'review'));
  return rows.filter((t) => isOpen(toDesk(t), Date.now())).length;
}

async function cancel(row: Row, req: Request, how: string) {
  const done = await db.update(recoveryTickets).set({ status: 'cancelled', resetTokenHash: null, resetWrapped: null, viewUntil: null }).where(and(eq(recoveryTickets.id, row.id), inArray(recoveryTickets.status, ['review', 'code_sent']))).returning({ id: recoveryTickets.id });
  if (!done.length) throw new ApiError(409, 'Запрос уже закрыт.');
  await logSecurity({ type: 'recovery_cancelled', profileId: row.userId, ticketId: row.id, ...requestMeta(req), detail: `восстановление отменено: ${how}` });
  return { ok: true };
}
export async function cancelByLink(req: Request, secret: string) {
  const action = await takeAction('cancel_desk', secret);
  return cancel(await ticketRow(action.refId!), req, 'по ссылке из письма');
}
export async function cancelMine(req: Request, actorId: string, ticketId: string) {
  const row = await ticketRow(ticketId);
  if (row.userId !== actorId) throw new ApiError(404, 'Запрос не найден.');
  return cancel(row, req, 'из активной сессии');
}

/* ---------- владелец: сверка ---------- */

async function ticketRow(id: string) {
  const [row] = await db.select().from(recoveryTickets).where(eq(recoveryTickets.id, id));
  if (!row) throw new ApiError(404, 'Запрос не найден.');
  return row;
}
export async function deskTickets(actorId: string) {
  await requireAdmin(actorId);
  const policy = await deskPolicy(), now = Date.now();
  const rows = await db.select({ t: recoveryTickets, name: profiles.name, login: profiles.login, escrow: userKeys.escrowedPrivateKey, escrowVersion: userKeys.escrowVersion, keyId: userKeys.userId })
    .from(recoveryTickets).innerJoin(profiles, eq(profiles.id, recoveryTickets.userId)).leftJoin(userKeys, eq(userKeys.userId, recoveryTickets.userId))
    .orderBy(desc(recoveryTickets.createdAt)).limit(100);
  return { policy, tickets: rows.map(({ t, name, login, escrow, escrowVersion, keyId }) => {
    const desk = toDesk(t), check = canRestore(desk, policy, now), mark = threshold(desk, policy);
    return {
      id: t.id, userName: name, login, lostEmail: decryptEmail(t.lostEmailEnc) ?? t.email, contactEmail: decryptEmail(t.contactEmailEnc), createdAt: t.createdAt.toISOString(), expiresAt: t.expiresAt.toISOString(),
      status: liveStatus(desk, now), wordOk: t.wordOk, emailOk: t.emailOk, hasAnswers: Boolean(t.answers), checks: t.checks, matched: mark.matched, thresholdOk: mark.ok,
      consent: t.consentAt && { at: t.consentAt.toISOString(), ip: t.consentIp, device: t.consentUserAgent, textVersion: t.consentTextVersion },
      waitUntil: t.waitUntil?.toISOString() ?? null, waitSkipped: Boolean(t.waitSkippedAt), viewUntil: t.viewUntil && t.viewUntil.getTime() > now ? t.viewUntil.toISOString() : null,
      canView: canView(desk, now), canRestore: check.ok, reason: check.ok ? '' : check.reason, escrow: !keyId ? 'none' : escrow ? 'ready' : 'missing', escrowVersion,
    };
  }) };
}
async function openTicket(actorId: string, id: string) {
  await requireAdmin(actorId);
  const row = await ticketRow(id);
  if (!isOpen(toDesk(row), Date.now())) throw new ApiError(409, 'Запрос закрыт или его срок истёк.');
  return row;
}
export async function saveChecks(actorId: string, id: string, checks: Partial<Record<CheckItem, boolean>>) {
  const row = await openTicket(actorId, id);
  if (checks.word && !row.wordOk) throw new ApiError(400, 'Секретное слово не совпало: отметить его нельзя.');
  const next = Object.fromEntries(CHECK_ITEMS.map((k) => [k, checks[k] === true]));
  await db.update(recoveryTickets).set({ checks: next }).where(eq(recoveryTickets.id, id));
  await logSecurity({ type: 'recovery_checks', profileId: row.userId, actor: 'owner', ticketId: id, detail: `сверка владельца, отмечено: ${CHECK_ITEMS.filter((k) => next[k]).join(', ') || 'ничего'}` });
  return deskTickets(actorId);
}
export async function skipWait(actorId: string, id: string) {
  const row = await openTicket(actorId, id), policy = await deskPolicy();
  if (!threshold(toDesk(row), policy).ok) throw new ApiError(409, 'Сначала отметьте совпадения: порог ещё не набран.');
  await db.update(recoveryTickets).set({ waitSkippedAt: new Date() }).where(eq(recoveryTickets.id, id));
  await logSecurity({ type: 'recovery_wait_skipped', profileId: row.userId, actor: 'owner', ticketId: id, detail: 'личная уверенность, период пропущен' });
  await addNotice(row.userId, 'desk', 'Ожидание сокращено', 'Владелец сервера лично убедился, что запрос отправили вы, и пропустил период ожидания. Если это не вы — отмените запрос.', id);
  return deskTickets(actorId);
}
export async function rejectTicket(actorId: string, id: string) {
  const row = await openTicket(actorId, id);
  await db.update(recoveryTickets).set({ status: 'rejected', viewUntil: null, resetTokenHash: null, resetWrapped: null }).where(eq(recoveryTickets.id, id));
  await logSecurity({ type: 'recovery_rejected', profileId: row.userId, actor: 'owner', ticketId: id, detail: 'владелец отказал: доказательств недостаточно' });
  const address = decryptEmail(row.contactEmailEnc);
  if (address) {
    const mail = await renderMail({ subject: 'ТЕНТАКЛИ: доступ не восстановлен', heading: 'Доступ не восстановлен', body: p('Подтвердить, что аккаунт ваш, не удалось. Данные остаются зашифрованными: мы их не удаляли и никому не передали.') + p('Если вспомните пароль, секретное слово или найдёте устройство с открытой программой, войдите сами. Иначе создайте новый аккаунт: старые данные в него не перенесутся.') });
    await enqueueMail('recovery', address, mail.subject, mail.html, mail.text, {});
  }
  return deskTickets(actorId);
}

/* ---------- просмотр: только чтение, 15 минут ---------- */

/** Выдаёт шифртекст копии ключа. Открыть её может только ключ владельца, он на сервер не приходит. */
export async function openView(actorId: string, id: string) {
  const row = await openTicket(actorId, id);
  if (!canView(toDesk(row), Date.now())) throw new ApiError(403, 'Без согласия пользователя просмотр закрыт.');
  const [keys] = await db.select().from(userKeys).where(eq(userKeys.userId, row.userId));
  if (keys && !keys.escrowedPrivateKey) throw new ApiError(409, 'Копии ключа этого пользователя нет: он не входил после создания ключа владельца. Его данные открыть нельзя.');
  const until = new Date(Date.now() + VIEW_TTL_MS);
  await db.update(recoveryTickets).set({ viewUntil: until }).where(eq(recoveryTickets.id, id));
  await logSecurity({ type: 'owner_key_used', profileId: row.userId, actor: 'owner', ticketId: id, detail: 'владелец запросил копию ключа пользователя' });
  await logSecurity({ type: 'recovery_view_open', profileId: row.userId, actor: 'owner', ticketId: id, detail: 'открыт просмотр данных, только чтение' });
  await addNotice(row.userId, 'view', 'Владелец сервера открыл ваши данные', `Просмотр только для чтения, до ${stamp(until)}. Причина: ваш запрос на восстановление доступа.`, id);
  return { until: until.toISOString(), keys: keys ? { escrow: keys.escrowedPrivateKey, escrowVersion: keys.escrowVersion, publicKey: keys.publicKey } : null, answers: row.answers };
}
async function viewing(actorId: string, id: string) {
  const row = await openTicket(actorId, id);
  if (!row.viewUntil || row.viewUntil.getTime() < Date.now()) throw new ApiError(403, 'Просмотр закрыт. Введите ключ заново.');
  return row;
}
export async function viewData(actorId: string, id: string) {
  const row = await viewing(actorId, id), user = row.userId;
  const [[profile], maps, grants, dialogs, [keys]] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.id, user)),
    db.select({ id: projects.id, title: projects.title, keyVersion: projects.keyVersion, role: members.role, updatedAt: projects.updatedAt, deletedAt: projects.deletedAt, document: projects.document }).from(members).innerJoin(projects, eq(projects.id, members.projectId)).where(eq(members.profileId, user)).orderBy(desc(projects.updatedAt)),
    db.select({ projectId: mapKeys.projectId, keyVersion: mapKeys.keyVersion, wrapped: mapKeys.wrappedKey }).from(mapKeys).where(eq(mapKeys.userId, user)),
    db.select({ groupId: dialogKeys.groupId, keyVersion: dialogKeys.keyVersion, wrapped: dialogKeys.wrappedKey }).from(dialogKeys).where(eq(dialogKeys.userId, user)),
    db.select({ previous: userKeys.previousKeys }).from(userKeys).where(eq(userKeys.userId, user)),
  ]);
  const ids = [...new Set(dialogs.map((d) => d.groupId))];
  const groups = ids.length ? await db.select().from(chatGroups).where(inArray(chatGroups.id, ids)) : [];
  // Пользователь ещё не создавал ключей: обёртки держит сервер, раскрываем их для просмотра.
  const raw = <T extends { wrapped: string }>(g: T) => (isServerSealed(g.wrapped) ? { ...g, wrapped: `raw:${serverOpen('grant', g.wrapped)}` } : g);
  return {
    cabinet: { name: profile.name, login: profile.login, avatar: profile.avatar, email: maskEmail(decryptEmail(profile.emailEnc)), createdAt: profile.createdAt.toISOString() },
    // Все карты пользователя: свои, общие и лежащие в корзине.
    maps: maps.map(({ deletedAt, ...m }) => ({ ...m, updatedAt: m.updatedAt.toISOString(), inTrash: Boolean(deletedAt) })), previous: keys?.previous ?? [], grants: grants.map(raw), dialogs: dialogs.map(raw),
    chats: groups.map((g) => ({ id: g.id, title: g.title, emoji: g.emoji, keyVersion: g.keyVersion })),
  };
}
export async function viewMessages(actorId: string, id: string, groupId: string) {
  const row = await viewing(actorId, id);
  const [grant] = await db.select({ g: dialogKeys.groupId }).from(dialogKeys).where(and(eq(dialogKeys.groupId, groupId), eq(dialogKeys.userId, row.userId))).limit(1);
  if (!grant) throw new ApiError(404, 'Чат недоступен.');
  const rows = await db.select().from(chatMessages).where(eq(chatMessages.groupId, groupId)).orderBy(desc(chatMessages.createdAt)).limit(200);
  return { messages: rows.reverse().map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })) };
}
export async function closeView(actorId: string, id: string, auto = false) {
  await requireAdmin(actorId);
  const row = await ticketRow(id);
  if (!row.viewUntil) return { ok: true };
  await db.update(recoveryTickets).set({ viewUntil: null }).where(eq(recoveryTickets.id, id));
  await logSecurity({ type: 'recovery_view_close', profileId: row.userId, actor: 'owner', ticketId: id, detail: auto ? 'просмотр закрыт автоматически через 15 минут' : 'просмотр закрыт' });
  await addNotice(row.userId, 'view', 'Просмотр ваших данных закрыт', stamp(new Date()), id);
  return { ok: true };
}
/** Окно владельца могли закрыть вместе с браузером: просроченный просмотр закрывает сам сервер. */
export async function closeExpiredViews() {
  const rows = await db.select({ id: recoveryTickets.id, until: recoveryTickets.viewUntil }).from(recoveryTickets).where(inArray(recoveryTickets.status, ['review', 'code_sent', 'resolved', 'cancelled', 'rejected']));
  for (const r of rows) if (r.until && r.until.getTime() < Date.now()) {
    const [row] = await db.update(recoveryTickets).set({ viewUntil: null }).where(and(eq(recoveryTickets.id, r.id), eq(recoveryTickets.viewUntil, r.until))).returning();
    if (row) {
      await logSecurity({ type: 'recovery_view_close', profileId: row.userId, actor: 'server', ticketId: row.id, detail: 'просмотр закрыт автоматически через 15 минут' });
      await addNotice(row.userId, 'view', 'Просмотр ваших данных закрыт', stamp(new Date()), row.id);
    }
  }
}

/* ---------- выдача доступа ---------- */

export async function sendRecoveryCode(req: Request, actorId: string, id: string, body: { code: string; wrap: Wrap | null; reason: string }) {
  const admin = await requireAdmin(actorId), now = Date.now(), policy = await deskPolicy();
  const { row, address } = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(recoveryTickets).where(eq(recoveryTickets.id, id)).for('update');
    if (!row) throw new ApiError(404, 'Запрос не найден.');
    const check = canRestore(toDesk(row), policy, now);
    if (!check.ok) throw new ApiError(409, check.reason);
    const [keys] = await tx.select({ id: userKeys.userId }).from(userKeys).where(eq(userKeys.userId, row.userId));
    if (keys && !body.wrap) throw new ApiError(400, 'Нужен ключ пользователя, обёрнутый кодом.');
    const address = decryptEmail(row.contactEmailEnc);
    if (!address) throw new ApiError(409, 'В запросе нет доступной почты.');
    await tx.update(recoveryTickets).set({ status: 'code_sent', viewUntil: null, resetTokenHash: hash(body.code), resetExpiresAt: new Date(now + CODE_TTL_MS), resetWrapped: body.wrap }).where(eq(recoveryTickets.id, id));
    await tx.insert(recoveryLog).values({ userId: row.userId, ticketId: id, performedBy: admin.name, performedAt: new Date(now), consentAt: row.consentAt, reason: body.reason });
    return { row, address };
  });
  const [user] = await db.select({ login: profiles.login }).from(profiles).where(eq(profiles.id, row.userId));
  if (row.viewUntil) await logSecurity({ type: 'recovery_view_close', profileId: row.userId, actor: 'owner', ticketId: id, detail: 'просмотр закрыт' });
  await logSecurity({ type: 'recovery_pressed', profileId: row.userId, actor: 'owner', ticketId: id, detail: `владелец нажал «Восстановить доступ»${row.waitSkippedAt ? ' (личная уверенность, период пропущен)' : ''}` });
  await logSecurity({ type: 'recovery_code_sent', profileId: row.userId, actor: 'server', ticketId: id, detail: `код отправлен на ${maskEmail(address)}, действует 1 час` });
  const mail = await renderMail({
    subject: 'ТЕНТАКЛИ: код восстановления доступа', heading: 'Задайте новый пароль',
    body: p(`Владелец сервера подтвердил ваш запрос. Логин: <b>${esc(user.login ?? '')}</b>. Одноразовый код:`) + `<p style="margin:0;text-align:center;font-family:'Courier New',monospace;font-size:20px;font-weight:bold;color:#a5b4fc;padding:16px;background:#111c30;border:1px dashed #334155;border-radius:12px;">${esc(body.code)}</p>`,
    ctaLabel: 'Ввести код', ctaUrl: `${await site(req)}/#recover-code=${encodeURIComponent(user.login ?? '')}`, note: 'Код действует 1 час и срабатывает один раз. Никому его не сообщайте.',
  });
  await enqueueMail('recovery', address, mail.subject, mail.html, mail.text, { profileId: row.userId });
  return { sentTo: address };
}

async function byCode(req: Request, loginValue: string, code: string) {
  const login = normalizeLogin(loginValue), lock = [`desk-code:${login}`], left = lockSecondsLeft(lock);
  if (left) { const e = lockedError(left); throw new ApiError(e.status, e.message); }
  const rows = await db.select({ t: recoveryTickets }).from(recoveryTickets).innerJoin(profiles, eq(profiles.id, recoveryTickets.userId)).where(and(eq(profiles.login, login), eq(recoveryTickets.status, 'code_sent')));
  const hit = rows.map((r) => r.t).find((t) => t.resetTokenHash && t.resetExpiresAt && t.resetExpiresAt.getTime() > Date.now() && t.expiresAt.getTime() > Date.now() && sameSecret(t.resetTokenHash, hash(code.trim().toUpperCase())));
  if (!hit) {
    registerFailure(lock);
    await logSecurity({ type: 'recover_fail', ...requestMeta(req), detail: 'неверный код восстановления' });
    throw new ApiError(401, 'Код не подходит или истёк. Код действует 1 час и срабатывает один раз.');
  }
  clearFailures(lock);
  return hit;
}
export async function codeView(req: Request, login: string, code: string) {
  const row = await byCode(req, login, code);
  return { wrap: row.resetWrapped as Wrap | null };
}
export async function codeFinish(req: Request, body: { login: string; code: string; newPassword: string; wrap?: Wrap; deviceName?: string }) {
  const row = await byCode(req, body.login, body.code);
  if (row.resetWrapped && !body.wrap) throw new ApiError(400, 'Ключ нужно обернуть новым паролем.');
  const [user] = await db.select().from(profiles).where(eq(profiles.id, row.userId));
  const used = await db.update(recoveryTickets).set({ status: 'resolved', resolvedAt: new Date(), resetTokenHash: null, resetWrapped: null, resetExpiresAt: null })
    .where(and(eq(recoveryTickets.id, row.id), eq(recoveryTickets.status, 'code_sent'), eq(recoveryTickets.resetTokenHash, row.resetTokenHash!))).returning({ id: recoveryTickets.id });
  if (!used.length) throw new ApiError(409, 'Код уже использован.');
  const old = user.emailVerified ? decryptEmail(user.emailEnc) : null, next = decryptEmail(row.contactEmailEnc)!;
  await db.update(profiles).set({ emailEnc: row.contactEmailEnc, emailVerified: true, emailPendingEnc: null, emailCodeHash: null, emailCodeExpiresAt: null }).where(eq(profiles.id, row.userId));
  await db.delete(resetCodes).where(eq(resetCodes.profileId, row.userId));
  const base = { profileId: row.userId, ticketId: row.id, ...requestMeta(req) };
  await logSecurity({ ...base, type: 'recovery_code_used', detail: 'введён верный код восстановления' });
  await logSecurity({ ...base, type: 'email_changed', detail: `почта заменена на ${maskEmail(next)}, прежняя отвязана` });
  const made = await resetPassword(req, row.userId, body.newPassword, body.deviceName, body.wrap);
  await logSecurity({ ...base, type: 'recovery_done', detail: 'доступ восстановлен' });
  if (old && old !== next) {
    const mail = await renderMail({ subject: 'ТЕНТАКЛИ: доступ к аккаунту восстановлен', heading: 'Доступ восстановлен, почта сменена', body: p(`Доступ к аккаунту <b>${esc(user.login ?? '')}</b> восстановили через владельца сервера. Новая почта: ${esc(maskEmail(next) ?? '')}. Этот адрес отвязан, все прежние сессии отключены.`), note: 'Если это были не вы, сразу свяжитесь с владельцем сервера лично.' });
    await enqueueMail('securityAlert', old, mail.subject, mail.html, mail.text, { profileId: row.userId });
  }
  return made;
}

export async function myRecoveryLog(actorId: string) {
  const rows = await db.select().from(recoveryLog).where(eq(recoveryLog.userId, actorId)).orderBy(desc(recoveryLog.performedAt));
  const open = (await db.select().from(recoveryTickets).where(and(eq(recoveryTickets.userId, actorId), inArray(recoveryTickets.status, ['review', 'code_sent'])))).filter((t) => isOpen(toDesk(t), Date.now()));
  return {
    log: rows.map((r) => ({ id: r.id, text: describeLogEntry({ performedAt: r.performedAt.getTime(), consentAt: r.consentAt?.getTime() ?? 0 }), reason: r.reason })),
    open: open.map((t) => ({ id: t.id, status: t.status, createdAt: t.createdAt.toISOString(), waitUntil: t.waitUntil?.toISOString() ?? null })),
  };
}
