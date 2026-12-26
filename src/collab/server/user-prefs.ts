// 8.09 П5: личный фон пользователя поверх общего документа карты. Хранится отдельно от карты, видит только владелец.
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { userPrefs } from '@/db/schema';

export const PERSONAL_BACKGROUNDS = ['dots', 'grid', 'plain', 'blueprint', 'space', 'organic', 'circuit', 'paper', 'dark-plain'] as const;

const gradientSchema = z.object({ colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).min(2).max(4) }).nullable();
export const prefsSchema = z.object({ background: z.enum(PERSONAL_BACKGROUNDS).nullable(), gradient: gradientSchema.optional() });

export type PersonalPrefs = { background: string; gradient: { colors: string[] } | null } | null;

/** Личный фон или null (тогда действует фон карты). */
export async function getUserPrefs(profileId: string): Promise<PersonalPrefs> {
  const [row] = await db.select().from(userPrefs).where(eq(userPrefs.profileId, profileId)).limit(1);
  if (!row) return null;
  return { background: row.background, gradient: (row.gradient as { colors: string[] } | null) ?? null };
}

/** Сохранить личный фон; background = null сбрасывает его к фону карты. */
export async function saveUserPrefs(profileId: string, body: z.infer<typeof prefsSchema>): Promise<PersonalPrefs> {
  if (body.background === null) {
    await db.delete(userPrefs).where(eq(userPrefs.profileId, profileId));
    return null;
  }
  const gradient = body.gradient ?? null;
  await db.insert(userPrefs).values({ profileId, background: body.background, gradient, updatedAt: new Date() })
    .onConflictDoUpdate({ target: userPrefs.profileId, set: { background: body.background, gradient, updatedAt: new Date() } });
  return { background: body.background, gradient };
}
