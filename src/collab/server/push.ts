import { createPrivateKey, generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { pushSubscriptions } from '@/db/schema';
import { ApiError, hash } from './http';
import { serverOpen, serverSeal } from './secrets';
import { getSetting, setSetting } from './settings';
import { publicUrl } from './system';

/**
 * Push без содержимого. Тело запроса пустое, поэтому сервис Google, Mozilla, Microsoft или Apple узнаёт только то,
 * что этому браузеру пришёл сигнал. Кто, где и что написал, видно лишь после входа в программу.
 */
const KEY = 'push_key';
interface Keys { publicKey: string; jwk: JsonWebKey }
let pending: Promise<Keys> | null = null;

async function loadKeys(): Promise<Keys> {
  const saved = serverOpen('push', await getSetting(KEY));
  if (saved) return JSON.parse(saved) as Keys;
  const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }) as JsonWebKey;
  const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]).toString('base64url');
  const made = { publicKey, jwk };
  await setSetting(KEY, serverSeal('push', JSON.stringify(made)));
  return made;
}
const keys = () => (pending ??= loadKeys().catch((e: unknown) => { pending = null; throw e; }));

const HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)$/;
/** Сервер обращается только к известным сервисам push: иначе через подписку можно было бы стучаться в домашнюю сеть. */
function checkEndpoint(value: string) {
  const test = process.env.PUSH_TEST_URL;
  if (test && value.startsWith(test)) return;
  let url: URL | null = null;
  try { url = new URL(value); } catch { /* ниже */ }
  if (!url || url.protocol !== 'https:' || url.port || url.username || !HOSTS.test(url.hostname)) throw new ApiError(400, 'Этот браузер использует неизвестный сервис уведомлений.');
}

export async function pushState(deviceId: string) {
  const [row] = await db.select({ id: pushSubscriptions.endpointHash }).from(pushSubscriptions).where(eq(pushSubscriptions.deviceId, deviceId)).limit(1);
  return { publicKey: (await keys()).publicKey, on: Boolean(row) };
}
export async function subscribePush(profileId: string, deviceId: string, endpoint: string) {
  checkEndpoint(endpoint);
  const row = { endpointHash: hash(endpoint), profileId, deviceId, endpoint: serverSeal('push', endpoint) };
  await db.transaction(async (tx) => {
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.deviceId, deviceId));
    // Тот же браузер мог раньше принадлежать другому аккаунту: сигналы теперь идут новому.
    await tx.insert(pushSubscriptions).values(row).onConflictDoUpdate({ target: pushSubscriptions.endpointHash, set: { profileId, deviceId, endpoint: row.endpoint } });
  });
  return { on: true };
}
export async function unsubscribePush(profileId: string, deviceId: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.deviceId, deviceId), eq(pushSubscriptions.profileId, profileId)));
  return { on: false };
}

const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
async function send(endpoint: string) {
  const { jwk, publicKey } = await keys(), base = await publicUrl().catch(() => null);
  const head = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: base?.startsWith('https://') ? base : 'https://github.com/joker0101/Roadmap-tentacles' })}`;
  const token = `${head}.${sign('sha256', Buffer.from(head), { key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  const res = await fetch(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { Authorization: `vapid t=${token}, k=${publicKey}`, TTL: '86400', Urgency: 'normal', Topic: 'mention' } });
  await res.body?.cancel();
  return res.status;
}

const last = new Map<string, number>();
/** Сигнал «вас упомянули» на все устройства, где человек включил уведомления. Не чаще раза в 30 секунд. */
export async function pushMention(profileIds: string[]) {
  const now = Date.now(), ids = profileIds.filter((id) => now - (last.get(id) ?? 0) > 30_000);
  if (!ids.length) return;
  const rows = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.profileId, ids));
  for (const r of rows) last.set(r.profileId, now);
  await Promise.all(rows.map(async (r) => {
    const endpoint = serverOpen('push', r.endpoint);
    try {
      const status = endpoint ? await send(endpoint) : 410;
      // Браузер отписался, или ключ сервера сменился: такая подписка больше не сработает.
      if ([400, 401, 403, 404, 410].includes(status)) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpointHash, r.endpointHash));
      else if (status >= 300) console.error('Push failed: HTTP', status);
    } catch (e) { console.error('Push failed:', e instanceof Error ? e.message : 'network'); }
  }));
}
