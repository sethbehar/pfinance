/**
 * Pure dashboard analytics. Everything returned is JSON-serialisable:
 * money/quantities as decimal strings, ratios as numbers.
 */
import { Decimal, ZERO } from "../money";
import { addDays, addYears, daysBetween, type ISODate } from "../dates";
import { CASH_KEY } from "./keys";
import type { EngineOutput, EngineTxn, Lot } from "./types";
import { alphaBeta, annualize, dailyReturns, monthlyReturns, priceReturns, riskStats, twr, xirr, type DailyReturn, type RiskStats } from "./returns";
import { buildValuation, closeOn, flowValue, priceOf, tradingCalendar, type PriceBook } from "./valuation";

export interface SecInfo {
  key: string;
  ticker: string | null;
  description: string | null;
  kind: string | null;
  assetClass: string | null;
  assetStrategy: string | null;
  sector: string | null;
  multiplier: number;
  underlying: string | null;
  strike: string | null;
  putCall: string | null;
  expiry: string | null;
}

export interface SnapshotInfo {
  asOf: ISODate;
  quantity: Decimal;
  price: Decimal | null;
  estAnnualIncome: Decimal | null;
  sevenDayYield: Decimal | null;
}

export interface AnalyticsInput {
  today: ISODate;
  out: EngineOutput;
  txns: EngineTxn[]; // tracked account only
  secs: Map<string, SecInfo>;
  book: PriceBook;
  /** per-unit day change from live quotes */
  dayChange: Map<string, Decimal>;
  snapshot: Map<string, SnapshotInfo>;
  benchmarks: Map<string, { date: ISODate; close: Decimal }[]>;
  riskFreeRate: number;
  concentrationThreshold: number;
}

const m2 = (d: Decimal | null | undefined) => (d === null || d === undefined ? null : d.toFixed(2));
const ratio = (a: Decimal | null, b: Decimal | null) => (a && b && !b.isZero() ? a.div(b).toNumber() : null);

export interface HoldingLot {
  key: string;
  openDate: string | null;
  openDateAssumed: boolean;
  qty: string;
  cost: string | null;
  costPerShare: string | null;
  value: string | null;
  unrealized: string | null;
  term: "short" | "long";
  daysToLongTerm: number | null;
  basisSource: string;
  costEstimated: boolean;
}

export interface HoldingRow {
  key: string;
  ticker: string;
  description: string;
  kind: string;
  qty: string;
  price: string | null;
  priceSource: "live" | "close" | "snapshot" | "fixed" | "none";
  value: string;
  weight: number;
  cost: string | null;
  costComplete: boolean;
  unrealized: string | null;
  unrealizedPct: number | null;
  dayChange: string | null;
  firstOpenDate: string | null;
  holdingDays: number | null;
  estAnnualIncome: string | null;
  yield: number | null;
  assetClass: string;
  assetStrategy: string;
  sector: string;
  lots: HoldingLot[];
}

export function label(secs: Map<string, SecInfo>, key: string): string {
  if (key === CASH_KEY) return "USD cash";
  const s = secs.get(key);
  if (s?.kind === "option" && s.underlying) return `${s.underlying} ${s.expiry?.slice(5).replace("-", "/")}/${s.expiry?.slice(2, 4)} ${Number(s.strike)} ${s.putCall === "C" ? "C" : "P"}`;
  return s?.ticker ?? key.replace(/^[A-Z]+:/, "");
}

function currentPrice(inp: AnalyticsInput, key: string): { price: Decimal | null; source: HoldingRow["priceSource"] } {
  const { book } = inp;
  if (book.fixed.has(key)) return { price: book.fixed.get(key)!, source: "fixed" };
  if (book.live?.has(key)) return { price: book.live.get(key)!, source: "live" };
  const c = closeOn(book.closes.get(key), inp.today);
  const snap = inp.snapshot.get(key);
  // prefer the newer of last close vs. snapshot price
  const lastCloseDate = book.closes.get(key)?.at(-1)?.date ?? null;
  if (c && (!snap?.price || !lastCloseDate || lastCloseDate >= snap.asOf)) return { price: c, source: "close" };
  if (snap?.price) return { price: snap.price, source: "snapshot" };
  return { price: null, source: "none" };
}

