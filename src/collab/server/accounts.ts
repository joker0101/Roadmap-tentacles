import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { and, asc, count, desc, eq, gt, isNotNull, lt, ne } from 'drizzle-orm';
import { db } from '@/db';
import { actionTokens, devices, knownDevices, members, pairCodes, profiles, projects, resetCodes, supportTickets, userKeys } from '@/db/schema';
import { clearFailures, lockSecondsLeft, lockedError, logSecurity, registerFailure, requestMeta } from './security';
import { AVATAR_LIBRARY, AVATAR_MASCOTS, type AccountInfo, type Profile, type SupportTicket } from '../protocol';
import { ApiError, checkSetup, createDevice, deviceLabel, hash, identity, publicProfile, token } from './http';
import { acceptInvite, previewInvite } from './projects';
import { enqueueMail, smtpConfigured } from './mail-queue';
import { esc, renderMail, emailConfirmMail, inviteMail, mailConnectedMail, recoveryCodeMail, securityAlertMail, testMail } from './mail-templates';
import { publicUrl } from './system';
import type { Wrap } from './keys';
import { isSealed } from '../crypto/envelope';
import { normalizeWord } from '../crypto/recovery-desk';
import { isSupportSealed, readBox, writeBox } from '../crypto/support-box';
import { addNotice, issueAction, origin, takeAction } from './notices';
import { serverOpen, serverSeal, isServerSealed } from './secrets';
import { sealSupportNow } from './encrypt-server';

type ProfileRow = typeof profiles.$inferSelect;

/* ---------------- hashing (passwords & secret words are never stored in readable form) ---------------- */

