import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { Decimal } from "../money";
import { addDays, todayISO, type ISODate } from "../dates";
import * as s from "../db/schema";
import type { DB } from "../db/types";
import type { PriceProvider } from "./provider";
import { YahooPriceProvider } from "./yahoo";
import { pricesStale } from "./market-hours";
import type { EngineOutput } from "../engine/types";
import type { SecurityRow } from "../services/load";

export const BENCHMARKS = ["SPY", "VOO", "QQQ"] as const;

let _provider: PriceProvider | null = null;
/** PRICE_PROVIDER=none disables network price lookups entirely (cached prices only). */
export function getPriceProvider(): PriceProvider | null {
  if (process.env.PRICE_PROVIDER === "none") return null;
  return (_provider ??= new YahooPriceProvider());
}

export interface RefreshResult {
  quotes: number;
  closes: number;
  profiles: number;
  errors: { symbol: string; message: string }[];
  skipped?: string;
}

/** Securities that need market prices: everything ever held in the tracked account, minus cash-like. */
export function pricedSecurities(out: EngineOutput, securities: SecurityRow[]): { sec: SecurityRow; from: ISODate }[] {
  const firstHeld = new Map<string, ISODate>();
  for (const d of out.timeline) for (const k of d.qty.keys()) if (!firstHeld.has(k)) firstHeld.set(k, d.date);
  for (const f of out.flows) if (f.securityKey && !firstHeld.has(f.securityKey)) firstHeld.set(f.securityKey, f.date);
  const res: { sec: SecurityRow; from: ISODate }[] = [];
  for (const sec of securities) {
    const from = firstHeld.get(sec.key);
    if (!from || sec.fixedPrice || !sec.yahooSymbol) continue;
    res.push({ sec, from });
  }
  return res;
}

export async function lastQuoteFetch(db: DB): Promise<Date | null> {
  const [r] = await db.select({ t: sql<string | null>`max(${s.quotes.fetchedAt})` }).from(s.quotes);
  return r?.t ? new Date(r.t) : null;
}

export async function shouldAutoRefresh(db: DB, now = new Date()): Promise<boolean> {
  return pricesStale(await lastQuoteFetch(db), now);
}

/**
 * Fetch missing daily closes (incrementally), current quotes and sector profiles.
 * Every network failure is caught and reported; cached data is never deleted.
 */
