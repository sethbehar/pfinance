import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";
import type { DB } from "./types";

/**
 * Neon over WebSockets (supports interactive transactions, needed for atomic imports).
 * The connection string is read from DATABASE_URL and never logged.
 */
let _db: DB | null = null;

export class MissingDatabaseUrlError extends Error {
  constructor() {
    super("DATABASE_URL is not set. Copy .env.example to .env.local and add your Neon connection string.");
  }
}

export function getDb(): DB {
  if (_db) return _db;
  const url = process.env.DATABASE_URL;
  if (!url) throw new MissingDatabaseUrlError();
  const pool = new Pool({ connectionString: url, max: 5 });
  // Never let driver errors echo the connection string.
  pool.on("error", (e: Error) => console.error("[db] pool error:", redact(e.message)));
  _db = drizzle({ client: pool, schema }) as unknown as DB;
  return _db;
}

export function redact(s: string): string {
  return s.replace(/postgres(ql)?:\/\/[^\s"']+/gi, "postgresql://***");
}
