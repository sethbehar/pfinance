/**
 * Daily valuation history (pure): holdings timeline × cached closes + cash, with external
 * flows (in-kind flows valued at the day's close, falling back to carried cost).
 */
import { Decimal, ZERO } from "../money";
import { addDays, type ISODate } from "../dates";
import type { DayState, FlowEvent } from "./types";
import type { ValuationPoint } from "./returns";

export interface PriceBook {
  /** key → ascending [date, close] */
  closes: Map<string, { date: ISODate; close: Decimal }[]>;
  /** fixed NAV for cash-like keys (sweep, MMF) */
  fixed: Map<string, Decimal>;
  multiplier: (key: string) => number;
  /** optional intraday price for the last day (today) */
  live?: Map<string, Decimal>;
}

export interface DailyValuation extends ValuationPoint {
  securities: Decimal;
  cash: Decimal;
  missing: string[];
}

/** Last close on or before `d` (binary search). */
export function closeOn(series: { date: ISODate; close: Decimal }[] | undefined, d: ISODate): Decimal | null {
  if (!series || !series.length) return null;
  let lo = 0;
  let hi = series.length - 1;
  if (series[0].date > d) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (series[mid].date <= d) lo = mid;
    else hi = mid - 1;
  }
  return series[lo].close;
}

export function priceOf(book: PriceBook, key: string, d: ISODate, isLast: boolean): Decimal | null {
  const f = book.fixed.get(key);
  if (f) return f;
  if (isLast && book.live?.has(key)) return book.live.get(key)!;
  return closeOn(book.closes.get(key), d);
}

/** External flow amount in dollars (in-kind at market, else carried cost). */
export function flowValue(f: FlowEvent, book: PriceBook): { amount: Decimal; estimated: boolean } {
  if (f.amount !== null) return { amount: f.amount, estimated: false };
  if (f.securityKey && f.quantity) {
    const p = priceOf(book, f.securityKey, f.date, false);
    if (p) return { amount: f.quantity.times(p).times(book.multiplier(f.securityKey)), estimated: false };
    if (f.costBasis) return { amount: f.costBasis, estimated: true };
  }
  return { amount: ZERO, estimated: true };
}

/**
 * `calendar` = the dates to value (typically trading days from the benchmark series plus
 * every timeline/flow date), ascending. Dates before the first timeline entry are skipped.
 */
export function buildValuation(timeline: DayState[], flows: FlowEvent[], book: PriceBook, calendar: ISODate[], end: ISODate): DailyValuation[] {
  if (!timeline.length) return [];
  const start = timeline[0].date;
  const dates = [...new Set([...calendar, ...timeline.map((t) => t.date), ...flows.map((f) => f.date)])]
    .filter((d) => d >= start && d <= end)
    .sort();
  // flows that fall on non-calendar dates roll forward to the next valued date
  let fi = 0;
  const sortedFlows = [...flows].sort((a, b) => (a.date < b.date ? -1 : 1));
  const out: DailyValuation[] = [];
  let ti = 0;
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i];
    while (ti + 1 < timeline.length && timeline[ti + 1].date <= d) ti++;
    let flow = ZERO;
    while (fi < sortedFlows.length && sortedFlows[fi].date <= d) flow = flow.plus(flowValue(sortedFlows[fi++], book).amount);
    const st = timeline[ti];
    const isLast = i === dates.length - 1;
    let sec = ZERO;
    let cash = st.coreCash;
    const missing: string[] = [];
    for (const [key, q] of st.qty) {
      if (book.fixed.has(key)) {
        cash = cash.plus(q.times(book.fixed.get(key)!));
        continue;
      }
      const p = priceOf(book, key, d, isLast);
      if (p === null) {
        missing.push(key);
        continue;
      }
      sec = sec.plus(q.times(p).times(book.multiplier(key)));
    }
    out.push({ date: d, value: sec.plus(cash), securities: sec, cash, flow, missing });
  }
  return out;
}

export function tradingCalendar(from: ISODate, to: ISODate, benchmarkDates: ISODate[]): ISODate[] {
  if (benchmarkDates.length) return benchmarkDates.filter((d) => d >= from && d <= to);
  // fallback: weekdays
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = new Date(d + "T00:00:00Z").getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d);
  }
  return out;
}
