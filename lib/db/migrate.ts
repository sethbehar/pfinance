import { readMigrationFiles } from "drizzle-orm/migrator";
import { sql } from "drizzle-orm";
import path from "node:path";
import type { DB } from "./types";

/**
 * Driver-agnostic migration runner (same journal format as drizzle-kit). Each migration
 * runs in its own transaction and is recorded in drizzle.__drizzle_migrations.
 */
export async function runMigrations(db: DB, folder = path.resolve(process.cwd(), "drizzle")): Promise<number> {
  const migrations = readMigrationFiles({ migrationsFolder: folder });
  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS drizzle`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`);
  const res = await db.execute(sql`SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1`);
  const rows = (res as unknown as { rows?: { created_at: string | number }[] }).rows ?? (res as unknown as { created_at: string | number }[]);
  const last = rows[0] ? Number(rows[0].created_at) : -1;
  let applied = 0;
  for (const m of migrations) {
    if (m.folderMillis <= last) continue;
    await db.transaction(async (tx) => {
      for (const stmt of m.sql) if (stmt.trim()) await tx.execute(sql.raw(stmt));
      await tx.execute(sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${m.hash}, ${m.folderMillis})`);
    });
    applied++;
  }
  await db.execute(sql`INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  // Optional first-run convenience: TRACKED_ACCOUNT in .env.local fills the setting only while it is still empty.
  const acct = process.env.TRACKED_ACCOUNT?.trim();
  if (acct && /^[.\w-]{1,40}$/.test(acct)) {
    await db.execute(sql`UPDATE settings SET tracked_account_number = ${acct} WHERE id = 1 AND tracked_account_number = ''`);
  }
  return applied;
}
