import { describe, expect, it } from "vitest";
import { computePortfolio } from "@/lib/engine/portfolio";
import { securityKeyFor, CASH_KEY } from "@/lib/engine/keys";
import { parsePositionsCsv } from "@/lib/parsers/positions";
import { Decimal } from "@/lib/money";
import { engineInputFrom } from "./engine-input";
import { readFixture, TRACKED } from "./helpers";

const TX = readFixture("transactions.csv"), POS = readFixture("positions.csv");
const input = (mode: "baseline" | "replay") => engineInputFrom(TX, POS, TRACKED, mode);
const pos = parsePositionsCsv(POS);
const expected = new Map(pos.rows.map((p) => [securityKeyFor(p)!, p]));
const ACME = "CUSIP:00000A101", ZEN = "CUSIP:00000N103", GONE = "CUSIP:00000G107", WIDG = "CUSIP:00000W108";

describe("replay mode reproduces the positions export", () => {
  const out = computePortfolio(input("replay"));
  const computed = new Map(out.positions.map((p) => [p.securityKey, p]));

  it("every quantity matches; other accounts never leak in", () => {
    for (const [key, p] of expected) {
      if (key === CASH_KEY || p.ticker === "QACDS") continue;
      expect(computed.get(key)?.quantity.toFixed(), p.ticker!).toBe(new Decimal(p.quantity).toFixed());
    }
    expect([...computed.keys()].filter((k) => !expected.has(k))).toEqual([]);
    expect(computed.has("CUSIP:00000Z105")).toBe(false); // bought in the closed ...3333 account
  });

  it("cash matches to the cent: core USD and the sweep", () => {
    expect(out.coreCash.toFixed(2)).toBe("2241.45");
    expect(out.pools.get("TICKER:QACDS")?.toFixed(2)).toBe("2500.25");
  });

  it("the short call is open with the premium as negative cost", () => {
    const opt = computed.get("OPT:ACME270319C00050000")!;
    expect(opt.quantity.toFixed()).toBe("-1");
    expect(opt.costBasis?.toFixed(2)).toBe("-119.95");
  });

  it("transferred lots keep the history account's cost and dates; FIFO splits short/long", () => {
    const acme = computed.get(ACME)!;
    expect(acme.costBasis?.toFixed(2)).toBe("75.00");
    expect(acme.lots[0].openDate).toBe("2025-09-02");
    expect(acme.lots[0].basisSource).toBe("transfer_in");
    const sales = out.closures.filter((c) => c.securityKey === ACME).map((c) => `${c.closeDate} ${c.qty} ${c.gain?.toFixed(2)} ${c.term}`);
    expect(sales).toEqual(["2026-04-15 5 100.00 long", "2026-04-20 5 50.00 long", "2026-04-20 3 15.00 short"]);
  });

  it("average-cost securities report the pooled basis", () => {
    expect(computed.get(WIDG)!.costBasis?.toFixed(2)).toBe("2055.00");
  });

  it("holdings journaled in without history are flagged, not guessed", () => {
    expect(computed.get(ZEN)!.costComplete).toBe(false);
    expect(out.closures.filter((c) => c.securityKey === ZEN).every((c) => c.cost === null)).toBe(true);
  });
});

describe("baseline mode", () => {
  const out = computePortfolio(input("baseline"));
  const computed = new Map(out.positions.map((p) => [p.securityKey, p]));

  it("positions and cost equal the baseline, with no mismatches", () => {
    for (const [key, p] of expected) {
      if (key === CASH_KEY || p.ticker === "QACDS" || p.cost === null) continue;
      const c = computed.get(key)!;
      expect(c.quantity.toFixed(), p.ticker!).toBe(new Decimal(p.quantity).toFixed());
      expect(c.costComplete && c.costBasis!.minus(p.cost).abs().lte("0.01"), p.ticker!).toBe(true);
    }
    expect(out.warnings.filter((w) => w.code === "BASELINE_QTY_MISMATCH" || w.code === "BASELINE_CASH_MISMATCH")).toEqual([]);
  });

  it("shares sold before the baseline from an unknown-cost lot get a pro-rata estimate", () => {
    const z = out.closures.filter((c) => c.securityKey === ZEN);
    expect(z).toHaveLength(1);
    expect(z[0].costEstimated).toBe(true);
    expect(z[0].cost!.toFixed(2)).toBe("120.00"); // 4 sh × (180 / 6 remaining)
    expect(z[0].gain!.toFixed(2)).toBe("80.00");
  });

  it("a security fully sold before the baseline stays unknown and flagged", () => {
    const g = out.closures.filter((c) => c.securityKey === GONE);
    expect(g.every((c) => c.cost === null)).toBe(true);
    expect(out.warnings.some((w) => w.code === "COST_UNKNOWN" && w.securityKey === GONE)).toBe(true);
  });

  it("external flows: deposits, cash and in-kind journals; sweeps excluded", () => {
    expect([...new Set(out.flows.map((f) => f.kind))].sort()).toEqual(["deposit", "journal_cash", "journal_in_kind"]);
    expect(out.flows.filter((f) => f.kind === "journal_in_kind")).toHaveLength(4);
    expect(out.flows.filter((f) => f.kind === "journal_cash").map((f) => f.amount!.toFixed(2))).toEqual(["1000.00"]);
  });

  it("income splits dividends from cash yield (MMF + sweep interest)", () => {
    expect(out.income.filter((i) => i.kind === "dividend")).toHaveLength(1);
    expect(out.income.filter((i) => i.kind === "cash_yield")).toHaveLength(2);
  });

  it("timeline starts at the first tracked activity and ends at the baseline", () => {
    expect(out.timeline[0].date).toBe("2026-02-02");
    expect(out.timeline.at(-1)!.date).toBe("2026-06-30");
    expect(out.timeline.at(-1)!.coreCash.toFixed(2)).toBe("2241.45");
  });
});
