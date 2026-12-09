import { describe, expect, it } from "vitest";
import { computePortfolio } from "@/lib/engine/portfolio";
import { reconcile } from "@/lib/engine/reconcile";
import { Decimal } from "@/lib/money";
import type { Action, EngineInput, EngineTxn } from "@/lib/engine/types";

let n = 0;
const T = (date: string, action: Action, key: string | null, qty: string | null, amount: string | null, extra: Partial<EngineTxn> = {}): EngineTxn => ({
  id: ++n, account: "A", scope: "portfolio", securityKey: key, tradeDate: date, rawType: action, action,
  quantity: qty === null ? null : new Decimal(qty), price: null, amount: amount === null ? null : new Decimal(amount),
  taxWithheld: null, description: "", fileSeq: n, uid: `u${n}`, ...extra,
});
const run = (txns: EngineTxn[], extra: Partial<EngineInput> = {}) =>
  computePortfolio({ trackedAccount: "A", defaultCostMethod: "FIFO", mode: "replay", txns, securities: {}, ...extra });

const buys = () => [
  T("2024-01-10", "BUY", "X", "10", "-1000"), // $100
  T("2025-06-01", "BUY", "X", "10", "-2000"), // $200
];

describe("FIFO vs average cost", () => {
  it("FIFO relieves the oldest lot first, with long/short term per lot", () => {
    const out = run([...buys(), T("2025-09-01", "SELL", "X", "-15", "4500")]);
    expect(out.closures.map((c) => [c.qty.toFixed(), c.cost!.toFixed(2), c.gain!.toFixed(2), c.term])).toEqual([
      ["10", "1000.00", "2000.00", "long"],
      ["5", "1000.00", "500.00", "short"],
    ]);
    expect(out.positions[0].quantity.toFixed()).toBe("5");
    expect(out.positions[0].costBasis!.toFixed(2)).toBe("1000.00");
  });
  it("average cost uses the pooled per-share cost", () => {
    const out = run([...buys(), T("2025-09-01", "SELL", "X", "-15", "4500")], { securities: { X: { key: "X", costMethod: "AVERAGE" } } });
    const cost = out.closures.reduce((a, c) => a.plus(c.cost!), new Decimal(0));
    expect(cost.toFixed(2)).toBe("2250.00"); // 15 × $150
    expect(out.positions[0].costBasis!.toFixed(2)).toBe("750.00"); // 5 × $150
  });
  it("proceeds allocated across lots sum exactly to the sale amount", () => {
    const out = run([T("2025-01-01", "BUY", "X", "1", "-1"), T("2025-01-02", "BUY", "X", "1", "-1"), T("2025-01-03", "BUY", "X", "1", "-1"), T("2025-02-01", "SELL", "X", "-3", "100")]);
    expect(out.closures.reduce((a, c) => a.plus(c.proceeds), new Decimal(0)).toFixed()).toBe("100");
  });
});

describe("options", () => {
  const K = "OPT:ACME270319C00050000";
  const sto = T("2026-12-09", "SELL", K, "-1", "120.00", { description: "CALL ACME 03/19/27 50 OPEN CONTRACT" });
  it("sell-to-open then buy-to-close realises premium minus cost, short-term", () => {
    const out = run([sto, T("2027-01-10", "BUY", K, "1", "-200.00", { description: "CLOSING CONTRACT" })]);
    expect(out.positions).toEqual([]);
    expect(out.closures[0].gain!.toFixed(2)).toBe("-80.00");
    expect(out.closures[0].term).toBe("short");
  });
  it("expiration closes the short at $0 → full premium is the gain", () => {
    const out = run([sto, T("2027-03-19", "OPTION_EXPIRE", K, "1", null)]);
    expect(out.closures[0].kind).toBe("expire");
    expect(out.closures[0].gain!.toFixed(2)).toBe("120.00");
  });
  it("an open contract past expiry is flagged", () => {
    const out = run([sto], { securities: { [K]: { key: K, isOption: true, multiplier: 100, expiry: "2027-03-19" } }, asOf: "2027-04-01" });
    expect(out.warnings.some((w) => w.code === "OPTION_EXPIRED_OPEN")).toBe(true);
  });
});

