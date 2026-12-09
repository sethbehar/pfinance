import { describe, expect, it } from "vitest";
import { Decimal } from "@/lib/money";
import { alphaBeta, dailyReturns, monthlyReturns, riskStats, twr, xirr, type ValuationPoint } from "@/lib/engine/returns";
import { buildValuation, closeOn, type PriceBook } from "@/lib/engine/valuation";
import type { DayState, FlowEvent } from "@/lib/engine/types";

const V = (date: string, value: number, flow = 0): ValuationPoint => ({ date, value: new Decimal(value), flow: new Decimal(flow) });

describe("time-weighted return", () => {
  it("neutralises the timing of contributions (textbook example)", () => {
    // start 100 → 110 (+10%); +100 contribution at start of day 3 → 220 (+4.7619%)
    const series = [V("2026-01-01", 100, 100), V("2026-01-02", 110), V("2026-01-03", 220, 100)];
    const r = dailyReturns(series);
    expect(r[0].r).toBeCloseTo(0, 12); // inception day: 100/(0+100) − 1
    expect(twr(r)).toBeCloseTo(1.1 * (220 / 210) - 1, 12); // 15.238 %
  });
  it("is unaffected by a large deposit right before a loss, unlike a simple gain/contrib ratio", () => {
    const r = dailyReturns([V("2026-01-01", 1000, 1000), V("2026-01-02", 1000), V("2026-01-03", 9900, 9000)]);
    expect(twr(r)).toBeCloseTo(-0.01, 12);
  });
  it("windows: only returns after `from`", () => {
    const r = dailyReturns([V("2026-01-01", 100, 100), V("2026-01-02", 110), V("2026-01-03", 121)]);
    expect(twr(r, "2026-01-02")).toBeCloseTo(0.1, 12);
  });
});

describe("XIRR", () => {
  it("matches Excel's documented example (37.336 %)", () => {
    const r = xirr([
      { date: "2008-01-01", amount: -10000 }, { date: "2008-03-01", amount: 2750 }, { date: "2008-10-30", amount: 4250 },
      { date: "2009-02-15", amount: 3250 }, { date: "2009-04-01", amount: 2750 },
    ]);
    expect(r).toBeCloseTo(0.373362535, 6);
  });
  it("one year, +10 % over 365 days", () => {
    expect(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }])).toBeCloseTo(0.1, 8);
  });
  it("losses and degenerate inputs", () => {
    expect(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 500 }])).toBeCloseTo(-0.5, 6);
    expect(xirr([{ date: "2025-01-01", amount: -1000 }])).toBeNull();
    expect(xirr([{ date: "2025-01-01", amount: 1000 }, { date: "2025-02-01", amount: 1000 }])).toBeNull();
  });
});

describe("risk statistics", () => {
  const mk = (rs: number[]) => rs.map((r, i) => ({ date: `2026-01-${String(i + 1).padStart(2, "0")}`, r }));
  it("max drawdown with peak / trough / recovery dates and current drawdown", () => {
    const s = riskStats(mk([0.1, -0.2, -0.1, 0.5, -0.05]), 0);
    // index: 1.1, .88, .792, 1.188, 1.1286 → MDD = .792/1.1 − 1 = −28 %
    expect(s.maxDrawdown).toBeCloseTo(-0.28, 10);
    expect(s.maxDrawdownPeak).toBe("2026-01-01");
    expect(s.maxDrawdownTrough).toBe("2026-01-03");
    expect(s.maxDrawdownRecovery).toBe("2026-01-04");
    expect(s.currentDrawdown).toBeCloseTo(-0.05, 10);
  });
  it("volatility, Sharpe, Sortino are finite and signed sensibly", () => {
    const s = riskStats(mk([0.01, -0.005, 0.008, 0.002, -0.001, 0.004]), 0.04);
    expect(s.annualizedVol!).toBeGreaterThan(0);
    expect(s.sharpe!).toBeGreaterThan(0);
    expect(s.sortino!).toBeGreaterThan(s.sharpe!);
  });
  it("beta of a 2× levered copy is 2, alpha ≈ 0 with rf = 0", () => {
    const b = mk([0.01, -0.02, 0.015, 0.003, -0.007, 0.012, -0.004, 0.009, -0.011, 0.006, 0.002]);
    const p = b.map((x) => ({ ...x, r: 2 * x.r }));
    const ab = alphaBeta(p, b, 0);
    expect(ab.beta).toBeCloseTo(2, 10);
    expect(ab.alpha!).toBeCloseTo(0, 10); // α = (μp − β·μb)·252 = 0 when p = 2b and rf = 0
  });
  it("monthly chaining", () => {
    const m = monthlyReturns([{ date: "2026-01-02", r: 0.1 }, { date: "2026-01-03", r: 0.1 }, { date: "2026-02-02", r: -0.5 }]);
    expect(m.get("2026-01")).toBeCloseTo(0.21, 12);
    expect(m.get("2026-02")).toBeCloseTo(-0.5, 12);
  });
});

describe("valuation", () => {
  const D = (n: number | string) => new Decimal(n);
  const timeline: DayState[] = [
    { date: "2026-06-08", qty: new Map([["X", D(10)], ["S", D(500)]]), coreCash: D(100) },
    { date: "2026-06-10", qty: new Map([["X", D(5)], ["S", D(500)]]), coreCash: D(600) },
  ];
  const book: PriceBook = {
    closes: new Map([["X", [{ date: "2026-06-08", close: D(100) }, { date: "2026-06-09", close: D(110) }]]]),
    fixed: new Map([["S", D(1)]]),
    multiplier: () => 1,
  };
  const flows: FlowEvent[] = [{ date: "2026-06-08", kind: "journal_in_kind", amount: null, securityKey: "X", quantity: D(10), costBasis: D(50), counterparty: "...2222", txnId: 1, description: "" }];
  it("values holdings with last-known close, sweep at $1, and in-kind flows at market", () => {
    const v = buildValuation(timeline, flows, book, ["2026-06-08", "2026-06-09", "2026-06-10"], "2026-06-10");
    expect(v.map((x) => x.value.toFixed(2))).toEqual(["1600.00", "1700.00", "1650.00"]);
    expect(v[0].flow.toFixed(2)).toBe("1000.00");
    expect(v[2].cash.toFixed(2)).toBe("1100.00");
    expect(closeOn(book.closes.get("X"), "2026-06-07")).toBeNull();
  });
});
