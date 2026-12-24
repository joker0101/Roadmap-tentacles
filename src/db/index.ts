import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

function createPool() {
  const created = new Pool({
    connectionString: databaseUrl,
  });
  // Без обработчика ошибка простаивающего соединения (например, при восстановлении базы из бэкапа)
  // уронит процесс. С обработчиком пул просто создаст соединение заново.
  created.on("error", (error) => {
    console.warn("PostgreSQL: соединение прервано, будет создано заново:", error.message);
  });
  return created;
}

export const pool = globalForDb.__arenaNextJsPostgresqlPool ?? createPool();

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);
