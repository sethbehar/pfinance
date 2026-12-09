import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { getDb, redact } from "../lib/db/client";
import { runMigrations } from "../lib/db/migrate";
import { commitPositionsImport, commitTransactionsImport } from "../lib/services/imports";

/** Imports ./samples/positions.csv as the baseline, then ./samples/transactions.csv. Idempotent. */
async function main() {
  const dir = path.resolve(process.cwd(), "samples");
  const pos = path.join(dir, "positions.csv");
  const tx = path.join(dir, "transactions.csv");
  if (!existsSync(pos) || !existsSync(tx)) throw new Error("Put positions.csv and transactions.csv in ./samples first.");
  const db = getDb();
  await runMigrations(db);
  const { sql } = await import("drizzle-orm");
  const existing = await db.execute(sql`SELECT count(*)::int AS n FROM baselines WHERE active`);
  const n = ((existing as unknown as { rows: { n: number }[] }).rows ?? [])[0]?.n ?? 0;
  if (n === 0) {
    const r = await commitPositionsImport(db, readFileSync(pos, "utf8"), "positions.csv", { asBaseline: true });
    console.log(`Baseline imported (import #${r.importId}).`);
  } else console.log("A baseline already exists; skipping positions.csv.");
  const t = await commitTransactionsImport(db, readFileSync(tx, "utf8"), "transactions.csv");
  const c = t.preview.counts;
  console.log(`Transactions: ${t.inserted} inserted (${c.new} new for the tracked account, ${c.lotHistoryNew} lot-history rows), ${c.duplicate} duplicates skipped, ${c.skippedOtherAccount} skipped (other account).`);
  process.exit(0);
}
main().catch((e) => {
  console.error("Seeding failed:", redact(String(e?.message ?? e)));
  process.exit(1);
});