function scrypt(value: string, salt: Buffer): Promise<Buffer> {
  return new Promise((ok, fail) => scryptCb(value.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? fail(err) : ok(key))));
}
export async function hashSecret(value: string) {
  const salt = randomBytes(16);
  const key = await scrypt(value, salt);
  return `s1$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function verifySecret(value: string, stored: string | null | undefined) {
  if (!stored) return false;
  const [kind, salt, expected] = stored.split('$');
  if (kind !== 's1' || !salt || !expected) return false;
  const key = await scrypt(value, Buffer.from(salt, 'base64'));
  const want = Buffer.from(expected, 'base64');
  return want.length === key.length && timingSafeEqual(key, want);
}

export function normalizeLogin(value: string) {
  const login = value.trim().toLowerCase();
  if (!/^[\p{L}\p{N}_.-]{3,32}$/u.test(login)) {
    throw new ApiError(400, 'Логин: от 3 до 32 символов — буквы, цифры, точка, дефис или подчёркивание, без пробелов.');
  }
  return login;
}
function checkPassword(value: string) {
  if (value.length < 6) throw new ApiError(400, 'Пароль должен быть не короче 6 символов.');
  if (value.length > 128) throw new ApiError(400, 'Пароль слишком длинный.');
}
function checkSecretAnswer(value: string) {
  if (normalizeWord(value).length < 2) throw new ApiError(400, 'Секретное слово должно быть не короче 2 символов.');
}

/* ---------------- e-mail encryption ---------------- */

function emailKey() {
  const material = process.env.APP_SECRET || process.env.REALTIME_SECRET || process.env.WORKSPACE_SETUP_CODE || process.env.DATABASE_URL || 'tentacles-local';
  return createHash('sha256').update(`tentacles-email:${material}`).digest();
}
export function encryptEmail(email: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', emailKey(), iv);
  const data = Buffer.concat([cipher.update(email, 'utf8'), cipher.final()]);
  return `e1$${iv.toString('base64')}$${cipher.getAuthTag().toString('base64')}$${data.toString('base64')}`;
}
export function decryptEmail(stored: string | null | undefined) {
  if (!stored) return null;
  try {
    const [kind, iv, tag, data] = stored.split('$');
    if (kind !== 'e1') return null;
    const decipher = createDecipheriv('aes-256-gcm', emailKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch { return null; }
}
export function maskEmail(email: string | null) {
  if (!email) return null;
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  return `${user.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(6, user.length - 1)))}@${domain}`;
}
/** SMTP настроен владельцем сервера (переменные SMTP_* в .env.docker). */
export const emailRecoveryEnabled = () => smtpConfigured();

/**
 * «Почта подключена» — ставится в очередь. Никогда не бросает: сбой почты
 * попадает в журнал кабинета, а не в запрос регистрации.
 */
export async function sendWelcomeEmail(email: string, name: string, profileId?: string | null) {
  const mail = await mailConnectedMail({ name });
  await enqueueMail('mailConnected', email, mail.subject, mail.html, mail.text, { profileId: profileId ?? null });
  return true;
}

/** Тестовое письмо из кабинета: сразу видно результат в «Истории писем». */
export async function sendTestEmail(email: string, name: string, profileId?: string | null) {
  if (!emailRecoveryEnabled()) {
    throw new ApiError(400, 'Почта не настроена: владелец сервера должен заполнить SMTP_* в .env.docker и перезапустить сервер.');
  }
  const mail = await testMail({ name });
  await enqueueMail('test', email, mail.subject, mail.html, mail.text, { profileId: profileId ?? null });
  return true;
}

/* ---------------- brute-force protection ---------------- */

// Правила блокировки (5 неудач → 15 минут) и журнал — в security.ts.
const lockedApiError = (seconds: number) => {
  const e = lockedError(seconds);
  return new ApiError(e.status, e.message);
};
const slow = () => new Promise((r) => setTimeout(r, 350));

/* ---------------- account info ---------------- */

export function accountInfo(p: ProfileRow): AccountInfo {
  return {
    id: p.id, name: p.name, color: p.color, avatar: p.avatar ?? null,
    login: p.login ?? null, hasPassword: Boolean(p.passwordHash),
    secretQuestion: p.secretQuestion ?? null, hasSecret: Boolean(p.secretHash),
    emailMasked: maskEmail(decryptEmail(p.emailEnc)), isAdmin: p.isAdmin,
    emailRecovery: emailRecoveryEnabled(), emailNotify: p.emailNotify,
    emailVerified: p.emailVerified, emailPendingMasked: maskEmail(decryptEmail(p.emailPendingEnc)),
  };
}
async function byLogin(login: string) {
  const [row] = await db.select().from(profiles).where(eq(profiles.login, normalizeLogin(login)));
  return row ?? null;
}
async function loginTaken(login: string, exceptId?: string) {
  const [row] = await db.select({ id: profiles.id }).from(profiles).where(exceptId ? and(eq(profiles.login, login), ne(profiles.id, exceptId)) : eq(profiles.login, login));
  return Boolean(row);
}
async function hasAdmin() {
  const [row] = await db.select({ n: count() }).from(profiles).where(eq(profiles.isAdmin, true));
  return row.n > 0;
}

/* ---------------- registration & login ---------------- */

export interface RegisterInput {
  login: string; name: string; password: string; secretQuestion: string; secretAnswer: string;
  email?: string; inviteToken?: string; ownerCode?: string; deviceName?: string;
}

export async function register(req: Request, body: RegisterInput) {
  const login = normalizeLogin(body.login);
  checkPassword(body.password);
  checkSecretAnswer(body.secretAnswer);
  const name = body.name.trim().slice(0, 60) || login;
  const email = body.email?.trim().toLowerCase() || '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Проверьте адрес электронной почты.');

  // Who may register: friends with an invitation, or the server owner with the owner code.
  let isAdmin = false;
  if (body.inviteToken) {
    await previewInvite(body.inviteToken);
  } else if (body.ownerCode) {
    checkSetup(body.ownerCode);
    isAdmin = true;
  } else if (process.env.WORKSPACE_SETUP_CODE) {
    throw new ApiError(403, 'Регистрация возможна только по ссылке-приглашению или с кодом владельца сервера.');
  } else {
    isAdmin = !(await hasAdmin());
  }
  if (await loginTaken(login)) throw new ApiError(409, 'Этот логин уже занят. Придумайте другой или войдите, если это ваш аккаунт.');

  const [passwordHash, secretHash] = await Promise.all([hashSecret(body.password), hashSecret(normalizeWord(body.secretAnswer))]);
  const { data } = identity(name);
  const [actor] = await db.insert(profiles).values({
    ...data, login, passwordHash, secretHash,
    secretQuestion: body.secretQuestion.trim().slice(0, 120) || 'Секретное слово',
    emailEnc: null, emailVerified: false, emailPendingEnc: email ? encryptEmail(email) : null, isAdmin,
    avatar: `lib:${AVATAR_LIBRARY[randomInt(AVATAR_LIBRARY.length)].id}`,
  }).returning();
  const made = await createDevice(actor.id, req, body.deviceName);
  if (email) void startEmailConfirm(actor.id, name, email).catch(() => { /* письмо попадёт в журнал */ });
  let projectId: string | undefined;
  if (body.inviteToken) {
    const joined = await acceptInvite(body.inviteToken, name, publicProfile(actor), { name: made.device.name, userAgent: made.device.userAgent, clientId: made.device.clientId });
    projectId = joined.projectId;
  }
  return { actor: publicProfile(actor), credential: made.credential, projectId };
}

export async function login(req: Request, body: { login: string; password: string; deviceName?: string }) {
  const name = normalizeLogin(body.login);
  const keys = [`login:${name}`];
  const meta = requestMeta(req);
  const left = lockSecondsLeft(keys);
  if (left) {
    await logSecurity({ type: 'login_blocked', ...meta, login: name, detail: 'слишком много неудачных попыток' });
    throw lockedApiError(left);
  }
  const row = await byLogin(body.login).catch(() => null);
  if (!row || !(await verifySecret(body.password, row.passwordHash))) {
    registerFailure(keys); await slow();
    await logSecurity({ type: 'login_fail', profileId: row?.id ?? null, login: row ? name : null, ...meta, detail: row ? 'неверный пароль' : 'логин не найден' });
    throw new ApiError(401, 'Неверный логин или пароль. Логин — это то, что вы придумали при регистрации (не имя).');
  }
  clearFailures(keys);
  await logSecurity({ type: 'login_ok', profileId: row.id, login: name, ...meta });
  await notifyNewDevice(row, req, 'Выполнен вход по паролю', false);
  const made = await createDevice(row.id, req, body.deviceName);
  return { actor: publicProfile(row), credential: made.credential };
}

/** The server owner signs in with the code printed in the console (start.bat). */
export async function ownerLogin(req: Request, code: string, deviceName?: string) {
  // Код владельца общий для сервера, поэтому блокировка одна на все попытки.
  const keys = ['owner'];
  const meta = requestMeta(req);
  const left = lockSecondsLeft(keys);
  if (left) {
    await logSecurity({ type: 'owner_login_blocked', ...meta, detail: 'код владельца временно заблокирован' });
    throw lockedApiError(left);
  }
  if (!process.env.WORKSPACE_SETUP_CODE) throw new ApiError(400, 'Код владельца на этом сервере не задан.');
  try { checkSetup(code); } catch (error) {
    registerFailure(keys); await slow();
    await logSecurity({ type: 'owner_login_fail', ...meta, detail: 'неверный код владельца' });
    throw error;
  }
  let [owner] = await db.select().from(profiles).where(eq(profiles.isAdmin, true)).orderBy(asc(profiles.createdAt)).limit(1);
  if (!owner) {
    // Older installs: the owner is the earliest profile that owns a map, otherwise the earliest profile.
    [owner] = await db.select({ p: profiles }).from(profiles).innerJoin(members, eq(members.profileId, profiles.id))
      .where(eq(members.role, 'owner')).orderBy(asc(profiles.createdAt)).limit(1).then((rows) => rows.map((r) => r.p));
    if (!owner) [owner] = await db.select().from(profiles).orderBy(asc(profiles.createdAt)).limit(1);
    if (!owner) return null; // empty server: the owner should register
    [owner] = await db.update(profiles).set({ isAdmin: true }).where(eq(profiles.id, owner.id)).returning();
  }
  clearFailures(keys);
  await logSecurity({ type: 'owner_login_ok', profileId: owner.id, login: owner.login ?? null, ...meta });
  await notifyNewDevice(owner, req, 'Выполнен вход по коду владельца', false);
  const made = await createDevice(owner.id, req, deviceName);
  return { actor: publicProfile(owner), credential: made.credential, needsPassword: !owner.passwordHash };
}

export async function logout(deviceId: string) {
  await db.delete(devices).where(eq(devices.id, deviceId));
}

/* ---------------- password recovery ---------------- */

export async function secretQuestionFor(login: string) {
  const row = await byLogin(login);
  if (!row) throw new ApiError(404, 'Пользователь с таким логином не найден. Проверьте написание логина.');
  return {
    question: row.secretHash ? row.secretQuestion || 'Секретное слово' : null,
    email: emailRecoveryEnabled() ? maskEmail(decryptEmail(row.emailEnc)) : null,
  };
}

/** wrap — приватный ключ шифрования, уже обёрнутый новым паролем (если пользователь смог его открыть). */
export async function resetPassword(req: Request, profileId: string, newPassword: string, deviceName?: string, wrap?: Wrap) {
  checkPassword(newPassword);
  if (wrap) await db.update(userKeys).set(wrap).where(eq(userKeys.userId, profileId));
  await db.update(profiles).set({ passwordHash: await hashSecret(newPassword) }).where(eq(profiles.id, profileId));
  await logSecurity({ type: 'password_set', profileId, ...requestMeta(req), detail: 'задан новый пароль' });
  await logSecurity({ type: 'sessions_revoked', profileId, ...requestMeta(req), detail: 'все прежние сессии отключены' });
  // Sign out every old device: whoever knew the old password loses access.
  await db.delete(devices).where(eq(devices.profileId, profileId));
  const [row] = await db.select().from(profiles).where(eq(profiles.id, profileId));
  await db.delete(resetCodes).where(eq(resetCodes.profileId, profileId));
  await logSecurity({ type: 'recover_ok', profileId, login: row.login, ...requestMeta(req), detail: 'вход после смены пароля' });
  await tellPasswordChanged(row, req);
  const made = await createDevice(profileId, req, deviceName);
  return { actor: publicProfile(row), credential: made.credential };
}

export async function recoverBySecret(req: Request, body: { login: string; answer: string; newPassword: string; deviceName?: string }) {
  const name = normalizeLogin(body.login);
  const keys = [`secret:${name}`];
  const meta = requestMeta(req);
  const left = lockSecondsLeft(keys);
  if (left) {
    await logSecurity({ type: 'recover_fail', ...meta, login: name, detail: 'восстановление заблокировано после неудачных попыток' });
    throw lockedApiError(left);
  }
  const row = await byLogin(body.login);
  if (!row || !(await verifySecret(normalizeWord(body.answer), row.secretHash))) {
    registerFailure(keys); await slow();
    await logSecurity({ type: 'recover_fail', profileId: row?.id ?? null, login: row ? name : null, ...meta, detail: 'неверное секретное слово' });
    throw new ApiError(401, 'Секретное слово не подходит. Регистр букв не важен — проверьте написание.');
  }
  clearFailures(keys);
  return resetPassword(req, row.id, body.newPassword, body.deviceName);
}

export async function startEmailReset(loginValue: string) {
  if (!emailRecoveryEnabled()) throw new ApiError(400, 'Восстановление по почте не настроено владельцем сервера. Используйте секретное слово.');
  const row = await byLogin(loginValue);
  const email = decryptEmail(row?.emailEnc);
  if (!row || !email) throw new ApiError(404, 'К этому аккаунту не привязана почта. Используйте секретное слово.');
  const code = String(randomInt(100000, 1000000));
  await db.insert(resetCodes).values({ profileId: row.id, codeHash: hash(code), attempts: 0, expiresAt: new Date(Date.now() + 15 * 60_000) })
    .onConflictDoUpdate({ target: resetCodes.profileId, set: { codeHash: hash(code), attempts: 0, expiresAt: new Date(Date.now() + 15 * 60_000) } });
  await logSecurity({ type: 'recover_code', profileId: row.id, login: row.login, actor: 'server', detail: 'код для смены пароля отправлен на почту' });
  const mail = await recoveryCodeMail({ code, minutes: 15, login: row.login ?? '' });
  await enqueueMail('recoveryCode', email, mail.subject, mail.html, mail.text, { profileId: row.id });
  return { sentTo: maskEmail(email) };
}

export async function finishEmailReset(req: Request, body: { login: string; code: string; newPassword: string; deviceName?: string }) {
  const row = await byLogin(body.login);
  if (!row) throw new ApiError(404, 'Пользователь не найден.');
  const [entry] = await db.select().from(resetCodes).where(and(eq(resetCodes.profileId, row.id), gt(resetCodes.expiresAt, new Date())));
  if (!entry || entry.attempts >= 5) throw new ApiError(400, 'Код истёк. Запросите новый.');
  if (entry.codeHash !== hash(body.code.trim())) {
    await db.update(resetCodes).set({ attempts: entry.attempts + 1 }).where(eq(resetCodes.profileId, row.id));
    await slow();
    throw new ApiError(401, 'Неверный код из письма.');
  }
  await db.delete(resetCodes).where(eq(resetCodes.profileId, row.id));
  const made = await resetPassword(req, row.id, body.newPassword, body.deviceName);
  // Только если владелец включил «Восстановление одним письмом»: пользователь доказал, что почта его.
  const [keys] = await db.select({ mailCopy: userKeys.mailCopy }).from(userKeys).where(eq(userKeys.userId, row.id));
  return { ...made, mailCopy: serverOpen('mail-copy', keys?.mailCopy) };
}

/* ---------------- cabinet: profile, password, secret, e-mail ---------------- */

async function loadRow(id: string) {
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id));
  if (!row) throw new ApiError(404, 'Профиль не найден.');
  return row;
}
async function requirePassword(row: ProfileRow, password: string | undefined) {
  if (!row.passwordHash) return; // legacy profiles without password: nothing to confirm yet
  if (!password || !(await verifySecret(password, row.passwordHash))) { await slow(); throw new ApiError(401, 'Текущий пароль указан неверно.'); }
}

export async function getAccount(id: string) {
  return accountInfo(await loadRow(id));
}

export async function updateProfile(id: string, body: { name?: string; avatar?: string | null; emailNotify?: boolean }) {
  const patch: Partial<ProfileRow> = {};
  if (body.emailNotify !== undefined) patch.emailNotify = Boolean(body.emailNotify);
  if (body.name !== undefined) patch.name = body.name.trim().slice(0, 60) || 'Участник';
  if (body.avatar !== undefined) {
    if (body.avatar === null) patch.avatar = null;
    else if (
      (body.avatar.startsWith('lib:') && AVATAR_LIBRARY.some((a) => `lib:${a.id}` === body.avatar))
      || (body.avatar.startsWith('mascot:') && AVATAR_MASCOTS.some((m) => `mascot:${m.id}` === body.avatar))
    ) patch.avatar = body.avatar;
    else throw new ApiError(400, 'Неизвестная аватарка.');
  }
  const [row] = await db.update(profiles).set(patch).where(eq(profiles.id, id)).returning();
  return accountInfo(row);
}

/** For profiles created before accounts existed: choose a login + password once. */
export async function setCredentials(id: string, body: { login: string; password: string; secretQuestion: string; secretAnswer: string }) {
  const row = await loadRow(id);
  await logSecurity({ type: 'settings_changed', profileId: id, detail: 'заданы логин и пароль' });
  if (row.passwordHash) throw new ApiError(409, 'Пароль уже задан. Используйте «Сменить пароль».');
  const loginValue = normalizeLogin(body.login);
  checkPassword(body.password);
  checkSecretAnswer(body.secretAnswer);
  if (await loginTaken(loginValue, id)) throw new ApiError(409, 'Этот логин уже занят.');
  const [updated] = await db.update(profiles).set({
    login: loginValue, passwordHash: await hashSecret(body.password),
    secretQuestion: body.secretQuestion.trim().slice(0, 120) || 'Секретное слово',
    secretHash: await hashSecret(normalizeWord(body.secretAnswer)),
  }).where(eq(profiles.id, id)).returning();
  return accountInfo(updated);
}

/** Пароль изменён любым способом: письмо и уведомление на всех устройствах. */
async function tellPasswordChanged(row: ProfileRow, req: Request) {
  try {
    const from = origin(req);
    await addNotice(row.id, 'password', 'Пароль изменён', `${from.when}. Устройство: ${from.device}, регион: ${from.region}. Если это не вы — запросите сброс пароля.`);
    const address = decryptEmail(row.emailEnc);
    if (!address || !row.emailVerified) return;
    const url = await notMeUrl(row.id);
    const mail = await renderMail({
      subject: 'ТЕНТАКЛИ: пароль изменён', heading: 'Пароль изменён',
      body: `<p style="margin:0 0 10px;">Пароль аккаунта <b>${esc(row.login ?? row.name)}</b> изменён.</p><p style="margin:0 0 4px;font-size:13.5px;">Время: ${esc(from.when)}</p><p style="margin:0;font-size:13.5px;">Устройство: ${esc(from.device)}, регион: ${esc(from.region)}</p>`,
      ctaLabel: url ? 'Это не я, сбросить пароль' : undefined, ctaUrl: url,
      note: 'Если это вы — ничего делать не нужно. Если не вы — запросите сброс пароля.',
    });
    await enqueueMail('securityAlert', address, mail.subject, mail.html, mail.text, { profileId: row.id });
  } catch (error) { console.error('Password notice failed:', error); }
}

export async function changePassword(req: Request, id: string, currentDeviceId: string, body: { current?: string; next: string; wrap?: Wrap }) {
  const row = await loadRow(id);
  // Активная сессия сама подтверждает личность: прежний пароль проверяем, только если его ввели.
  if (body.current !== undefined) await requirePassword(row, body.current);
  checkPassword(body.next);
  await db.update(profiles).set({ passwordHash: await hashSecret(body.next) }).where(eq(profiles.id, id));
  if (body.wrap) await db.update(userKeys).set(body.wrap).where(eq(userKeys.userId, id));
  await logSecurity({ type: 'settings_changed', profileId: id, detail: 'смена пароля (другие устройства отключены)' });
  // Other devices must sign in again with the new password.
  await db.delete(devices).where(and(eq(devices.profileId, id), ne(devices.id, currentDeviceId)));
  await logSecurity({ type: 'sessions_revoked', profileId: id, detail: 'другие устройства отключены' });
  await tellPasswordChanged(row, req);
  return accountInfo(await loadRow(id));
}

/** «Это не я» в письме: старый пароль перестаёт работать, все устройства отключаются, на почту уходит код сброса. */
export async function notMe(req: Request, secret: string) {
  const action = await takeAction('not_me', secret);
  const row = await loadRow(action.profileId);
  await db.update(profiles).set({ passwordHash: `off$${randomBytes(8).toString('hex')}` }).where(eq(profiles.id, row.id));
  await db.delete(devices).where(eq(devices.profileId, row.id));
  await logSecurity({ type: 'not_me', profileId: row.id, login: row.login, ...requestMeta(req), detail: 'пользователь нажал «Это не я»: пароль отключён, все сессии отозваны' });
  const sent = emailRecoveryEnabled() && row.login && decryptEmail(row.emailEnc) ? await startEmailReset(row.login) : null;
  return { login: row.login, sentTo: sent?.sentTo ?? null };
}
/** «Это не я» внутри программы: отключаем остальные устройства, дальше окно сразу предлагает новый пароль. */
export async function notMeHere(id: string, currentDeviceId: string) {
  await db.delete(devices).where(and(eq(devices.profileId, id), ne(devices.id, currentDeviceId)));
  await logSecurity({ type: 'not_me', profileId: id, detail: '«Это не я» в программе: остальные сессии отозваны' });
  return { ok: true };
}
const notMeUrl = async (profileId: string) => { const base = await publicUrl().catch(() => null); return base ? `${base}/#not-me=${await issueAction('not_me', profileId, 7 * 86_400_000)}` : undefined; };