export function buildHoldings(inp: AnalyticsInput) {
  const { out, secs } = inp;
  const rows: HoldingRow[] = [];
  const lotValue = (l: Lot, price: Decimal | null, mult: number) => (price ? l.qty.times(price).times(mult) : null);
  for (const p of out.positions) {
    const s = secs.get(p.securityKey);
    const mult = s?.multiplier ?? 1;
    const { price, source } = currentPrice(inp, p.securityKey);
    const value = price ? p.quantity.times(price).times(mult) : ZERO;
    const unreal = price && p.costBasis !== null && p.costComplete ? value.minus(p.costBasis) : null;
    const snap = inp.snapshot.get(p.securityKey);
    const est = snap?.estAnnualIncome && !snap.quantity.isZero() ? snap.estAnnualIncome.times(p.quantity).div(snap.quantity) : null;
    const dc = inp.dayChange.get(p.securityKey);
    rows.push({
      key: p.securityKey, ticker: label(secs, p.securityKey), description: s?.description ?? "", kind: s?.kind ?? "other",
      qty: p.quantity.toFixed(), price: price?.toFixed(4) ?? null, priceSource: source, value: value.toFixed(2), weight: 0,
      cost: m2(p.costBasis), costComplete: p.costComplete, unrealized: m2(unreal),
      unrealizedPct: unreal && p.costBasis && !p.costBasis.isZero() ? unreal.div(p.costBasis.abs()).toNumber() : null,
      dayChange: dc ? m2(dc.times(p.quantity).times(mult)) : null,
      firstOpenDate: p.firstOpenDate, holdingDays: p.firstOpenDate ? daysBetween(p.firstOpenDate, inp.today) : null,
      estAnnualIncome: m2(est), yield: est && !value.isZero() ? est.div(value).toNumber() : null,
      assetClass: s?.assetClass ?? (s?.kind === "option" ? "Options" : "Unclassified"),
      assetStrategy: s?.assetStrategy ?? "Unclassified", sector: s?.sector ?? (s?.kind === "etf" ? "ETF (diversified)" : s?.kind === "mmf" ? "Cash & equivalents" : "Unknown"),
      lots: p.lots.map((l) => {
        const v = lotValue(l, price, mult);
        const ltDate = l.openDate ? addDays(addYears(l.openDate, 1), 1) : null;
        return {
          key: l.key, openDate: l.openDate, openDateAssumed: l.openDateAssumed, qty: l.qty.toFixed(), cost: m2(l.cost),
          costPerShare: l.cost && !l.qty.isZero() ? l.cost.div(l.qty).div(mult).toFixed(4) : null, value: m2(v),
          unrealized: v && l.cost !== null ? m2(v.minus(l.cost)) : null,
          term: !l.openDate ? "long" : ltDate! <= inp.today ? "long" : "short",
          daysToLongTerm: ltDate && ltDate > inp.today ? daysBetween(inp.today, ltDate) : null,
          basisSource: l.basisSource, costEstimated: l.costEstimated,
        };
      }),
    });
  }
  // cash-like pools (sweep) + core cash
  let cash = out.coreCash;
  for (const [k, q] of out.pools) cash = cash.plus(q.times(inp.book.fixed.get(k) ?? 1));
  const poolRows = [...out.pools].map(([k, q]) => ({ key: k, ticker: label(secs, k), description: secs.get(k)?.description ?? "Deposit sweep", value: q.toFixed(2) }));
  const securitiesValue = rows.reduce((a, r) => a.plus(r.value), ZERO);
  const total = securitiesValue.plus(cash);
  for (const r of rows) r.weight = total.isZero() ? 0 : new Decimal(r.value).div(total).toNumber();
  rows.sort((a, b) => new Decimal(b.value).abs().cmp(new Decimal(a.value).abs()));
  return { rows, cash, coreCash: out.coreCash, poolRows, securitiesValue, total };
}

