import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import path from "node:path";
import * as schema from "@/lib/db/schema";
import { runMigrations } from "@/lib/db/migrate";
import type { DB } from "@/lib/db/types";
import { sql } from "drizzle-orm";

/** Fresh in-memory Postgres with the real migrations applied; `tracked` sets the tracked account. */
export async function freshDb(tracked: string | null = "...1111"): Promise<DB> {
  const client = new PGlite();
  const db = drizzle({ client, schema }) as unknown as DB;
  await runMigrations(db, path.resolve(import.meta.dirname, "../drizzle"));
  if (tracked) await db.execute(sql`UPDATE settings SET tracked_account_number = ${tracked} WHERE id = 1`);
  return db;
}