export async function changeSecret(id: string, body: { password?: string; question: string; answer: string; wordWrap?: Wrap }) {
  const row = await loadRow(id);
  await requirePassword(row, body.password);
  await logSecurity({ type: 'settings_changed', profileId: id, detail: 'смена секретного слова' });
  checkSecretAnswer(body.answer);
  const [updated] = await db.update(profiles).set({
    secretQuestion: body.question.trim().slice(0, 120) || 'Секретное слово',
    secretHash: await hashSecret(normalizeWord(body.answer)),
  }).where(eq(profiles.id, id)).returning();
  // Обёртка под прежним словом больше не нужна: без новой ключ словом не открыть.
  await db.update(userKeys).set({ wordWrap: body.wordWrap ? serverSeal('word', JSON.stringify(body.wordWrap)) : null }).where(eq(userKeys.userId, id));
  return accountInfo(updated);
}

async function checkWord(req: Request, id: string, answer: string) {
  const row = await loadRow(id), lock = [`word:${id}`];
  const left = lockSecondsLeft(lock);
  if (left) throw lockedApiError(left);
  if (!(await verifySecret(normalizeWord(answer), row.secretHash))) {
    registerFailure(lock); await slow();
    await logSecurity({ type: 'recover_fail', profileId: id, ...requestMeta(req), detail: 'неверное секретное слово' });
    throw new ApiError(401, 'Секретное слово не подходит. Регистр букв не важен — проверьте написание.');
  }
  clearFailures(lock);
}
/** Приватный ключ, закрытый секретным словом. Сервер хранит его под своим секретом и отдаёт только после проверки слова. */
export async function saveWordWrap(req: Request, id: string, answer: string, wrap: Wrap) {
  await checkWord(req, id, answer);
  await db.update(userKeys).set({ wordWrap: serverSeal('word', JSON.stringify(wrap)) }).where(eq(userKeys.userId, id));
  return { ok: true };
}
export async function readWordWrap(req: Request, id: string, answer: string) {
  await checkWord(req, id, answer);
  const [keys] = await db.select({ word: userKeys.wordWrap }).from(userKeys).where(eq(userKeys.userId, id));
  const raw = serverOpen('word', keys?.word as string | null);
  if (!raw) throw new ApiError(404, 'Секретное слово ещё не связано с вашими данными. Используйте другой способ.');
  return { wrap: JSON.parse(raw) as Wrap };
}

