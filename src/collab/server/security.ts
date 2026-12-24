import { appendFile, mkdir, open, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { auditLog, profiles } from '@/db/schema';

/* ---------------- защита от подбора паролей ----------------
 * После 5 неудачных попыток подряд для ключа (логин, код владельца, секретное слово)
 * вход блокируется на 15 минут. Счётчик хранится в памяти процесса (с TTL), поэтому
 * после перезапуска сервера он обнуляется. Ключ — логин, а не IP: за прокси/Funnel
 * IP-адрес клиента ненадёжен и мог бы блокировать всех пользователей сразу.
 */

export const LOCK_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60_000;

type Entry = { fails: number; windowStart: number; lockedUntil: number };
const guardState = globalThis as typeof globalThis & { __tentaclesLoginGuard?: Map<string, Entry> };
const guardMap = (guardState.__tentaclesLoginGuard ??= new Map<string, Entry>());

/** Сколько секунд осталось до снятия блокировки (0 — вход разрешён). */
export function lockSecondsLeft(keys: string[]): number {
  const now = Date.now();
  let left = 0;
  for (const key of keys) {
    const entry = guardMap.get(key);
    if (entry && entry.lockedUntil > now) left = Math.max(left, Math.ceil((entry.lockedUntil - now) / 1000));
  }
  return left;
}

export function registerFailure(keys: string[]) {
  const now = Date.now();
  if (guardMap.size > 5000) {
    for (const [key, entry] of guardMap) {
      if (entry.lockedUntil < now && entry.windowStart + LOCK_MS < now) guardMap.delete(key);
    }
  }
  for (const key of keys) {
    const entry = guardMap.get(key);
    if (!entry || entry.windowStart + LOCK_MS < now) {
      guardMap.set(key, { fails: 1, windowStart: now, lockedUntil: 0 });
      continue;
    }
    entry.fails += 1;
    if (entry.fails >= LOCK_ATTEMPTS) {
      entry.lockedUntil = now + LOCK_MS;
      entry.fails = 0;
      entry.windowStart = now;
    }
  }
}

export function clearFailures(keys: string[]) {
  for (const key of keys) guardMap.delete(key);
}

export function lockedError(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return { status: 429, message: `Вход временно заблокирован после 5 неудачных попыток. Попробуйте через ${minutes} мин.` };
}

/* ---------------- журнал безопасности ----------------
 * Файл data/logs/security.log (JSON Lines). Пароли и коды в журнал не пишутся.
 */

export type SecurityType =
  | 'login_ok' | 'login_fail' | 'login_blocked'
  | 'owner_login_ok' | 'owner_login_fail' | 'owner_login_blocked'
  | 'recover_ok' | 'recover_fail'
  | 'settings_changed' | 'access_denied'
  | 'backup_run' | 'backup_restore';

export interface SecurityEvent {
  at: string;
  type: SecurityType | string;
  profileId?: string | null;
  login?: string | null;
  ip?: string | null;
  device?: string | null;
  detail?: string | null;
  /** Кто сделал: сам пользователь, владелец сервера или сервер. */
  actor?: 'user' | 'owner' | 'server';
  ticketId?: string | null;
}

const LOG_DIR = process.env.SECURITY_LOG_DIR?.trim() || join(process.cwd(), 'data', 'logs');
export const SECURITY_LOG_FILE = join(LOG_DIR, 'security.log');

/** IP и краткое описание устройства из заголовков запроса (для журнала). */
export function requestMeta(req?: Request): { ip: string; device: string } {
  if (!req) return { ip: 'server', device: '' };
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || req.headers.get('x-real-ip')?.trim()
    || 'local';
  return { ip: ip.slice(0, 64), device: shortDevice(req.headers.get('user-agent') || '') };
}

function shortDevice(ua: string): string {
  if (!ua) return 'неизвестно';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Браузер';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser}, ${os}` : browser;
}

export async function logSecurity(event: Omit<SecurityEvent, 'at'>) {
  const record: SecurityEvent = {
    at: new Date().toISOString(),
    type: event.type,
    profileId: event.profileId ?? null,
    login: event.login ?? null,
    ip: event.ip ?? null,
    device: event.device ?? null,
    detail: event.detail ? event.detail.slice(0, 240) : null,
  };
  try {
    await mkdir(LOG_DIR, { recursive: true });
    await appendFile(SECURITY_LOG_FILE, `${JSON.stringify(record)}\n`, 'utf8');
  } catch (error) {
    console.warn('Security log write failed:', error instanceof Error ? error.message : error);
  }
  // Второй экземпляр — неудаляемая таблица. Посторонние попытки входа в неё не пишем: ими журнал можно засорить.
  if (event.profileId && !['access_denied', 'login_fail', 'login_blocked'].includes(event.type)) {
    await db.insert(auditLog).values({
      profileId: event.profileId, actor: event.actor ?? 'user', type: event.type.slice(0, 40), detail: event.detail ?? '',
      ip: event.ip ?? null, device: event.device?.slice(0, 120) ?? null, ticketId: event.ticketId ?? null,
    }).catch((error: unknown) => console.error('Audit log write failed:', error instanceof Error ? error.message : error));
  }
}
/** Неудаляемый журнал: владелец видит всё, остальные — только своё. */
export async function readAudit(profileId: string, all: boolean) {
  const rows = await db.select({ e: auditLog, login: profiles.login, name: profiles.name }).from(auditLog).innerJoin(profiles, eq(profiles.id, auditLog.profileId))
    .where(all ? undefined : eq(auditLog.profileId, profileId)).orderBy(desc(auditLog.at)).limit(300);
  return rows.map(({ e, login, name }) => ({ id: e.id, at: e.at.toISOString(), actor: e.actor, type: e.type, detail: e.detail, ip: e.ip, device: e.device, login: login ?? name }));
}

/** Последние события (новые сверху). Читаем только хвост файла, чтобы он не рос в память. */
export async function readSecurityEvents(filter: (e: SecurityEvent) => boolean, limit = 50): Promise<SecurityEvent[]> {
  let text = '';
  try {
    const { size } = await stat(SECURITY_LOG_FILE);
    const start = Math.max(0, size - 2 * 1024 * 1024);
    const handle = await open(SECURITY_LOG_FILE, 'r');
    try {
      const buffer = Buffer.alloc(size - start);
      await handle.read(buffer, 0, buffer.length, start);
      text = buffer.toString('utf8');
    } finally {
      await handle.close();
    }
  } catch {
    return [];
  }
  const lines = text.split('\n');
  if (lines.length > 0 && text.length > 0 && !text.startsWith('{')) lines.shift();
  const result: SecurityEvent[] = [];
  for (let i = lines.length - 1; i >= 0 && result.length < limit; i -= 1) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const event = JSON.parse(line) as SecurityEvent;
      if (filter(event)) result.push(event);
    } catch { /* повреждённая строка — пропускаем */ }
  }
  return result;
}
