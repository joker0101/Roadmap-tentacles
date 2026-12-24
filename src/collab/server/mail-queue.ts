/**
 * Очередь исходящих писем.
 *
 * Письмо сначала пишется в таблицу `email_queue`, потом отправляется фоновым
 * воркером. Благодаря этому:
 *   — сломанный SMTP не роняет приложение и не блокирует запрос;
 *   — недоставленные письма переживают перезапуск контейнера (лежат в БД);
 *   — есть журнал с попытками и текстом ошибки.
 *
 * Повторы: 3 попытки с паузой 10 с → 30 с → 2 мин, затем статус `failed`.
 * При старте процесса `failed`-письма ставятся в очередь заново, поэтому после
 * исправления SMTP-настроек и перезапуска они уходят.
 *
 * Лимит — не более 50 писем в час (считаются отправленные).
 * SMTP_PASS никогда не попадает ни в логи, ни в ответы API.
 */
import { and, asc, count, desc, eq, gt, lt, lte } from 'drizzle-orm';
import { db } from '@/db';
import { ensureSchema } from '@/db/ensure-schema';
import { emailQueue } from '@/db/schema';
import type { MailLogEntry, MailStatus, MailType } from '@/collab/protocol';

const MAX_ATTEMPTS = 3;
/** Пауза после 1-й, 2-й и 3-й неудачной попытки. */
const RETRY_DELAYS_MS = [10_000, 30_000, 120_000];
const RATE_LIMIT_PER_HOUR = 50;
const TICK_MS = 5_000;
const BATCH_SIZE = 5;
const KEEP_DAYS = 30;
const PRUNE_EVERY_MS = 6 * 60 * 60 * 1000;

export const smtpConfigured = () =>
  Boolean(process.env.SMTP_HOST && (process.env.SMTP_FROM || process.env.SMTP_USER));

const NOT_CONFIGURED =
  'SMTP не настроен: заполните SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS и SMTP_FROM в .env.docker и перезапустите сервер.';

/** Убираем пароль из текста ошибки — он не должен попасть ни в БД, ни в лог. */
function sanitizeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const pass = process.env.SMTP_PASS;
  const clean = pass ? raw.split(pass).join('***') : raw;
  return clean.replace(/\s+/g, ' ').trim().slice(0, 500) || 'Неизвестная ошибка отправки.';
}

interface QueueState {
  started: boolean;
  running: boolean;
  revived: boolean;
  lastPrune: number;
  timer: ReturnType<typeof setInterval> | null;
  transportKey: string;
  transport: unknown;
}
const store = globalThis as typeof globalThis & { __tentaclesMailQueue?: QueueState };
const state: QueueState = (store.__tentaclesMailQueue ??= {
  started: false, running: false, revived: false, lastPrune: 0, timer: null, transportKey: '', transport: null,
});

type Transport = { sendMail: (options: Record<string, unknown>) => Promise<unknown> };

async function cachedTransport(): Promise<Transport> {
  const key = [
    process.env.SMTP_HOST ?? '', process.env.SMTP_PORT ?? '', process.env.SMTP_SECURE ?? '',
    process.env.SMTP_USER ?? '', process.env.SMTP_FROM ?? '',
  ].join('|');
  if (state.transport && state.transportKey === key) return state.transport as Transport;
  // nodemailer грузится лениво, чтобы не тянуть его в сборку клиента.
  const nodemailer = await import('nodemailer');
  const port = Number(process.env.SMTP_PORT || 587);
  state.transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === '1' || port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 8_000,
    socketTimeout: 20_000,
  });
  state.transportKey = key;
  return state.transport as Transport;
}

/** Ставит письмо в очередь. Никогда не бросает исключение — сбой почты не должен ломать запрос. */
export async function enqueueMail(
  type: MailType,
  to: string,
  subject: string,
  html: string,
  text: string,
  options: { profileId?: string | null } = {},
): Promise<void> {
  try {
    await ensureSchema();
    await db.insert(emailQueue).values({
      type,
      to: to.slice(0, 254),
      subject: subject.slice(0, 254),
      html,
      text,
      profileId: options.profileId ?? null,
      status: 'queued',
      attempts: 0,
      nextAttemptAt: new Date(),
    });
  } catch (error) {
    console.error('Mail enqueue failed:', sanitizeError(error));
    return;
  }
  startMailQueue();
  void tick();
}

/** Раз в процесс поднимаем failed-письма — после починки SMTP они уйдут при перезапуске. */
async function reviveFailed() {
  if (state.revived) return;
  state.revived = true;
  await db.update(emailQueue)
    .set({ status: 'queued', attempts: 0, nextAttemptAt: new Date() })
    .where(eq(emailQueue.status, 'failed'));
}

