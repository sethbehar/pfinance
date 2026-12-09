import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { BadRequest, handle, intId, optStr, readJson, str } from "@/lib/server/api";
import { recalculate } from "@/lib/services/recalc";

/** Map an old identity (TICKER:OLD, CUSIP:OLD, DESC:...) onto an existing security (renames, CUSIP changes). */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson<{ aliasKey?: unknown; securityId?: unknown; note?: unknown }>(req);
    const aliasKey = str(b.aliasKey, "alias", 200).toUpperCase();
    if (!/^(TICKER|CUSIP|DESC):.+/.test(aliasKey)) throw new BadRequest("Alias must start with TICKER:, CUSIP: or DESC:");
    const securityId = intId(b.securityId, "security");
    const db = getDb();
    const [target] = await db.select().from(s.securities).where(eq(s.securities.id, securityId));
    if (!target) throw new BadRequest("Unknown security");
    if (target.key === aliasKey) throw new BadRequest("Alias points to itself");
    await db.insert(s.securityAliases).values({ aliasKey, securityId, note: optStr(b.note, "note", 500) })
      .onConflictDoUpdate({ target: s.securityAliases.aliasKey, set: { securityId } });
    await recalculate(db);
  });
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const b = await readJson<{ id?: unknown }>(req);
    const db = getDb();
    await db.delete(s.securityAliases).where(eq(s.securityAliases.id, intId(b.id)));
    await recalculate(db);
  });
}