export async function changeLogin(id: string, body: { password?: string; login: string }) {
  const row = await loadRow(id);
  await requirePassword(row, body.password);
  await logSecurity({ type: 'settings_changed', profileId: id, login: normalizeLogin(body.login), detail: 'смена логина' });
  const value = normalizeLogin(body.login);
  if (await loginTaken(value, id)) throw new ApiError(409, 'Этот логин уже занят.');
  const [updated] = await db.update(profiles).set({ login: value }).where(eq(profiles.id, id)).returning();
  return accountInfo(updated);
}

export async function changeEmail(id: string, body: { password?: string; email: string | null }) {
  const row = await loadRow(id);
  // Нужен пароль или активная сессия. Сюда попадают только с сессией, поэтому пароль необязателен.
  if (body.password) await requirePassword(row, body.password);
  await logSecurity({ type: 'settings_changed', profileId: id, detail: body.email?.trim() ? 'смена или привязка почты' : 'отвязка почты' });
  const email = body.email?.trim().toLowerCase() || '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Проверьте адрес электронной почты.');
  if (!email) {
    await offerRollback(row, null);
    const [updated] = await db.update(profiles).set({
      emailEnc: null, emailVerified: false, emailPendingEnc: null, emailCodeHash: null, emailCodeExpiresAt: null, emailCodeAttempts: 0,
    }).where(eq(profiles.id, id)).returning();
    return accountInfo(updated);
  }
  await startEmailConfirm(id, row.name, email);
  return accountInfo(await loadRow(id));
}