export async function refreshPrices(db: DB, out: EngineOutput, securities: SecurityRow[], provider: PriceProvider | null = getPriceProvider(), opts: { today?: ISODate } = {}): Promise<RefreshResult> {
  const result: RefreshResult = { quotes: 0, closes: 0, profiles: 0, errors: [] };
  if (!provider) return { ...result, skipped: "Price lookups disabled (PRICE_PROVIDER=none)" };
  const today = opts.today ?? todayISO();
  const targets = pricedSecurities(out, securities);
  const heldNow = new Set([...out.positions.map((p) => p.securityKey)]);
  const inception = out.timeline[0]?.date ?? today;

  // ---- daily closes (incremental from the last cached date) ----
  const maxDates = targets.length
    ? await db.select({ id: s.prices.securityId, d: sql<string>`max(${s.prices.date})` }).from(s.prices).where(inArray(s.prices.securityId, targets.map((t) => t.sec.id))).groupBy(s.prices.securityId)
    : [];
  const lastById = new Map(maxDates.map((r) => [r.id, r.d]));
  for (const { sec, from } of targets) {
    const last = lastById.get(sec.id);
    const start = last ? addDays(last, 1) : addDays(from, -7);
    const stillHeld = heldNow.has(sec.key);
    if (start > today || (!stillHeld && last && last >= lastHeldDate(out, sec.key))) continue;
    try {
      const closes = await provider.getDailyCloses(sec.yahooSymbol!, start, today);
      if (closes.length) {
        await db.insert(s.prices).values(closes.map((c) => ({ securityId: sec.id, date: c.date, close: c.close.toFixed(6), source: provider.name })))
          .onConflictDoUpdate({ target: [s.prices.securityId, s.prices.date], set: { close: sql`excluded.close`, fetchedAt: sql`now()` } });
        result.closes += closes.length;
      }
    } catch (e) {
      result.errors.push({ symbol: sec.yahooSymbol!, message: (e as Error).message.slice(0, 200) });
    }
  }

  // ---- benchmarks ----
  for (const sym of BENCHMARKS) {
    const [r] = await db.select({ d: sql<string | null>`max(${s.benchmarkPrices.date})` }).from(s.benchmarkPrices).where(eq(s.benchmarkPrices.symbol, sym));
    const start = r?.d ? addDays(r.d, 1) : addDays(inception, -400); // a year of history for 1Y stats
    if (start > today) continue;
    try {
      const closes = await provider.getDailyCloses(sym, start, today);
      if (closes.length) {
        await db.insert(s.benchmarkPrices).values(closes.map((c) => ({ symbol: sym, date: c.date, close: c.close.toFixed(6), source: provider.name })))
          .onConflictDoUpdate({ target: [s.benchmarkPrices.symbol, s.benchmarkPrices.date], set: { close: sql`excluded.close`, fetchedAt: sql`now()` } });
        result.closes += closes.length;
      }
    } catch (e) {
      result.errors.push({ symbol: sym, message: (e as Error).message.slice(0, 200) });
    }
  }

  // ---- live quotes for current holdings (+ option underlyings for moneyness) ----
  const held = targets.filter((t) => heldNow.has(t.sec.key));
  const underlyings = held.filter((t) => t.sec.underlying).map((t) => t.sec.underlying!);
  const symbolToSec = new Map(held.map((t) => [t.sec.yahooSymbol!, t.sec]));
  const extra = underlyings.filter((u) => ![...symbolToSec.keys()].includes(u));
  try {
    const quotes = await provider.getQuotes([...symbolToSec.keys(), ...extra]);
    for (const [sym, q] of quotes) {
      const sec = symbolToSec.get(sym) ?? securities.find((x) => x.yahooSymbol === sym);
      if (!sec) continue;
      const row = { securityId: sec.id, price: q.price.toFixed(6), previousClose: q.previousClose?.toFixed(6) ?? null, change: q.change?.toFixed(6) ?? null, marketTime: q.marketTime, source: provider.name, fetchedAt: new Date() };
      await db.insert(s.quotes).values(row).onConflictDoUpdate({ target: s.quotes.securityId, set: { ...row } });
      result.quotes++;
    }
  } catch (e) {
    result.errors.push({ symbol: "(quotes)", message: (e as Error).message.slice(0, 200) });
  }

  // ---- sector profiles (cached forever; refetch manually by clearing profile_fetched_at) ----
  for (const { sec } of held) {
    if (sec.profileFetchedAt || sec.securityType === "option") continue;
    try {
      const p = await provider.getProfile(sec.yahooSymbol!);
      const sector = p?.sector ?? (p?.quoteType === "ETF" ? "ETF (diversified)" : null);
      await db.update(s.securities).set({ sector, industry: p?.industry ?? null, profileFetchedAt: new Date() }).where(eq(s.securities.id, sec.id));
      result.profiles++;
    } catch (e) {
      result.errors.push({ symbol: sec.yahooSymbol!, message: (e as Error).message.slice(0, 200) });
    }
  }
  return result;
}

function lastHeldDate(out: EngineOutput, key: string): ISODate {
  let last = "0000-00-00";
  for (const d of out.timeline) if (d.qty.has(key)) last = d.date;
  // the day after the last day held is the first day it was gone; we need closes through then
  return addDays(last, 1);
}

export async function loadPriceRows(db: DB, from?: ISODate) {
  const where = from ? gte(s.prices.date, from) : undefined;
  const [closes, bench, quotes] = await Promise.all([
    db.select({ id: s.prices.securityId, date: s.prices.date, close: s.prices.close }).from(s.prices).where(where).orderBy(s.prices.date),
    db.select().from(s.benchmarkPrices).orderBy(s.benchmarkPrices.date),
    db.select().from(s.quotes),
  ]);
  return { closes, bench, quotes };
}

export { and, Decimal };