export function concentration(rows: HoldingRow[], total: Decimal, threshold: number) {
  const ws = rows.filter((r) => r.kind !== "mmf" && r.kind !== "option").map((r) => ({ ticker: r.ticker, w: r.weight })).sort((a, b) => b.w - a.w);
  const invested = ws.reduce((a, x) => a + x.w, 0);
  const hhi = invested > 0 ? ws.reduce((a, x) => a + (x.w / invested) ** 2, 0) : 0;
  return {
    top5: ws.slice(0, 5).reduce((a, x) => a + x.w, 0),
    top10: ws.slice(0, 10).reduce((a, x) => a + x.w, 0),
    hhi, effectiveN: hhi > 0 ? 1 / hhi : 0, threshold,
    over: ws.filter((x) => x.w > threshold).map((x) => ({ ticker: x.ticker, weight: x.w })),
    total: total.toFixed(2),
  };
}

export function allocation(rows: HoldingRow[], cash: Decimal, total: Decimal) {
  const group = (f: (r: HoldingRow) => string, cashName: string) => {
    const m = new Map<string, Decimal>();
    for (const r of rows) m.set(f(r), (m.get(f(r)) ?? ZERO).plus(r.value));
    if (!cash.isZero()) m.set(cashName, (m.get(cashName) ?? ZERO).plus(cash));
    return [...m].map(([name, v]) => ({ name, value: v.toFixed(2), weight: total.isZero() ? 0 : v.div(total).toNumber() })).sort((a, b) => b.weight - a.weight);
  };
  const typeName: Record<string, string> = { stock: "Stock", etf: "ETF", mmf: "Money market fund", option: "Option", sweep: "Cash", cash: "Cash", other: "Other" };
  return {
    byAssetClass: group((r) => r.assetClass, "Cash & Money Market Funds"),
    byStrategy: group((r) => r.assetStrategy, "Cash"),
    bySector: group((r) => r.sector, "Cash & equivalents"),
    byType: group((r) => typeName[r.kind] ?? r.kind, "Cash"),
  };
}

export function incomeStats(inp: AnalyticsInput, holdings: ReturnType<typeof buildHoldings>) {
  const { out, today, secs } = inp;
  const year = today.slice(0, 4);
  const priorYear = String(Number(year) - 1);
  const ttmFrom = addDays(today, -365);
  const sumIf = (f: (d: string) => boolean, kind?: string) => out.income.filter((i) => f(i.date) && (!kind || i.kind === kind)).reduce((a, i) => a.plus(i.amount), ZERO);
  const months = new Map<string, { dividend: Decimal; cashYield: Decimal }>();
  for (const i of out.income) {
    const k = i.date.slice(0, 7);
    const cur = months.get(k) ?? { dividend: ZERO, cashYield: ZERO };
    if (i.kind === "cash_yield") cur.cashYield = cur.cashYield.plus(i.amount);
    else cur.dividend = cur.dividend.plus(i.amount);
    months.set(k, cur);
  }
  const bySec = new Map<string, { ytd: Decimal; ttm: Decimal; total: Decimal; kind: string }>();
  for (const i of out.income) {
    const k = i.securityKey ?? "SWEEP_INTEREST";
    const cur = bySec.get(k) ?? { ytd: ZERO, ttm: ZERO, total: ZERO, kind: i.kind };
    cur.total = cur.total.plus(i.amount);
    if (i.date.startsWith(year)) cur.ytd = cur.ytd.plus(i.amount);
    if (i.date > ttmFrom) cur.ttm = cur.ttm.plus(i.amount);
    bySec.set(k, cur);
  }
  const forward = holdings.rows.reduce((a, r) => a.plus(r.estAnnualIncome ?? 0), ZERO);
  // cash yield on the sweep at its 7-day yield where known
  const costBasis = holdings.rows.reduce((a, r) => a.plus(r.cost ?? 0), ZERO);
  return {
    byMonth: [...months].sort().map(([month, v]) => ({ month, dividend: v.dividend.toFixed(2), cashYield: v.cashYield.toFixed(2) })),
    bySecurity: [...bySec].map(([k, v]) => ({ key: k, ticker: k === "SWEEP_INTEREST" ? "Sweep interest" : label(secs, k), kind: v.kind, ytd: v.ytd.toFixed(2), ttm: v.ttm.toFixed(2), total: v.total.toFixed(2) })).sort((a, b) => Number(b.total) - Number(a.total)),
    ytd: sumIf((d) => d.startsWith(year)).toFixed(2),
    priorYtd: sumIf((d) => d.startsWith(priorYear) && d.slice(5) <= today.slice(5)).toFixed(2),
    priorYear: sumIf((d) => d.startsWith(priorYear)).toFixed(2),
    dividendsYtd: sumIf((d) => d.startsWith(year), "dividend").toFixed(2),
    cashYieldYtd: sumIf((d) => d.startsWith(year), "cash_yield").toFixed(2),
    ttm: sumIf((d) => d > ttmFrom).toFixed(2),
    forwardAnnual: forward.toFixed(2),
    portfolioYield: ratio(forward, holdings.total),
    yieldOnCost: ratio(forward, costBasis),
    firstIncomeDate: out.income[0]?.date ?? null,
  };
}

