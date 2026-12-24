import { join } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db } from '@/db';

const instance = globalThis as typeof globalThis & { __tentaclesSchema?: Promise<void> };

export function ensureSchema() {
  // Compose uses the dedicated migrate service. The managed, single-process
  // preview and standalone development can also start on an empty database.
  if (process.env.TENTACLES_SCHEMA_MODE === 'external') return Promise.resolve();
  instance.__tentaclesSchema ??= migrate(db, { migrationsFolder: join(process.cwd(), 'drizzle') }).catch((error: unknown) => {
    instance.__tentaclesSchema = undefined;
    throw error;
  });
  return instance.__tentaclesSchema;
}
