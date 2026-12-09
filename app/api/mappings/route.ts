import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { ACTIONS, DEFAULT_TYPE_MAP } from "@/lib/engine/types";
import { BadRequest, handle, optStr, readJson, str } from "@/lib/server/api";
import { recalculate } from "@/lib/services/recalc";

/** Map a raw broker Type to a handler. Applies retroactively to stored rows. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson<{ rawType?: unknown; action?: unknown; note?: unknown }>(req);
    const rawType = str(b.rawType, "type", 40);
    const action = str(b.action, "action", 40);
    if (!(ACTIONS as readonly string[]).includes(action) || action === "UNCLASSIFIED") throw new BadRequest("Unknown action");
    const db = getDb();
    await db.insert(s.typeMappings).values({ rawType, normalizedAction: action, note: optStr(b.note, "note", 500) })
      .onConflictDoUpdate({ target: s.typeMappings.rawType, set: { normalizedAction: action, createdAt: sql`now()` } });
    await db.update(s.transactions).set({ normalizedAction: action }).where(eq(s.transactions.type, rawType));
    await recalculate(db);
  });
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const b = await readJson<{ rawType?: unknown }>(req);
    const rawType = str(b.rawType, "type", 40);
    const db = getDb();
    await db.delete(s.typeMappings).where(eq(s.typeMappings.rawType, rawType));
    await db.update(s.transactions).set({ normalizedAction: DEFAULT_TYPE_MAP[rawType] ?? "UNCLASSIFIED" }).where(eq(s.transactions.type, rawType));
    await recalculate(db);
  });
}
