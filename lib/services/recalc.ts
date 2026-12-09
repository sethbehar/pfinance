import { computePortfolio } from "../engine/portfolio";
import * as s from "../db/schema";
import type { DB } from "../db/types";
import type { EngineOutput } from "../engine/types";
import { loadEngineState, type LoadedState } from "./load";

const six = (d: { toFixed: (n: number) => string } | null) => (d === null ? null : d.toFixed(6));

/** Deterministically rebuild lots, closures and current positions from the DB. */
export async function recalculate(db: DB): Promise<{ state: LoadedState; out: EngineOutput }> {
  const state = await loadEngineState(db);
  const out = computePortfolio(state.input);
  const idOf = (key: string) => {
    const r = state.secByKey.get(key);
    if (!r) throw new Error(`Security ${key} missing from securities table`);
    return r.id;
  };
  await db.transaction(async (tx) => {
    await tx.delete(s.lotClosures);
    await tx.delete(s.lots);
    await tx.delete(s.positionsCurrent);
    const lotRows = out.openLots.map((l) => ({
      lotKey: l.key, securityId: idOf(l.securityKey), openDate: l.openDate, openDateAssumed: l.openDateAssumed,
      qtyOpened: l.qtyOpened.toFixed(8), qtyOpen: l.qty.toFixed(8), closedQty: l.qtyOpened.minus(l.qty).toFixed(8),
      costOpened: six(l.costOpened), costOpen: six(l.cost), basisSource: l.basisSource, costEstimated: l.costEstimated,
      costUnknown: l.cost === null, openingTxnId: typeof l.openingTxnId === "number" ? l.openingTxnId : null, provenance: l.provenance,
    }));
    for (let i = 0; i < lotRows.length; i += 500) await tx.insert(s.lots).values(lotRows.slice(i, i + 500));
    const closureRows = out.closures.map((c) => ({
      lotKey: c.lotKey, securityId: idOf(c.securityKey), closeTxnId: typeof c.closeTxnId === "number" ? c.closeTxnId : null,
      closeDate: c.closeDate, kind: c.kind, qty: c.qty.toFixed(8), proceeds: c.proceeds.toFixed(6), cost: six(c.cost), gain: six(c.gain),
      term: c.term, termAssumed: c.termAssumed, costEstimated: c.costEstimated, costUnknown: c.cost === null,
      washSale: c.washSale, washTxnIds: c.washTxnIds,
    }));
    for (let i = 0; i < closureRows.length; i += 500) await tx.insert(s.lotClosures).values(closureRows.slice(i, i + 500));
    const posRows = [
      ...out.positions.map((p) => ({ securityId: idOf(p.securityKey), quantity: p.quantity.toFixed(8), costBasis: six(p.costBasis), costComplete: p.costComplete, lotsCount: p.lots.length, firstOpenDate: p.firstOpenDate })),
      ...[...out.pools].map(([k, v]) => ({ securityId: idOf(k), quantity: v.toFixed(8), costBasis: v.toFixed(6), costComplete: true, lotsCount: 0, firstOpenDate: null })),
    ];
    if (posRows.length) await tx.insert(s.positionsCurrent).values(posRows);
    await tx.insert(s.calcRuns).values({
      mode: state.input.mode, asOf: out.asOf, coreCash: out.coreCash.toFixed(2),
      warnings: out.warnings.map((w) => ({ ...w, txnId: w.txnId ?? null })),
      reconciliation: out.baselineDiffs.map((d) => ({ securityKey: d.securityKey, replayQty: d.replayQty.toFixed(), baselineQty: d.baselineQty.toFixed(), replayCost: d.replayCost?.toFixed(2) ?? null, baselineCost: d.baselineCost?.toFixed(2) ?? null, resolution: d.resolution })),
    });
  });
  return { state, out };
}