/* ---------------- avatars ---------------- */

const uploadRoot = process.env.UPLOAD_DIR ? resolve(/* turbopackIgnore: true */ process.env.UPLOAD_DIR) : join(process.cwd(), 'data/attachments');
const avatarDir = join(/* turbopackIgnore: true */ uploadRoot, 'avatars');
const avatarPath = (id: string) => join(/* turbopackIgnore: true */ avatarDir, id);

function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function uploadAvatar(id: string, bytes: Buffer) {
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw new ApiError(413, 'Картинка должна быть меньше 2 МБ.');
  if (!imageType(bytes)) throw new ApiError(400, 'Поддерживаются PNG, JPEG, WEBP и GIF.');
  await mkdir(/* turbopackIgnore: true */ avatarDir, { recursive: true, mode: 0o700 });
  await writeFile(/* turbopackIgnore: true */ avatarPath(id), bytes, { mode: 0o600 });
  const [row] = await db.update(profiles).set({ avatar: `img:${randomBytes(4).toString('hex')}` }).where(eq(profiles.id, id)).returning();
  return accountInfo(row);
}

export async function removeAvatarFile(id: string) {
  await rm(/* turbopackIgnore: true */ avatarPath(id), { force: true }).catch(() => {});
}

export async function serveAvatar(id: string) {
  const bytes = await readFile(/* turbopackIgnore: true */ avatarPath(id)).catch(() => null);
  if (!bytes) throw new ApiError(404, 'Аватарка не найдена.');
  return new Response(new Uint8Array(bytes), { headers: {
    'Content-Type': imageType(bytes) ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
  } });
}

