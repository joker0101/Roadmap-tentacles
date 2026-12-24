import { db } from "@/db";
import { ensureSchema } from "@/db/ensure-schema";
import { projects } from "@/db/schema";
import { sql } from "drizzle-orm";
import { startMailQueue } from "@/collab/server/mail-queue";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSchema();
    // Healthcheck дёргается каждые 8 секунд — это гарантирует, что воркер почтовой
    // очереди стартует сразу после перезапуска контейнера даже без трафика.
    startMailQueue();
    await db.select({ ok: sql`1` }).from(projects).limit(1);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
