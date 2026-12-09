import { desc, eq } from "drizzle-orm";
import { Decimal } from "../money";
import { todayISO } from "../dates";
import * as s from "../db/schema";
import type { DB } from "../db/types";
import { computePortfolio } from "../engine/portfolio";
import { buildDashboard, type SecInfo, type SnapshotInfo } from "../engine/analytics";
import type { PriceBook } from "../engine/valuation";
import { getPriceProvider, loadPriceRows, refreshPrices, shouldAutoRefresh, type RefreshResult } from "../prices/service";
import { loadEngineState } from "./load";

export async function latestSnapshot(db: DB) {
  const [snap] = await db.select().from(s.positionSnapshots).orderBy(desc(s.positionSnapshots.asOfDate), desc(s.positionSnapshots.id)).limit(1);
  if (!snap) return null;
  const rows = await db.select({ r: s.positionSnapshotRows, key: s.securities.key }).from(s.positionSnapshotRows)
    .innerJoin(s.securities, eq(s.securities.id, s.positionSnapshotRows.securityId)).where(eq(s.positionSnapshotRows.snapshotId, snap.id));
  return { snap, rows };
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

export interface DashboardResult {
  dashboard: ReturnType<typeof buildDashboard> | null;
  empty: boolean;
  refresh: RefreshResult | null;
  lastPriceFetch: string | null;
  warnings: number;
}

/**
 * Load everything, optionally auto-refresh stale prices (bounded by a timeout so a slow
 * or unreachable Yahoo never blocks the page), and compute the dashboard.
 */
export async function getDashboard(db: DB, opts: { autoRefresh?: boolean } = {}): Promise<DashboardResult> {
  const state = await loadEngineState(db);
  if (!state.input.txns.length && !state.input.baseline) return { dashboard: null, empty: true, refresh: null, lastPriceFetch: null, warnings: 0 };
  const out = computePortfolio(state.input);
  let refresh: RefreshResult | null = null;
  if (opts.autoRefresh !== false && getPriceProvider() && (await shouldAutoRefresh(db))) {
    refresh = await withTimeout(refreshPrices(db, out, state.securities).catch((e) => ({ quotes: 0, closes: 0, profiles: 0, errors: [{ symbol: "*", message: String(e?.message ?? e) }] })), 12_000, { quotes: 0, closes: 0, profiles: 0, errors: [{ symbol: "*", message: "Price refresh timed out; using cached prices" }] });
  }
  const securities = refresh?.profiles ? await db.select().from(s.securities) : state.securities;
  const { closes, bench, quotes } = await loadPriceRows(db);
  const byId = new Map(securities.map((r) => [r.id, r]));
  const keyOf = (id: number) => {
    const k = byId.get(id)?.key;
    return k ? state.aliasMap.get(k) ?? k : null;
  };
  const book: PriceBook = { closes: new Map(), fixed: new Map(), multiplier: (k) => state.input.securities[k]?.multiplier ?? (k.startsWith("OPT:") ? 100 : 1), live: new Map() };
  for (const c of closes) {
    const k = keyOf(c.id);
    if (!k) continue;
    if (!book.closes.has(k)) book.closes.set(k, []);
    book.closes.get(k)!.push({ date: c.date, close: new Decimal(c.close) });
  }
  for (const r of securities) if (r.fixedPrice) book.fixed.set(state.aliasMap.get(r.key) ?? r.key, new Decimal(r.fixedPrice));
  const dayChange = new Map<string, Decimal>();
  let lastFetch: Date | null = null;
  for (const q of quotes) {
    const k = keyOf(q.securityId);
    if (!k) continue;
    book.live!.set(k, new Decimal(q.price));
    if (q.change) dayChange.set(k, new Decimal(q.change));
    if (!lastFetch || q.fetchedAt > lastFetch) lastFetch = q.fetchedAt;
  }
  const snapshot = new Map<string, SnapshotInfo>();
  const latest = await latestSnapshot(db);
  if (latest) {
    for (const { r, key } of latest.rows) {
      const k = state.aliasMap.get(key) ?? key;
      snapshot.set(k, {
        asOf: latest.snap.asOfDate, quantity: new Decimal(r.quantity), price: r.price ? new Decimal(r.price) : null,
        estAnnualIncome: r.estAnnualIncome ? new Decimal(r.estAnnualIncome) : null, sevenDayYield: r.sevenDayYield ? new Decimal(r.sevenDayYield) : null,
      });
    }
  }
  const benchmarks = new Map<string, { date: string; close: Decimal }[]>();
  for (const b of bench) {
    if (!benchmarks.has(b.symbol)) benchmarks.set(b.symbol, []);
    benchmarks.get(b.symbol)!.push({ date: b.date, close: new Decimal(b.close) });
  }
  const secs = new Map<string, SecInfo>(securities.map((r) => [r.key, {
    key: r.key, ticker: r.ticker, description: r.description, kind: r.securityType, assetClass: r.assetClass, assetStrategy: r.assetStrategy,
    sector: r.sector, multiplier: r.multiplier, underlying: r.underlying, strike: r.strike, putCall: r.putCall, expiry: r.expiry,
  }]));
  const tracked = state.input.trackedAccount;
  const dashboard = buildDashboard({
    today: todayISO(), out, txns: state.input.txns.filter((t) => t.account === tracked), secs, book, dayChange, snapshot, benchmarks,
    riskFreeRate: Number(state.settings.riskFreeRate), concentrationThreshold: Number(state.settings.concentrationThreshold),
  });
  return { dashboard, empty: false, refresh, lastPriceFetch: lastFetch?.toISOString() ?? null, warnings: out.warnings.filter((w) => w.severity !== "info").length };
}

export { getPriceProvider };