/* ---------------- QR sign-in for phones & tablets ---------------- */

function requestOrigin(req: Request) {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || new URL(req.url).protocol.replace(':', '');
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || new URL(req.url).host;
  return `${proto}://${host}`;
}

export async function createQrLogin(req: Request, profileId: string, preferredOrigin?: string) {
  const secret = token();
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  await db.delete(pairCodes).where(lt(pairCodes.expiresAt, new Date()));
  const [active] = await db.select({ n: count() }).from(pairCodes).where(eq(pairCodes.profileId, profileId));
  if (active.n >= 8) throw new ApiError(409, 'Слишком много активных QR-кодов. Подождите 10 минут.');
  await db.insert(pairCodes).values({ codeHash: hash(secret), profileId, expiresAt });
  let origin = (await publicUrl()) || requestOrigin(req);
  if (preferredOrigin && /^https?:\/\/[^/\s]+$/.test(preferredOrigin)) origin = preferredOrigin;
  const local = /\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin);
  return { url: `${origin}/#login=${secret}`, expiresAt: expiresAt.toISOString(), local };
}

export async function redeemQrLogin(req: Request, secret: string, deviceName?: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new ApiError(400, 'Неверная ссылка входа.');
  const [row] = await db.delete(pairCodes).where(and(eq(pairCodes.codeHash, hash(secret)), gt(pairCodes.expiresAt, new Date())))
    .returning({ profileId: pairCodes.profileId });
  if (!row) { await slow(); throw new ApiError(404, 'QR-код уже использован или истёк. Создайте новый в кабинете на компьютере.'); }
  const profile = await loadRow(row.profileId);
  await logSecurity({ type: 'login_ok', profileId: profile.id, login: profile.login, ...requestMeta(req), detail: 'вход по QR-коду из кабинета' });
  await notifyNewDevice(profile, req, 'Выполнен вход по QR-коду', false);
  const made = await createDevice(profile.id, req, deviceName);
  return { actor: publicProfile(profile), credential: made.credential };
}

/* ---------------- support ---------------- */

/** Обёртку, которую пока держит сервер («srv:»), отдаём её владельцу раскрытой: ключей у него ещё нет. */
const unlockFor = (text: string, side: 'a' | 'o') => {
  if (!isSupportSealed(text)) return text;
  const box = readBox(text);
  return isServerSealed(box[side]) ? writeBox({ ...box, [side]: `raw:${serverOpen('grant', box[side])}` }) : text;
};
const ticketView = (t: typeof supportTickets.$inferSelect, side: 'a' | 'o' = 'a'): SupportTicket => ({
  id: t.id, profileId: t.profileId, authorName: t.authorName, subject: t.subject, text: unlockFor(t.text, side), status: t.status,
  reply: t.reply && unlockFor(t.reply, side), createdAt: t.createdAt.toISOString(), repliedAt: t.repliedAt?.toISOString() ?? null, seenByAuthor: t.seenByAuthor,
});

async function ticketText(authorId: string, subject: string, text: string) {
  if (isSupportSealed(text)) return { subject: 'Зашифровано', text };
  const sealed = await sealSupportNow(authorId, JSON.stringify({ s: subject, t: text.slice(0, 4000) }));
  return isSupportSealed(sealed) ? { subject: 'Зашифровано', text: sealed } : { subject, text: text.slice(0, 4000) };
}
export async function createTicket(actor: Profile, body: { subject: string; text: string }) {
  const [recent] = await db.select({ n: count() }).from(supportTickets)
    .where(and(eq(supportTickets.profileId, actor.id), gt(supportTickets.createdAt, new Date(Date.now() - 3600_000))));
  if (recent.n >= 10) throw new ApiError(429, 'Слишком много обращений за час. Подождите немного.');
  const [row] = await db.insert(supportTickets).values({
    ...await ticketText(actor.id, body.subject.trim().slice(0, 120) || 'Без темы', body.text.trim()), profileId: actor.id, authorName: actor.name,
  }).returning();
  return ticketView(row);
}

export async function listTickets(actorId: string) {
  const row = await loadRow(actorId);
  const mine = await db.select().from(supportTickets).where(eq(supportTickets.profileId, actorId)).orderBy(desc(supportTickets.createdAt)).limit(50);
  const inbox = row.isAdmin ? await db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(200) : [];
  // Opening the list marks replies as read by the author.
  await db.update(supportTickets).set({ seenByAuthor: true }).where(and(eq(supportTickets.profileId, actorId), eq(supportTickets.seenByAuthor, false)));
  return { isAdmin: row.isAdmin, mine: mine.map((t) => ticketView(t)), inbox: inbox.map((t) => ticketView(t, 'o')) };
}

export async function supportBadge(actorId: string) {
  const row = await loadRow(actorId);
  const [unreadReplies] = await db.select({ n: count() }).from(supportTickets).where(and(eq(supportTickets.profileId, actorId), eq(supportTickets.seenByAuthor, false)));
  const [open] = row.isAdmin ? await db.select({ n: count() }).from(supportTickets).where(eq(supportTickets.status, 'open')) : [{ n: 0 }];
  return { unreadReplies: unreadReplies.n, openForAdmin: open.n, isAdmin: row.isAdmin };
}

