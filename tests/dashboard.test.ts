import { describe, expect, it, beforeAll } from "vitest";
import { Decimal } from "@/lib/money";
import { addDays } from "@/lib/dates";
import type { DB } from "@/lib/db/types";
import * as s from "@/lib/db/schema";
import { commitPositionsImport, commitTransactionsImport } from "@/lib/services/imports";
import { getDashboard } from "@/lib/services/dashboard";
import { loadEngineState } from "@/lib/services/load";
import { computePortfolio } from "@/lib/engine/portfolio";
import { refreshPrices } from "@/lib/prices/service";
import type { PriceProvider } from "@/lib/prices/provider";
import { parsePositionsCsv } from "@/lib/parsers/positions";
import { freshDb } from "./db-helpers";
import { readFixture } from "./helpers";

/** Deterministic offline provider: a gentle uptrend for every symbol; records what it was asked. */
class FakeProvider implements PriceProvider {
  name = "fake";
  asked = new Set<string>();
  async getQuotes(symbols: string[]) {
    symbols.forEach((x) => this.asked.add(x));
    // OCC option symbols get an option-sized premium; everything else trades near $100
    const px = (sym: string) => (/\d{6}[CP]\d{8}$/.test(sym) ? new Decimal("1.01") : new Decimal(101));
    return new Map(symbols.map((sym) => [sym, { symbol: sym, price: px(sym), previousClose: px(sym).mul("0.99"), change: px(sym).mul("0.01"), marketTime: new Date() }]));
  }
  async getDailyCloses(symbol: string, from: string, to: string) {
    this.asked.add(symbol);
    const out = [];
    let i = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const wd = new Date(d + "T00:00:00Z").getUTCDay();
      if (wd === 0 || wd === 6) continue;
      out.push({ date: d, close: new Decimal(100).plus(new Decimal(i++).div(10)) });
    }
    return out;
  }
  async getProfile() {
    return { sector: "Technology", industry: "Semis", quoteType: "EQUITY" };
  }
}

describe("dashboard end-to-end (synthetic fixture)", () => {
  let db: DB;
  beforeAll(async () => {
    process.env.PRICE_PROVIDER = "none";
    db = await freshDb();
    await commitPositionsImport(db, readFixture("positions.csv"), "positions.csv", { asBaseline: true });
    await commitTransactionsImport(db, readFixture("transactions.csv"), "transactions.csv");
  });

  it("works offline: values come from the positions snapshot and match the broker total", async () => {
    const { dashboard } = await getDashboard(db);
    const pos = parsePositionsCsv(readFixture("positions.csv"));
    const brokerTotal = pos.rows.reduce((a, p) => a.plus(p.value ?? 0), new Decimal(0));
    expect(new Decimal(dashboard!.overview.totalValue).minus(brokerTotal).abs().lt("0.10")).toBe(true);
    expect(dashboard!.overview.cash).toBe("4741.70"); // 2,241.45 USD + 2,500.25 sweep
    expect(dashboard!.holdings.every((h) => h.priceSource === "snapshot" || h.priceSource === "fixed")).toBe(true);
    const w = dashboard!.holdings.find((h) => h.ticker === "WIDG")!;
    expect(w.value).toBe("2296.00");
    expect(dashboard!.concentration.over.map((o) => o.ticker)).toContain("WIDG");
    expect(dashboard!.options[0].coverage?.covered).toBe(false); // 3 ACME shares < 100
    expect(dashboard!.options[0].premium).toBe("119.95");
  });

  it("refresh only sends ticker symbols, caches closes/quotes, then builds performance", async () => {
    const st = await loadEngineState(db);
    const out = computePortfolio(st.input);
    const fake = new FakeProvider();
    const r = await refreshPrices(db, out, st.securities, fake, { today: "2026-06-30" });
    expect(r.errors).toEqual([]);
    expect(r.closes).toBeGreaterThan(400);
    expect([...fake.asked].every((x) => /^[A-Z0-9.\-]{1,24}$/.test(x))).toBe(true); // symbols only
    expect(fake.asked.has("WIDG")).toBe(true);
    expect(fake.asked.has("QACDS")).toBe(false); // cash-like: never priced
    // second refresh is incremental: nothing new to fetch for the same day
    const r2 = await refreshPrices(db, out, st.securities, fake, { today: "2026-06-30" });
    expect(r2.closes).toBe(0);
    const n = await db.$count(s.prices);
    expect(n).toBeGreaterThan(400);

    const { dashboard } = await getDashboard(db, { autoRefresh: false });
    const p = dashboard!.performance;
    expect(p.inception).toBe("2026-02-02");
    expect(p.series.length).toBeGreaterThan(80);
    expect(p.itd).not.toBeNull();
    expect(p.xirrITD).not.toBeNull();
    expect(p.vsSpy.beta).not.toBeNull();
    expect(p.periods.find((x) => x.name === "ITD")!.SPY).not.toBeNull();
    expect(dashboard!.holdings.find((h) => h.ticker === "WIDG")!.priceSource).toBe("live");
  });
});
