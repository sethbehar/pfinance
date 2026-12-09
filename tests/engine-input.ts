import { Decimal } from "@/lib/money";
import { parseTransactionsCsv } from "@/lib/parsers/transactions";
import { parsePositionsCsv } from "@/lib/parsers/positions";
import { collectSecurities, lotHistoryAccounts, toEngineTxn } from "@/lib/engine/securities";
import { securityKeyFor } from "@/lib/engine/keys";
import type { Baseline, EngineInput } from "@/lib/engine/types";

/** Builds an engine input straight from export text (same filtering as the import service). */
export function engineInputFrom(txText: string, posText: string, tracked: string, mode: "baseline" | "replay", extra: Partial<EngineInput> = {}): EngineInput {
  const tx = parseTransactionsCsv(txText).rows;
  const pos = parsePositionsCsv(posText);
  const hist = lotHistoryAccounts(tx, tracked);
  const kept = tx.filter((t) => t.accountNumber === tracked || hist.has(t.accountNumber));
  const secs = collectSecurities(kept, pos.rows);
  const baseline: Baseline = {
    asOf: pos.asOf!,
    holdings: pos.rows.map((p) => ({
      securityKey: securityKeyFor(p)!, quantity: new Decimal(p.quantity),
      reportedCost: p.cost === null ? null : new Decimal(p.cost), accountingMethod: p.accountingMethod,
    })),
  };
  return {
    trackedAccount: tracked, defaultCostMethod: "FIFO", mode,
    txns: kept.map((t, i) => toEngineTxn(t, i + 1, { trackedAccount: tracked })),
    securities: Object.fromEntries(secs), baseline, ...extra,
  };
}