export async function answerTicket(actorId: string, ticketId: string, body: { reply?: string; status?: 'open' | 'answered' | 'closed' }) {
  const row = await loadRow(actorId);
  if (!row.isAdmin) throw new ApiError(403, 'Отвечать на обращения может только владелец сервера.');
  const patch: Partial<typeof supportTickets.$inferInsert> = {};
  if (body.reply !== undefined && body.reply.trim()) {
    const [target] = await db.select({ author: supportTickets.profileId }).from(supportTickets).where(eq(supportTickets.id, ticketId));
    const text = body.reply.trim();
    patch.reply = isSupportSealed(text) ? text : await sealSupportNow(target?.author ?? null, text.slice(0, 4000)); patch.repliedAt = new Date(); patch.status = 'answered'; patch.seenByAuthor = false;
  }
  if (body.status) patch.status = body.status;
  const [updated] = await db.update(supportTickets).set(patch).where(eq(supportTickets.id, ticketId)).returning();
  if (!updated) throw new ApiError(404, 'Обращение не найдено.');
  return ticketView(updated, 'o');
}

/* ---------------- connection statistics for the server owner ---------------- */

export async function connectionStats() {
  const now = Date.now();
  const [accounts] = await db.select({ n: count() }).from(profiles);
  const [withPassword] = await db.select({ n: count() }).from(profiles).where(isNotNull(profiles.passwordHash));
  const [connected] = await db.select({ n: count() }).from(devices).where(and(gt(devices.lastSeenAt, new Date(now - 15 * 60_000)), gt(devices.expiresAt, new Date())));
  const [activeNow] = await db.select({ n: count() }).from(devices).where(gt(devices.lastSeenAt, new Date(now - 2 * 60_000)));
  const people = await db.selectDistinct({ id: devices.profileId }).from(devices).where(gt(devices.lastSeenAt, new Date(now - 2 * 60_000)));
  const [sessions] = await db.select({ n: count() }).from(devices).where(gt(devices.expiresAt, new Date()));
  return { accounts: accounts.n, withPassword: withPassword.n, connectedDevices: connected.n, activeDevices: activeNow.n, activeUsers: people.length, sessions: sessions.n };
}

/* ---------------- e-mail confirmation (Stage 2) ---------------- */

const CONFIRM_MINUTES = 15;

/** Ставит адрес в ожидание и шлёт код. Не бросает исключение: сбой почты виден в журнале. */
export async function startEmailConfirm(profileId: string, name: string, email: string) {
  const code = String(randomInt(100000, 1000000));
  await db.update(profiles).set({
    emailPendingEnc: encryptEmail(email),
    emailCodeHash: hash(code),
    emailCodeExpiresAt: new Date(Date.now() + CONFIRM_MINUTES * 60_000),
    emailCodeAttempts: 0,
  }).where(eq(profiles.id, profileId));
  await dropActions(profileId, 'email_confirm');
  const base = await publicUrl().catch(() => null);
  const url = base ? `${base}/#confirm-email=${await issueAction('email_confirm', profileId, CONFIRM_MINUTES * 60_000)}` : undefined;
  const mail = await emailConfirmMail({ name, code, minutes: CONFIRM_MINUTES, url });
  await enqueueMail('emailConfirm', email, mail.subject, mail.html, mail.text, { profileId });
}

export async function confirmEmail(profileId: string, code: string) {
  const row = await loadRow(profileId);
  if (!row.emailPendingEnc || !row.emailCodeHash || !row.emailCodeExpiresAt) {
    throw new ApiError(400, 'Нет почты, ожидающей подтверждения. Укажите адрес ещё раз.');
  }
  if (row.emailCodeExpiresAt.getTime() < Date.now()) throw new ApiError(400, 'Код истёк. Нажмите «Отправить код снова».');
  if (row.emailCodeAttempts >= 5) throw new ApiError(429, 'Слишком много неверных попыток. Нажмите «Отправить код снова».');
  if (row.emailCodeHash !== hash(code.trim())) {
    await db.update(profiles).set({ emailCodeAttempts: row.emailCodeAttempts + 1 }).where(eq(profiles.id, profileId));
    await slow();
    throw new ApiError(401, 'Неверный код. Проверьте письмо и попробуйте снова.');
  }
  return applyPendingEmail(row);
}
/** Кнопка в письме: то же, что ввод кода. Открыть её можно на любом устройстве. */
export async function confirmEmailByLink(secret: string) {
  const action = await takeAction('email_confirm', secret);
  const row = await loadRow(action.profileId);
  if (!row.emailPendingEnc) throw new ApiError(404, 'Почта уже подтверждена или заявка отменена.');
  await applyPendingEmail(row);
  return { emailMasked: maskEmail(decryptEmail(row.emailPendingEnc)) };
}
async function applyPendingEmail(row: ProfileRow) {
  const address = decryptEmail(row.emailPendingEnc);
  await dropActions(row.id, 'email_confirm');
  const [updated] = await db.update(profiles).set({
    emailEnc: row.emailPendingEnc, emailVerified: true, emailPendingEnc: null,
    emailCodeHash: null, emailCodeExpiresAt: null, emailCodeAttempts: 0,
  }).where(eq(profiles.id, row.id)).returning();
  await logSecurity({ type: 'email_changed', profileId: row.id, detail: `подтверждена почта ${maskEmail(address)}` });
  await offerRollback(row, address);
  if (address) await sendWelcomeEmail(address, row.name, row.id);
  return accountInfo(updated);
}
const dropActions = (profileId: string, kind: string) => db.delete(actionTokens).where(and(eq(actionTokens.profileId, profileId), eq(actionTokens.kind, kind)));
export const ROLLBACK_HOURS = 48;
/** Письмо на прежнюю почту: смену можно отменить в течение 48 часов. */
async function offerRollback(row: ProfileRow, next: string | null) {
  const old = decryptEmail(row.emailEnc);
  if (!old || !row.emailVerified || old === next) return;
  const base = await publicUrl().catch(() => null);
  // Каждая ссылка возвращает ту почту, на которую отправлена. Прежние не гасим: иначе вторая смена отняла бы откат у владельца.
  const secret = await issueAction('email_rollback', row.id, ROLLBACK_HOURS * 3600_000, { data: row.emailEnc! });
  const mail = await renderMail({
    subject: 'ТЕНТАКЛИ: почта аккаунта сменена', heading: next ? 'Почта аккаунта сменена' : 'Почта отвязана от аккаунта',
    body: `<p style="margin:0 0 10px;">Здравствуйте! ${next ? `Новый адрес: ${maskEmail(next)}. Письма аккаунта теперь приходят туда.` : 'Письма аккаунта больше сюда не приходят.'}</p><p style="margin:0;">Если это сделали не вы, верните прежнюю почту. Пароль отключится, все устройства выйдут из аккаунта.</p>`,
    ctaLabel: base ? 'Вернуть прежнюю почту' : undefined, ctaUrl: base ? `${base}/#email-undo=${secret}` : undefined,
    note: `Вернуть почту можно в течение ${ROLLBACK_HOURS} часов. Если это были вы — ничего делать не нужно.`,
  });
  await enqueueMail('securityAlert', old, mail.subject, mail.html, mail.text, { profileId: row.id });
}
export async function rollbackEmail(req: Request, secret: string) {
  const action = await takeAction('email_rollback', secret);
  const row = await loadRow(action.profileId);
  await db.update(profiles).set({
    emailEnc: action.data, emailVerified: true, emailPendingEnc: null, emailCodeHash: null, emailCodeExpiresAt: null,
    passwordHash: row.passwordHash ? `off$${randomBytes(8).toString('hex')}` : null,
  }).where(eq(profiles.id, row.id));
  await db.delete(devices).where(eq(devices.profileId, row.id));
  // Ссылки отката, выданные позже, вели на чужую почту.
  await dropActions(row.id, 'email_rollback');
  await logSecurity({ type: 'email_rollback', profileId: row.id, ...requestMeta(req), detail: 'прежняя почта возвращена, пароль отключён, все сессии отозваны' });
  const sent = row.login && emailRecoveryEnabled() ? await startEmailReset(row.login) : null;
  return { login: row.login, sentTo: sent?.sentTo ?? null };
}

