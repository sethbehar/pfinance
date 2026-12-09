import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { handle, intId, readJson, str } from "@/lib/server/api";
import { recalculate } from "@/lib/services/recalc";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = intId((await ctx.params).id);
    const b = await readJson<{ reason?: unknown }>(req);
    const db = getDb();
    await db.update(s.adjustments).set({ voidedAt: new Date(), voidReason: str(b.reason, "reason", 500) }).where(and(eq(s.adjustments.id, id), isNull(s.adjustments.voidedAt)));
    await recalculate(db);
  });
}
