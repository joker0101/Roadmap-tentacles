import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/** Секрет сервера: APP_SECRET из .env.docker. В базе и в дампе его нет. */
const material = () => process.env.APP_SECRET || process.env.REALTIME_SECRET || process.env.WORKSPACE_SETUP_CODE || process.env.DATABASE_URL || 'tentacles-local';
const keyFor = (use: string) => createHash('sha256').update(`tentacles-${use}:${material()}`).digest();
const PREFIX = 'srv:';

export const isServerSealed = (value: string | null | undefined): value is string => Boolean(value?.startsWith(PREFIX));
export function serverSeal(use: string, value: string) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', keyFor(use), iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
export function serverOpen(use: string, stored: string | null | undefined): string | null {
  if (!isServerSealed(stored)) return null;
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
    const decipher = createDecipheriv('aes-256-gcm', keyFor(use), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch { return null; }
}