export async function resendEmailCode(profileId: string) {
  const row = await loadRow(profileId);
  const address = decryptEmail(row.emailPendingEnc);
  if (!address) throw new ApiError(400, 'Нет почты, ожидающей подтверждения.');
  await startEmailConfirm(profileId, row.name, address);
  return accountInfo(await loadRow(profileId));
}

/* ---------------- «Это были вы?» (Stage 2) ---------------- */

const NEW_DEVICE_DAYS = 90;

/**
 * Вход с нового устройства (пароль, QR, код) или смена пароля: письмо и уведомление в программе.
 * Вызывать до createDevice: он запоминает браузер. Не бросает исключение.
 */
export async function notifyNewDevice(row: ProfileRow, req: Request, reason: string, always: boolean) {
  try {
    const meta = deviceLabel(req);
    if (!always) {
      const since = new Date(Date.now() - NEW_DEVICE_DAYS * 86_400_000);
      // У браузера есть постоянный номер: одинаковая модель телефона у чужого человека не сойдёт за знакомое устройство.
      const [mine] = meta.clientId ? await db.select({ id: devices.id }).from(devices).where(and(eq(devices.profileId, row.id), eq(devices.clientId, meta.clientId))).limit(1) : [];
      if (mine) return;
      const known = meta.clientId
        ? await db.select({ id: knownDevices.clientId }).from(knownDevices).where(and(eq(knownDevices.profileId, row.id), eq(knownDevices.clientId, meta.clientId))).limit(1)
        : await db.select({ id: devices.id }).from(devices).where(and(eq(devices.profileId, row.id), eq(devices.userAgent, meta.userAgent), gt(devices.createdAt, since))).limit(1);
      if (known.length) return;
    }
    const from = origin(req);
    await addNotice(row.id, 'login', 'Вход с нового устройства', `${reason}. ${from.when}. Регион: ${from.region} (IP ${from.ip}). Устройство: ${from.device}. Если это вы — ничего делать не нужно. Если не вы — запросите сброс пароля и смените пароль.`);
    await logSecurity({ type: 'new_device', profileId: row.id, login: row.login, ...requestMeta(req), detail: `${reason}. Регион: ${from.region}` });
    const address = decryptEmail(row.emailEnc);
    if (!address || !row.emailVerified) return;
    const mail = await securityAlertMail({
      name: row.name, login: row.login ?? row.name, reason, device: from.device, when: from.when, ip: from.ip, region: from.region,
      resetUrl: (await notMeUrl(row.id)) ?? null,
    });
    await enqueueMail('securityAlert', address, mail.subject, mail.html, mail.text, { profileId: row.id });
  } catch (error) {
    console.error('Security alert failed:', error);
  }
}

/* ---------------- приглашения по e-mail (Stage 2) ---------------- */

/** Проверка до создания приглашения: плохой адрес или выключенная почта не оставляют «висящую» ссылку. */
export function assertInviteMailAllowed(email: string) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new ApiError(400, 'Проверьте адрес почты друга.');
  if (!emailRecoveryEnabled()) {
    throw new ApiError(400, 'Почта не настроена: владелец сервера должен заполнить SMTP_* в .env.docker, чтобы отправлять приглашения письмом.');
  }
}

export async function sendProjectInvite(params: {
  actor: Profile; projectId: string; email: string; role: 'editor' | 'viewer'; token: string; origin: string; hours: number;
}) {
  assertInviteMailAllowed(params.email);
  const [project] = await db.select({ title: projects.title }).from(projects).where(eq(projects.id, params.projectId));
  if (!project) throw new ApiError(404, 'Карта не найдена.');
  const address = params.email.trim().toLowerCase();
  const mail = await inviteMail({
    // Название зашифрованной карты серверу неизвестно; ключ в письмо не попадает.
    inviter: params.actor.name, projectTitle: isSealed(project.title) ? 'Зашифрованная карта' : project.title, sealed: isSealed(project.title), role: params.role,
    url: `${params.origin}/#invite=${params.token}`, days: Math.max(1, Math.round(params.hours / 24)),
  });
  await enqueueMail('invite', address, mail.subject, mail.html, mail.text, { profileId: params.actor.id });
}