export interface PerfPoint {
  date: string;
  value: number;
  contributions: number;
  twrIndex: number;
  [bench: string]: number | string | null;
}

export function performance(inp: AnalyticsInput) {
  const { out, book, today, benchmarks } = inp;
  const spyDates = (benchmarks.get("SPY") ?? []).map((b) => b.date);
  const start = out.timeline[0]?.date ?? today;
  const cal = tradingCalendar(start, today, spyDates.length ? [...spyDates, today] : []);
  const val = buildValuation(out.timeline, out.flows, book, cal, today);
  const rets = dailyReturns(val);
  const idx = new Map<string, number>();
  let acc = 1;
  for (const r of rets) idx.set(r.date, (acc *= 1 + r.r));

  const benchIdx = new Map<string, Map<string, number>>();
  const benchRets = new Map<string, DailyReturn[]>();
  for (const [sym, closes] of benchmarks) {
    const from = closes.filter((c) => c.date <= start).at(-1) ?? closes[0];
    const m = new Map<string, number>();
    if (from) for (const c of closes) if (c.date >= from.date) m.set(c.date, c.close.div(from.close).toNumber());
    benchIdx.set(sym, m);
    benchRets.set(sym, priceReturns(closes));
  }
  let contrib = 0;
  const flowByDate = new Map<string, number>();
  for (const f of out.flows) flowByDate.set(f.date, (flowByDate.get(f.date) ?? 0) + flowValue(f, book).amount.toNumber());
  const series: PerfPoint[] = val.map((v) => {
    contrib += v.flow.toNumber();
    const p: PerfPoint = { date: v.date, value: v.value.toNumber(), contributions: contrib, twrIndex: idx.get(v.date) ?? 1 };
    for (const [sym, m] of benchIdx) p[sym] = m.get(v.date) ?? closeIndexOn(m, v.date);
    return p;
  });

  const year = today.slice(0, 4);
  const windows: Record<string, string | null> = {
    "1M": addDays(today, -30), "3M": addDays(today, -91), YTD: `${Number(year) - 1}-12-31`, "1Y": addDays(today, -365), ITD: null,
  };
  const periods = Object.entries(windows).map(([name, from]) => {
    const effectiveFrom = from && from < start ? null : from;
    const r: Record<string, number | null | string> = { name, from: effectiveFrom ?? start, partial: from !== null && from < start ? "since inception" : "" };
    r.portfolio = twr(rets, effectiveFrom, today);
    for (const [sym, closes] of benchmarks) {
      const a = closeOn(closes, effectiveFrom ?? addDays(start, -1)) ?? closes.find((c) => c.date >= start)?.close ?? null;
      const b = closeOn(closes, today);
      r[sym] = a && b ? b.div(a).minus(1).toNumber() : null;
    }
    return r;
  });
  const itdDays = val.length ? daysBetween(start, today) : 0;
  const itd = twr(rets);

  // XIRR from the investor's perspective: contributions negative, ending value positive
  const end = val.at(-1);
  const flowsCF = out.flows.map((f) => ({ date: f.date, amount: -flowValue(f, book).amount.toNumber() }));
  const xirrITD = end ? xirr([...flowsCF, { date: end.date, amount: end.value.toNumber() }]) : null;
  const ytdStart = `${Number(year) - 1}-12-31`;
  const startVal = val.filter((v) => v.date <= ytdStart).at(-1);
  const xirrYTD = end && startVal ? xirr([{ date: ytdStart, amount: -startVal.value.toNumber() }, ...flowsCF.filter((f) => f.date > ytdStart), { date: end.date, amount: end.value.toNumber() }]) : xirrITD;

  const risk: RiskStats = riskStats(rets, inp.riskFreeRate);
  const vsSpy = alphaBeta(rets, benchRets.get("SPY") ?? [], inp.riskFreeRate);
  const vsQqq = alphaBeta(rets, benchRets.get("QQQ") ?? [], inp.riskFreeRate);
  const monthly = [...monthlyReturns(rets)].map(([month, r]) => ({ month, r }));
  const benchMonthly = Object.fromEntries([...benchRets].map(([sym, r]) => [sym, Object.fromEntries(monthlyReturns(r))]));
  const missing = [...new Set(val.flatMap((v) => v.missing))];
  return {
    series, periods, itd, itdAnnualized: itd !== null && itdDays >= 365 ? annualize(itd, itdDays) : null, itdDays,
    xirrITD, xirrYTD, risk, vsSpy, vsQqq, monthly, benchMonthly, missingPriceKeys: missing,
    inception: start, valuationDays: val.length,
    lastValue: end ? end.value.toFixed(2) : null,
    estimatedFlows: out.flows.filter((f) => flowValue(f, book).estimated).length,
  };
}

