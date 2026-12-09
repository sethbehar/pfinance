import { Decimal, ZERO } from "../money";
import { CASH_KEY } from "./keys";
import type { EngineOutput, EngineTxn } from "./types";

export interface SnapshotHolding {
  securityKey: string;
  quantity: Decimal;
  label: string; // ticker / description for display
  isPool?: boolean;
}

export interface ReconRow {
  securityKey: string;
  label: string;
  snapshotQty: Decimal;
  computedQty: Decimal;
  diff: Decimal; // snapshot − computed
  status: "match" | "mismatch";
  suggestion: string | null;
}

const SPLIT_RATIOS = ["2", "3", "4", "5", "10", "20", "1.5", "0.5", "0.25", "0.2", "0.1", "0.05"].map((r) => new Decimal(r));

/**
 * Compare a broker snapshot with computed positions (at the same date) and
 * suggest a likely cause for every mismatch. Quantities compared to 5 dp, cash to the cent.
 */
export function reconcile(snapshot: SnapshotHolding[], computed: EngineOutput, txnsInPeriod: EngineTxn[], labels: Map<string, string> = new Map()): ReconRow[] {
  const comp = new Map<string, Decimal>();
  for (const p of computed.positions) comp.set(p.securityKey, p.quantity);
  for (const [k, v] of computed.pools) comp.set(k, v);
  comp.set(CASH_KEY, computed.coreCash);
  const snap = new Map(snapshot.map((s) => [s.securityKey, s]));
  const keys = new Set([...comp.keys(), ...snap.keys()]);
  const rows: ReconRow[] = [];
  for (const key of keys) {
    const s = snap.get(key);
    const sq = s?.quantity ?? ZERO;
    const cq = comp.get(key) ?? ZERO;
    if (!s && cq.isZero()) continue;
    const cashLike = key === CASH_KEY || !!s?.isPool || computed.pools.has(key);
    const dp = cashLike ? 2 : 5;
    const match = sq.toDecimalPlaces(dp).eq(cq.toDecimalPlaces(dp));
    const diff = sq.minus(cq);
    rows.push({
      securityKey: key, label: s?.label ?? labels.get(key) ?? key, snapshotQty: sq, computedQty: cq, diff,
      status: match ? "match" : "mismatch",
      suggestion: match ? null : suggest(key, sq, cq, diff, cashLike, txnsInPeriod, snapshot, comp, labels),
    });
  }
  return rows.sort((a, b) => (a.status === b.status ? a.label.localeCompare(b.label) : a.status === "mismatch" ? -1 : 1));
}

function suggest(key: string, sq: Decimal, cq: Decimal, diff: Decimal, cashLike: boolean, txns: EngineTxn[], snapshot: SnapshotHolding[], comp: Map<string, Decimal>, labels: Map<string, string>): string {
  if (cashLike) return "Cash differs: a cash transaction (fee, interest, transfer) is probably missing from the exports, or a sweep move posted on a different date.";
  if (!sq.isZero() && !cq.isZero()) {
    const ratio = sq.div(cq);
    const r = SPLIT_RATIOS.find((x) => x.minus(ratio).abs().lt("0.0001"));
    if (r) return r.gt(1) ? `Quantity is ${r.toFixed()}× the computed amount — likely a ${r.toFixed()}-for-1 split (add a split adjustment).` : `Quantity is ${r.toFixed()}× — likely a reverse split (add a split adjustment).`;
  }
  const own = txns.filter((t) => t.securityKey === key && t.quantity);
  const single = own.find((t) => t.quantity!.abs().eq(diff.abs()));
  if (single) return diff.isPos()
    ? `Short by exactly one transaction's quantity (${single.tradeDate} ${single.rawType} ${single.quantity!.abs().toFixed()}): a sell may be duplicated or a buy is missing.`
    : `Over by exactly one transaction's quantity (${single.tradeDate} ${single.rawType}): a buy may be duplicated or a sell is missing.`;
  if (cq.isZero()) {
    // look for a computed security with no snapshot counterpart (rename / CUSIP change)
    const orphan = [...comp.entries()].find(([k, v]) => !v.isZero() && !snapshot.some((s) => s.securityKey === k) && v.eq(sq));
    if (orphan) return `The snapshot holds this but the ledger doesn't; ${labels.get(orphan[0]) ?? orphan[0]} has the same quantity — likely a ticker/CUSIP change (add an alias).`;
    return "Held in the snapshot but no transactions explain it: a buy, transfer-in or corporate action is missing.";
  }
  if (sq.isZero()) return "Computed position not in the snapshot: a sell, transfer-out, rename (alias) or corporate action is missing.";
  if (diff.abs().lt(1)) return "Small fractional difference: likely a dividend reinvestment or cash-in-lieu not in the export.";
  return "Quantities differ: a transaction is missing or duplicated, or a corporate action happened.";
}
