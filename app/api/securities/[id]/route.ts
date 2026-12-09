import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { BadRequest, handle, intId, optStr, readJson } from "@/lib/server/api";
import { recalculate } from "@/lib/services/recalc";

/** Per-security overrides: cost method (FIFO/AVERAGE/default) and Yahoo symbol. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = intId((await ctx.params).id);
    const b = await readJson<{ costMethod?: unknown; yahooSymbol?: unknown }>(req);
    const set: Partial<typeof s.securities.$inferInsert> = { updatedAt: new Date() };
    if (b.costMethod !== undefined) {
      const m = optStr(b.costMethod, "cost method");
      if (m !== null && !["FIFO", "AVERAGE"].includes(m)) throw new BadRequest("Cost method must be FIFO, AVERAGE or empty");
      set.costMethod = m;
    }
    if (b.yahooSymbol !== undefined) {
      const y = optStr(b.yahooSymbol, "Yahoo symbol", 30);
      if (y !== null && !/^[A-Za-z0-9.\-^=]+$/.test(y)) throw new BadRequest("Invalid symbol");
      set.yahooSymbol = y?.toUpperCase() ?? null;
    }
    const db = getDb();
    await db.update(s.securities).set(set).where(eq(s.securities.id, id));
    if (b.yahooSymbol !== undefined) await db.execute(sql`DELETE FROM prices WHERE security_id = ${id}`);
    await recalculate(db);
  });
}