function closeIndexOn(m: Map<string, number>, d: string): number | null {
  let best: string | null = null;
  for (const k of m.keys()) if (k <= d && (!best || k > best)) best = k;
  return best ? m.get(best)! : null;
}

export function realizedStats(inp: AnalyticsInput, holdings: ReturnType<typeof buildHoldings>) {
  const { out, today, secs, txns } = inp;
  const year = today.slice(0, 4);
  const closures = out.closures.filter((c) => !inp.book.fixed.has(c.securityKey) && secs.get(c.securityKey)?.kind !== "mmf");
  const ytd = closures.filter((c) => c.closeDate.startsWith(year));
  const sum = (cs: typeof closures, term?: "short" | "long") => cs.filter((c) => (!term || c.term === term) && c.gain).reduce((a, c) => a.plus(c.gain!), ZERO);
  const bySec = new Map<string, { short: Decimal; long: Decimal; proceeds: Decimal; cost: Decimal; estimated: boolean; unknown: boolean }>();
  for (const c of ytd) {
    const cur = bySec.get(c.securityKey) ?? { short: ZERO, long: ZERO, proceeds: ZERO, cost: ZERO, estimated: false, unknown: false };
    if (c.gain) cur[c.term] = cur[c.term].plus(c.gain);
    cur.proceeds = cur.proceeds.plus(c.proceeds);
    cur.cost = cur.cost.plus(c.cost ?? 0);
    cur.estimated ||= c.costEstimated;
    cur.unknown ||= c.cost === null;
    bySec.set(c.securityKey, cur);
  }
  const bySecurity = [...bySec].map(([k, v]) => ({ key: k, ticker: label(secs, k), short: v.short.toFixed(2), long: v.long.toFixed(2), total: v.short.plus(v.long).toFixed(2), proceeds: v.proceeds.toFixed(2), cost: v.cost.toFixed(2), estimated: v.estimated, unknown: v.unknown }))
    .sort((a, b) => Number(b.total) - Number(a.total));

  // tax-loss harvesting: lot-level unrealized losses
  const recentBuy = (key: string) => txns.some((t) => t.securityKey === key && (t.action === "BUY" || t.action === "REINVEST") && t.tradeDate > addDays(today, -31) && t.tradeDate <= today);
  const tlh = holdings.rows.filter((r) => r.kind !== "mmf" && r.kind !== "option").flatMap((r) => r.lots.filter((l) => l.unrealized !== null && Number(l.unrealized) < 0).map((l) => ({
    key: r.key, ticker: r.ticker, lotKey: l.key, openDate: l.openDate, openDateAssumed: l.openDateAssumed, qty: l.qty, cost: l.cost, value: l.value,
    loss: l.unrealized!, term: l.term, washRisk: recentBuy(r.key), costEstimated: l.costEstimated,
  }))).sort((a, b) => Number(a.loss) - Number(b.loss));

  const turningLong = holdings.rows.flatMap((r) => r.lots.filter((l) => l.daysToLongTerm !== null && l.daysToLongTerm <= 90).map((l) => ({
    ticker: r.ticker, lotKey: l.key, openDate: l.openDate!, longTermOn: addDays(addYears(l.openDate!, 1), 1), days: l.daysToLongTerm!, qty: l.qty, unrealized: l.unrealized,
  }))).sort((a, b) => a.days - b.days);

  const exp = (kind: "fee" | "tax", f: (d: string) => boolean) => out.expenses.filter((e) => e.kind === kind && f(e.date)).reduce((a, e) => a.plus(e.amount), ZERO).toFixed(2);
  const groups = groupByCloseTxn(closures);
  return {
    ytd: {
      short: sum(ytd, "short").toFixed(2), long: sum(ytd, "long").toFixed(2), total: sum(ytd).toFixed(2),
      estimatedCount: ytd.filter((c) => c.costEstimated).length, unknownCount: ytd.filter((c) => c.cost === null).length,
      washCount: ytd.filter((c) => c.washSale).length,
    },
    bySecurity, tlh, turningLong,
    winners: groups.filter((g) => g.gain !== null && Number(g.gain) > 0).sort((a, b) => Number(b.gain) - Number(a.gain)).slice(0, 10),
    losers: groups.filter((g) => g.gain !== null && Number(g.gain) < 0).sort((a, b) => Number(a.gain) - Number(b.gain)).slice(0, 10),
    closures: closures.map((c) => ({
      lotKey: c.lotKey, ticker: label(secs, c.securityKey), closeDate: c.closeDate, openDate: c.openDate, kind: c.kind, qty: c.qty.toFixed(),
      proceeds: c.proceeds.toFixed(2), cost: m2(c.cost), gain: m2(c.gain), term: c.term, termAssumed: c.termAssumed,
      costEstimated: c.costEstimated, washSale: c.washSale,
    })).sort((a, b) => (a.closeDate < b.closeDate ? 1 : -1)),
    fees: { ytd: exp("fee", (d) => d.startsWith(year)), all: exp("fee", () => true) },
    taxes: { ytd: exp("tax", (d) => d.startsWith(year)), all: exp("tax", () => true) },
  };
}

