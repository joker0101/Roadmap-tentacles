import ip3country from 'ip3country';
import { and, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import { db } from '@/db';
import { actionTokens, notices } from '@/db/schema';
import { deviceLabel } from '../device';
import { ApiError, hash, token, tokenValid } from './http';
import { requestMeta } from './security';

/* ---------- откуда вошли ---------- */

const LOCAL = /^(local|server|::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|fe80:|f[cd])/i;
let ready = false;
/** Страна по IP. Таблица лежит внутри программы, адрес никуда не отправляется. */
export function regionOf(address: string): string {
  const ip = address.replace(/^::ffff:/i, '');
  if (LOCAL.test(ip)) return 'локальная сеть';
  try {
    if (!ready) { ip3country.init(); ready = true; }
    const code = /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip3country.lookupStr(ip) : null;
    return code ? new Intl.DisplayNames(['ru'], { type: 'region' }).of(code) ?? code : 'не определён';
  } catch { return 'не определён'; }
}
/** Описание входа для писем и уведомлений: устройство, браузер, IP, регион, время. */
export function origin(req: Request) {
  const { ip } = requestMeta(req);
  return {
    ip, region: regionOf(ip), device: deviceLabel(req.headers.get('user-agent') ?? ''),
    when: `${new Date().toLocaleString('ru-RU', { timeZone: 'Asia/Krasnoyarsk', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (Красноярск)`,
  };
}

/* ---------- уведомления внутри программы ---------- */

export async function addNotice(profileId: string, kind: string, title: string, text: string, refId?: string) {
  await db.insert(notices).values({ profileId, kind, title: title.slice(0, 160), text, refId: refId ?? null })
    .catch((error: unknown) => console.error('Notice failed:', error));
}
export async function listNotices(profileId: string) {
  const rows = await db.select().from(notices).where(and(eq(notices.profileId, profileId), gt(notices.createdAt, new Date(Date.now() - 30 * 86_400_000))))
    .orderBy(desc(notices.createdAt)).limit(30);
  return rows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, text: n.text, refId: n.refId, createdAt: n.createdAt.toISOString(), read: Boolean(n.readAt) }));
}
export async function readNotice(profileId: string, id: string) {
  await db.update(notices).set({ readAt: new Date() }).where(and(eq(notices.id, id), eq(notices.profileId, profileId), isNull(notices.readAt)));
  return { ok: true };
}

/* ---------- одноразовые ссылки из писем ---------- */

export async function issueAction(kind: string, profileId: string, ttlMs: number, extra: { refId?: string; data?: string } = {}) {
  await db.delete(actionTokens).where(lt(actionTokens.expiresAt, new Date()));
  const secret = token();
  await db.insert(actionTokens).values({ tokenHash: hash(secret), kind, profileId, refId: extra.refId ?? null, data: extra.data ?? null, expiresAt: new Date(Date.now() + ttlMs) });
  return secret;
}
export async function takeAction(kind: string, secret: string) {
  const [row] = tokenValid(secret) ? await db.delete(actionTokens).where(and(eq(actionTokens.tokenHash, hash(secret)), eq(actionTokens.kind, kind), gt(actionTokens.expiresAt, new Date()))).returning() : [];
  if (!row) throw new ApiError(404, 'Ссылка уже использована или истекла.');
  return row;
}
