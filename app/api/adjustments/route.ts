import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { BadRequest, decimalStr, handle, intId, isoDate, readJson, str } from "@/lib/server/api";
import { recalculate } from "@/lib/services/recalc";

/**
 * Manual entries (append-only audit trail):
 *  - split        { securityId, effectiveDate, ratio }               e.g. ratio "4" for 4-for-1
 *  - qty_adjust   { securityId, effectiveDate, quantity, cost?, openDate? }  corporate actions / missing history
 *  - lot_override { lotKey, openDate?, cost? }                      edit a lot's acquisition date and/or total cost
 */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson<Record<string, unknown>>(req);
    const kind = str(b.kind, "kind");
    const reason = str(b.reason, "reason", 1000);
    const db = getDb();
    let row: typeof s.adjustments.$inferInsert;
    if (kind === "split") {
      const ratio = decimalStr(b.ratio, "ratio");
      if (Number(ratio) <= 0) throw new BadRequest("Ratio must be positive");
      row = { kind, reason, securityId: intId(b.securityId, "security"), effectiveDate: isoDate(b.effectiveDate, "date"), payload: { ratio } };
    } else if (kind === "qty_adjust") {
      row = {
        kind, reason, securityId: intId(b.securityId, "security"), effectiveDate: isoDate(b.effectiveDate, "date"),
        payload: { quantity: decimalStr(b.quantity, "quantity"), cost: b.cost === "" || b.cost == null ? null : decimalStr(b.cost, "cost"), openDate: b.openDate ? isoDate(b.openDate, "open date") : null },
      };
    } else if (kind === "lot_override") {
      const lotKey = str(b.lotKey, "lot", 300);
      const payload: Record<string, string | null> = { lotKey };
      if (b.openDate !== undefined && b.openDate !== "") payload.openDate = isoDate(b.openDate, "open date");
      if (b.cost !== undefined && b.cost !== "") payload.cost = decimalStr(b.cost, "cost");
      if (!("openDate" in payload) && !("cost" in payload)) throw new BadRequest("Provide an acquisition date and/or a cost");
      const [lot] = await db.select({ securityId: s.lots.securityId }).from(s.lots).where(eq(s.lots.lotKey, lotKey));
      // an override for the same lot supersedes the previous one (kept in the trail, voided)
      const prev = await db.select().from(s.adjustments).where(eq(s.adjustments.kind, "lot_override"));
      for (const p of prev) if ((p.payload as { lotKey?: string }).lotKey === lotKey && !p.voidedAt) {
        const merged = { ...(p.payload as Record<string, string | null>), ...payload };
        Object.assign(payload, merged);
        await db.update(s.adjustments).set({ voidedAt: new Date(), voidReason: "superseded" }).where(eq(s.adjustments.id, p.id));
      }
      row = { kind, reason, securityId: lot?.securityId ?? null, payload };
    } else throw new BadRequest("Unknown adjustment kind");
    const [created] = await db.insert(s.adjustments).values(row).returning({ id: s.adjustments.id });
    await recalculate(db);
    return created;
  });
}