function groupByCloseTxn(closures: EngineOutput["closures"]) {
  const m = new Map<string, { key: string; date: string; qty: Decimal; proceeds: Decimal; gain: Decimal | null; estimated: boolean }>();
  for (const c of closures) {
    const id = `${c.closeTxnId}|${c.securityKey}`;
    const cur = m.get(id) ?? { key: c.securityKey, date: c.closeDate, qty: ZERO, proceeds: ZERO, gain: ZERO, estimated: false };
    cur.qty = cur.qty.plus(c.qty);
    cur.proceeds = cur.proceeds.plus(c.proceeds);
    cur.gain = cur.gain === null || c.gain === null ? null : cur.gain.plus(c.gain);
    cur.estimated ||= c.costEstimated;
    m.set(id, cur);
  }
  return [...m.values()].map((g) => ({ key: g.key, date: g.date, qty: g.qty.toFixed(), proceeds: g.proceeds.toFixed(2), gain: m2(g.gain), estimated: g.estimated }));
}

export function activityStats(inp: AnalyticsInput, perf: ReturnType<typeof performance>) {
  const { txns, out, secs, book } = inp;
  const isTradable = (k: string | null) => !!k && !book.fixed.has(k) && secs.get(k)?.kind !== "mmf";
  const buys = txns.filter((t) => t.action === "BUY" && isTradable(t.securityKey));
  const sells = txns.filter((t) => t.action === "SELL" && isTradable(t.securityKey));
  const buy$ = buys.reduce((a, t) => a.plus(t.amount?.abs() ?? 0), ZERO);
  const sell$ = sells.reduce((a, t) => a.plus(t.amount?.abs() ?? 0), ZERO);
  const avgValue = perf.series.length ? perf.series.reduce((a, p) => a + p.value, 0) / perf.series.length : 0;
  const days = Math.max(1, perf.itdDays);
  const turnover = avgValue > 0 ? Decimal.min(buy$, sell$).toNumber() / avgValue : null;
  const dated = out.closures.filter((c) => c.openDate && isTradable(c.securityKey));
  const avgHold = dated.length ? dated.reduce((a, c) => a + daysBetween(c.openDate!, c.closeDate), 0) / dated.length : null;
  const groups = groupByCloseTxn(out.closures.filter((c) => isTradable(c.securityKey)));
  const decided = groups.filter((g) => g.gain !== null);
  const flows = out.flows.map((f) => {
    const v = flowValue(f, book);
    return { date: f.date, kind: f.kind, amount: v.amount.toFixed(2), estimated: v.estimated, ticker: f.securityKey ? label(secs, f.securityKey) : null, quantity: f.quantity?.toFixed() ?? null, counterparty: f.counterparty, description: f.description };
  }).sort((a, b) => (a.date < b.date ? 1 : -1));
  const year = inp.today.slice(0, 4);
  const net = (f: (d: string) => boolean) => flows.filter((x) => f(x.date)).reduce((a, x) => a.plus(x.amount), ZERO).toFixed(2);
  return {
    buys: buys.length, sells: sells.length, buyVolume: buy$.toFixed(2), sellVolume: sell$.toFixed(2),
    turnover, turnoverAnnualized: turnover !== null ? (turnover * 365) / days : null,
    avgHoldingDays: avgHold, winRate: decided.length ? decided.filter((g) => Number(g.gain) > 0).length / decided.length : null,
    closedTrades: decided.length,
    flows, netContribYtd: net((d) => d.startsWith(year)), netContribItd: net(() => true),
    deposits: flows.filter((f) => f.kind === "deposit").reduce((a, x) => a.plus(x.amount), ZERO).toFixed(2),
  };
}

