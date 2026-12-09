import { cache } from "react";
import { getDb, MissingDatabaseUrlError, redact } from "../db/client";
import { getDashboard, type DashboardResult } from "../services/dashboard";

export type Loaded<T> = { ok: true; data: T } | { ok: false; kind: "no_db" | "db_error"; message: string };

export async function safe<T>(f: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await f() };
  } catch (e) {
    if (e instanceof MissingDatabaseUrlError) return { ok: false, kind: "no_db", message: e.message };
    const msg = redact(String((e as Error)?.message ?? e));
    console.error("[data]", msg);
    const hint = /relation .* does not exist/i.test(msg) ? " — run `npm run db:migrate`." : "";
    return { ok: false, kind: "db_error", message: msg + hint };
  }
}

/** One dashboard computation per request, shared by layout + page. */
export const loadDashboard = cache(async (): Promise<Loaded<DashboardResult>> => safe(() => getDashboard(getDb())));