describe("cash, sweep and flows", () => {
  it("sweep moves are internal; BNK is an external flow; income recorded", () => {
    const out = run([
      T("2026-01-02", "DEPOSIT", null, "0", "1000"),
      T("2026-01-02", "SWEEP", "S", "1000", "-1000"),
      T("2026-01-31", "INTEREST", null, "0", "1.25"),
      T("2026-01-31", "REINVEST", "S", "1.25", "-1.25"),
      T("2026-02-01", "SWEEP", "S", "-500", "500"),
    ]);
    expect(out.coreCash.toFixed(2)).toBe("500.00");
    expect(out.pools.get("S")!.toFixed(2)).toBe("501.25");
    expect(out.flows.map((f) => f.kind)).toEqual(["deposit"]);
    expect(out.income[0].kind).toBe("cash_yield");
  });
  it("unclassified types are applied cash-only and flagged, never dropped", () => {
    const out = run([T("2026-01-02", "UNCLASSIFIED", null, null, "12.34", { rawType: "MYSTERY" })]);
    expect(out.coreCash.toFixed(2)).toBe("12.34");
    expect(out.warnings.find((w) => w.code === "UNCLASSIFIED")!.message).toContain("MYSTERY");
  });
});

describe("pre-history & oversell", () => {
  it("a sell before any buy seeds an undated unknown-cost lot (replay warning)", () => {
    const out = run([T("2026-02-01", "SELL", "X", "-5", "500"), T("2026-03-01", "BUY", "X", "2", "-210")]);
    expect(out.warnings.some((w) => w.code === "OVERSELL")).toBe(true);
    expect(out.closures[0].cost).toBeNull();
    expect(out.positions[0].quantity.toFixed()).toBe("2");
    expect(out.positions[0].costBasis!.toFixed(2)).toBe("210.00"); // the later buy is untouched by the earlier sell
  });
});

describe("adjustments", () => {
  it("split multiplies quantity, keeps cost", () => {
    const out = run([T("2025-01-01", "BUY", "X", "10", "-1000")], { adjustments: [{ id: 1, kind: "split", securityKey: "X", date: "2025-06-01", ratio: new Decimal(4) }] });
    expect(out.positions[0].quantity.toFixed()).toBe("40");
    expect(out.positions[0].costBasis!.toFixed(2)).toBe("1000.00");
  });
  it("lot_override sets acquisition date and cost (audit-trailed via provenance)", () => {
    const out = run([T("2026-02-01", "SELL", "X", "-5", "500"), T("2026-03-01", "BUY", "X", "2", "-210")], {
      adjustments: [{ id: 7, kind: "lot_override", lotKey: "H:A:X", openDate: "2020-01-01", cost: new Decimal(250) }],
    });
    expect(out.closures[0].cost!.toFixed(2)).toBe("250.00");
    expect(out.closures[0].termAssumed).toBe(false);
  });
});

describe("wash sales", () => {
  it("flags a loss sale with a repurchase within 30 days", () => {
    const out = run([T("2026-01-02", "BUY", "X", "10", "-1000"), T("2026-03-01", "SELL", "X", "-10", "800"), T("2026-03-20", "BUY", "X", "10", "-790")]);
    expect(out.closures[0].washSale).toBe(true);
  });
  it("does not flag gains or distant buys", () => {
    const out = run([T("2026-01-02", "BUY", "X", "10", "-1000"), T("2026-03-01", "SELL", "X", "-10", "800"), T("2026-05-20", "BUY", "X", "10", "-790")]);
    expect(out.closures[0].washSale).toBe(false);
  });
});

describe("reconciliation suggestions", () => {
  it("detects a split and a missing transaction", () => {
    const txns = [T("2026-01-02", "BUY", "X", "10", "-1000"), T("2026-01-02", "BUY", "Y", "3", "-30"), T("2026-01-05", "BUY", "Y", "2", "-20")];
    const out = run(txns);
    const rows = reconcile(
      [{ securityKey: "X", quantity: new Decimal(20), label: "X" }, { securityKey: "Y", quantity: new Decimal(3), label: "Y" }, { securityKey: "CASH:USD", quantity: out.coreCash, label: "USD" }],
      out, txns,
    );
    expect(rows.find((r) => r.securityKey === "X")!.suggestion).toMatch(/2-for-1 split/);
    expect(rows.find((r) => r.securityKey === "Y")!.suggestion).toMatch(/one transaction/);
    expect(rows.find((r) => r.securityKey === "CASH:USD")!.status).toBe("match");
  });
});