export function optionsStats(inp: AnalyticsInput, holdings: ReturnType<typeof buildHoldings>) {
  const { secs, today } = inp;
  const sharesByUnderlying = new Map<string, Decimal>();
  for (const r of holdings.rows) if (r.kind === "stock" || r.kind === "etf") sharesByUnderlying.set(r.ticker, (sharesByUnderlying.get(r.ticker) ?? ZERO).plus(r.qty));
  const underlyingPrice = (u: string) => {
    const r = holdings.rows.find((x) => x.ticker === u && x.kind !== "option");
    if (r?.price) return new Decimal(r.price);
    const key = [...secs.values()].find((s) => s.ticker === u && s.kind !== "option")?.key;
    return key ? priceOf(inp.book, key, today, true) : null;
  };
  return holdings.rows.filter((r) => r.kind === "option").map((r) => {
    const s = secs.get(r.key)!;
    const qty = new Decimal(r.qty);
    const contracts = qty.abs();
    const premium = r.cost ? new Decimal(r.cost).neg() : null; // short: cost is −premium
    const S = s.underlying ? underlyingPrice(s.underlying) : null;
    const K = s.strike ? new Decimal(s.strike) : null;
    let moneyness: "ITM" | "ATM" | "OTM" | null = null;
    if (S && K) {
      const diff = s.putCall === "C" ? S.minus(K) : K.minus(S);
      moneyness = diff.abs().div(K).lt("0.005") ? "ATM" : diff.isPos() ? "ITM" : "OTM";
    }
    const shares = s.underlying ? sharesByUnderlying.get(s.underlying) ?? ZERO : ZERO;
    const required = contracts.times(s.multiplier);
    return {
      key: r.key, label: r.ticker, underlying: s.underlying, putCall: s.putCall, strike: s.strike, expiry: s.expiry,
      dte: s.expiry ? daysBetween(today, s.expiry) : null, qty: r.qty, side: qty.isNeg() ? "short" : "long",
      premium: m2(premium), mark: r.price, markSource: r.priceSource, value: r.value, pl: r.unrealized,
      underlyingPrice: S?.toFixed(2) ?? null, moneyness,
      distancePct: S && K ? K.minus(S).div(S).toNumber() : null,
      coverage: s.putCall === "C" && qty.isNeg() ? { sharesHeld: shares.toFixed(), sharesRequired: required.toFixed(), covered: shares.gte(required) } : null,
    };
  });
}

