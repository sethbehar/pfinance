import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { BadRequest, decimalStr, handle, readJson, str } from "@/lib/server/api";
import { recalculate } from "@/lib/services/recalc";

export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson<Record<string, unknown>>(req);
    const acct = str(b.trackedAccountNumber, "tracked account", 40);
    if (!/^[.\w-]+$/.test(acct)) throw new BadRequest("Invalid tracked account");
    const method = str(b.defaultCostMethod, "cost method");
    if (!["FIFO", "AVERAGE"].includes(method)) throw new BadRequest("Cost method must be FIFO or AVERAGE");
    const mode = str(b.engineMode, "mode");
    if (!["baseline", "replay"].includes(mode)) throw new BadRequest("Mode must be baseline or replay");
    const rf = decimalStr(b.riskFreeRate, "risk-free rate");
    const thr = decimalStr(b.concentrationThreshold, "concentration threshold");
    if (Number(rf) < 0 || Number(rf) > 0.5 || Number(thr) <= 0 || Number(thr) >= 1) throw new BadRequest("Rates must be fractions (e.g. 0.04, 0.10)");
    const db = getDb();
    await db.insert(s.settings).values({ id: 1 }).onConflictDoNothing();
    await db.update(s.settings).set({
      trackedAccountNumber: acct, defaultCostMethod: method, engineMode: mode, riskFreeRate: rf, concentrationThreshold: thr,
      sweepTicker: str(b.sweepTicker, "sweep ticker", 12).toUpperCase(), updatedAt: sql`now()`,
    }).where(eq(s.settings.id, 1));
    await recalculate(db);
  });
}