async function deliver(row: typeof emailQueue.$inferSelect) {
  const attempts = row.attempts + 1;
  try {
    if (!smtpConfigured()) throw new Error(NOT_CONFIGURED);
    await (await cachedTransport()).sendMail({
      from: { name: 'ТЕНТАКЛИ', address: process.env.SMTP_FROM || process.env.SMTP_USER },
      to: row.to,
      subject: row.subject,
      html: row.html,
      text: row.text,
    });
    await db.update(emailQueue).set({ status: 'sent', attempts, sentAt: new Date(), lastError: null })
      .where(eq(emailQueue.id, row.id));
  } catch (error) {
    const message = sanitizeError(error);
    const failed = attempts >= MAX_ATTEMPTS;
    await db.update(emailQueue).set({
      status: failed ? 'failed' : 'queued',
      attempts,
      lastError: message,
      nextAttemptAt: new Date(Date.now() + (failed ? 0 : RETRY_DELAYS_MS[Math.min(attempts - 1, RETRY_DELAYS_MS.length - 1)])),
    }).where(eq(emailQueue.id, row.id));
    // Только текст ошибки, без конфигурации и без пароля.
    console.error(`Mail delivery failed (${attempts}/${MAX_ATTEMPTS}, ${row.type}):`, message);
  }
}

async function pruneOld() {
  const now = Date.now();
  if (now - state.lastPrune < PRUNE_EVERY_MS) return;
  state.lastPrune = now;
  await db.delete(emailQueue).where(lt(emailQueue.createdAt, new Date(now - KEEP_DAYS * 86_400_000)));
}

async function tick() {
  if (state.running) return;
  state.running = true;
  try {
    await ensureSchema();
    await reviveFailed();
    const sentLastHour = await db.select({ n: count() }).from(emailQueue)
      .where(and(eq(emailQueue.status, 'sent'), gt(emailQueue.sentAt, new Date(Date.now() - 3_600_000))));
    const free = RATE_LIMIT_PER_HOUR - (sentLastHour[0]?.n ?? 0);
    if (free <= 0) return; // лимит исчерпан — письма ждут следующего часа
    const rows = await db.select().from(emailQueue)
      .where(and(eq(emailQueue.status, 'queued'), lte(emailQueue.nextAttemptAt, new Date())))
      .orderBy(asc(emailQueue.createdAt))
      .limit(Math.min(BATCH_SIZE, free));
    for (const row of rows) await deliver(row);
    await pruneOld();
  } catch (error) {
    console.error('Mail queue tick failed:', sanitizeError(error));
  } finally {
    state.running = false;
  }
}

/** Запускает воркер очереди (идемпотентно). Вызывается при старте сервера и при постановке письма. */
export function startMailQueue() {
  if (state.started) return;
  state.started = true;
  void tick().catch(() => { /* ошибки уже залогированы в tick */ });
  state.timer = setInterval(() => { void tick(); }, TICK_MS);
  // Не мешаем процессу завершиться самому.
  if (typeof state.timer.unref === 'function') state.timer.unref();
}

/* ---------------- журнал для личного кабинета ---------------- */

function toEntry(row: typeof emailQueue.$inferSelect): MailLogEntry {
  return {
    id: row.id,
    type: row.type,
    to: row.to,
    subject: row.subject,
    status: row.status as MailStatus,
    attempts: row.attempts,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
  };
}

/** Последние письма конкретного пользователя (для кабинета). */
export async function listMailLog(profileId: string, limit = 10): Promise<MailLogEntry[]> {
  await ensureSchema();
  const rows = await db.select().from(emailQueue)
    .where(eq(emailQueue.profileId, profileId))
    .orderBy(desc(emailQueue.createdAt))
    .limit(limit);
  return rows.map(toEntry);
}

/** Повторная отправка неудавшегося письма (только своё). */
export async function retryMail(profileId: string, mailId: string): Promise<MailLogEntry> {
  await ensureSchema();
  const [row] = await db.select().from(emailQueue)
    .where(and(eq(emailQueue.id, mailId), eq(emailQueue.profileId, profileId)));
  if (!row) throw new Error('Письмо не найдено.');
  if (row.status === 'sent') return toEntry(row);
  const [updated] = await db.update(emailQueue)
    .set({ status: 'queued', attempts: 0, nextAttemptAt: new Date() })
    .where(eq(emailQueue.id, mailId))
    .returning();
  startMailQueue();
  void tick();
  return toEntry(updated);
}