export function buildDashboard(inp: AnalyticsInput) {
  const holdings = buildHoldings(inp);
  const perf = performance(inp);
  const income = incomeStats(inp, holdings);
  const realized = realizedStats(inp, holdings);
  const activity = activityStats(inp, perf);
  const costBasis = holdings.rows.filter((r) => r.costComplete).reduce((a, r) => a.plus(r.cost ?? 0), ZERO);
  const valueWithCost = holdings.rows.filter((r) => r.costComplete).reduce((a, r) => a.plus(r.value), ZERO);
  const unrealized = valueWithCost.minus(costBasis);
  const dayChange = holdings.rows.reduce((a, r) => a.plus(r.dayChange ?? 0), ZERO);
  const hasDayChange = holdings.rows.some((r) => r.dayChange !== null);
  const priceSources = holdings.rows.reduce<Record<string, number>>((a, r) => ({ ...a, [r.priceSource]: (a[r.priceSource] ?? 0) + 1 }), {});
  return {
    today: inp.today,
    overview: {
      totalValue: holdings.total.toFixed(2), securitiesValue: holdings.securitiesValue.toFixed(2), cash: holdings.cash.toFixed(2),
      coreCash: holdings.coreCash.toFixed(2), sweep: holdings.poolRows,
      mmfValue: holdings.rows.filter((r) => r.kind === "mmf").reduce((a, r) => a.plus(r.value), ZERO).toFixed(2),
      costBasis: costBasis.toFixed(2), unrealized: unrealized.toFixed(2), unrealizedPct: ratio(unrealized, costBasis),
      incompleteCostPositions: holdings.rows.filter((r) => !r.costComplete).length,
      dayChange: hasDayChange ? dayChange.toFixed(2) : null,
      dayChangePct: hasDayChange ? ratio(dayChange, holdings.total.minus(dayChange)) : null,
      netContribYtd: activity.netContribYtd, netContribItd: activity.netContribItd,
      priceSources,
    },
    holdings: holdings.rows,
    concentration: concentration(holdings.rows, holdings.total, inp.concentrationThreshold),
    allocation: allocation(holdings.rows, holdings.cash, holdings.total),
    income, performance: perf, realized, activity,
    options: optionsStats(inp, holdings),
  };
}

export type Dashboard = ReturnType<typeof buildDashboard>;
