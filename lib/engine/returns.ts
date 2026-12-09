/**
 * Return and risk statistics. Inputs are exact Decimals (values and flows); ratios are
 * computed as float64, which is appropriate for percentages (money itself is never a float).
 */
import { Decimal } from "../money";
import { addDays, daysBetween, type ISODate } from "../dates";

export interface ValuationPoint {
  date: ISODate;
  /** end-of-day total value (securities + cash) */
  value: Decimal;
  /** external flow on this date (+ in, − out), assumed at the START of the day */
  flow: Decimal;
}

export interface DailyReturn {
  date: ISODate;
  r: number;
}

/** r_t = V_t / (V_{t−1} + F_t) − 1  (flows at start of day; handles inception when V_{t−1}=0). */
export function dailyReturns(series: ValuationPoint[]): DailyReturn[] {
  const out: DailyReturn[] = [];
  for (let i = 0; i < series.length; i++) {
    const prev = i === 0 ? new Decimal(0) : series[i - 1].value;
    const base = prev.plus(series[i].flow);
    if (base.lte(0)) continue;
    out.push({ date: series[i].date, r: series[i].value.div(base).minus(1).toNumber() });
  }
  return out;
}

/** Chain-linked time-weighted return over the returns strictly after `from` up to `to`. */
export function twr(returns: DailyReturn[], from?: ISODate | null, to?: ISODate | null): number | null {
  const rs = returns.filter((x) => (!from || x.date > from) && (!to || x.date <= to));
  if (!rs.length) return null;
  return rs.reduce((acc, x) => acc * (1 + x.r), 1) - 1;
}

export function annualize(total: number, days: number): number | null {
  if (days <= 0) return null;
  return Math.pow(1 + total, 365 / days) - 1;
}

export interface CashFlow {
  date: ISODate;
  amount: number;
}

/** XIRR (Excel convention: actual/365). Newton with bisection fallback. */
export function xirr(flows: CashFlow[], guess = 0.1): number | null {
  const cf = flows.filter((f) => f.amount !== 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (cf.length < 2 || !cf.some((f) => f.amount > 0) || !cf.some((f) => f.amount < 0)) return null;
  const d0 = cf[0].date;
  const t = cf.map((f) => daysBetween(d0, f.date) / 365);
  const npv = (r: number) => cf.reduce((s, f, i) => s + f.amount / Math.pow(1 + r, t[i]), 0);
  const dnpv = (r: number) => cf.reduce((s, f, i) => s - (t[i] * f.amount) / Math.pow(1 + r, t[i] + 1), 0);
  let r = guess;
  for (let i = 0; i < 100; i++) {
    const v = npv(r);
    const d = dnpv(r);
    if (!Number.isFinite(v) || !Number.isFinite(d) || d === 0) break;
    const next = r - v / d;
    if (!Number.isFinite(next) || next <= -0.999999) break;
    if (Math.abs(next - r) < 1e-10) return next;
    r = next;
  }
  // bisection on [-0.9999, 100]
  let lo = -0.9999;
  let hi = 100;
  let flo = npv(lo);
  const fhi = npv(hi);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-9) return mid;
    if (flo * fm < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
function stdev(x: number[]): number {
  if (x.length < 2) return 0;
  const m = mean(x);
  return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
}

export interface RiskStats {
  days: number;
  annualizedReturn: number | null;
  annualizedVol: number | null;
  sharpe: number | null;
  sortino: number | null;
  maxDrawdown: number;
  maxDrawdownPeak: ISODate | null;
  maxDrawdownTrough: ISODate | null;
  maxDrawdownRecovery: ISODate | null;
  currentDrawdown: number;
}

/** Daily-return based risk statistics (252 trading days/year). `rf` is an annual rate. */
export function riskStats(returns: DailyReturn[], rf: number): RiskStats {
  const r = returns.map((x) => x.r);
  const rfD = Math.pow(1 + rf, 1 / 252) - 1;
  const n = r.length;
  const vol = n > 1 ? stdev(r) * Math.sqrt(252) : null;
  const excess = r.map((x) => x - rfD);
  const annRet = n ? Math.pow(r.reduce((a, x) => a * (1 + x), 1), 252 / n) - 1 : null;
  const sharpe = vol && vol > 0 ? (mean(excess) * 252) / vol : null;
  const downside = excess.filter((x) => x < 0);
  const dd = downside.length ? Math.sqrt(downside.reduce((a, x) => a + x * x, 0) / n) * Math.sqrt(252) : null;
  const sortino = dd && dd > 0 ? (mean(excess) * 252) / dd : null;

  let idx = 1;
  let peak = 1;
  let peakDate: ISODate | null = returns[0] ? addDays(returns[0].date, -1) : null;
  let maxDD = 0;
  let mddPeak: ISODate | null = null;
  let mddTrough: ISODate | null = null;
  let mddRecovery: ISODate | null = null;
  let inMdd = false;
  for (const x of returns) {
    idx *= 1 + x.r;
    if (idx >= peak) {
      if (inMdd && !mddRecovery) mddRecovery = x.date;
      peak = idx;
      peakDate = x.date;
      inMdd = false;
    }
    const d = idx / peak - 1;
    if (d < maxDD) {
      maxDD = d;
      mddPeak = peakDate;
      mddTrough = x.date;
      mddRecovery = null;
      inMdd = true;
    }
  }
  return {
    days: n, annualizedReturn: annRet, annualizedVol: vol, sharpe, sortino,
    maxDrawdown: maxDD, maxDrawdownPeak: mddPeak, maxDrawdownTrough: mddTrough, maxDrawdownRecovery: mddRecovery,
    currentDrawdown: idx / peak - 1,
  };
}

/** Beta (cov/var) and Jensen's alpha (annualised) vs a benchmark, on overlapping dates. */
export function alphaBeta(portfolio: DailyReturn[], bench: DailyReturn[], rf: number): { alpha: number | null; beta: number | null; correlation: number | null; n: number } {
  const bm = new Map(bench.map((b) => [b.date, b.r]));
  const pairs = portfolio.filter((p) => bm.has(p.date)).map((p) => [p.r, bm.get(p.date)!] as const);
  const n = pairs.length;
  if (n < 10) return { alpha: null, beta: null, correlation: null, n };
  const px = pairs.map((p) => p[0]);
  const bx = pairs.map((p) => p[1]);
  const mp = mean(px);
  const mb = mean(bx);
  const cov = pairs.reduce((a, [p, b]) => a + (p - mp) * (b - mb), 0) / (n - 1);
  const varB = bx.reduce((a, b) => a + (b - mb) ** 2, 0) / (n - 1);
  const beta = varB > 0 ? cov / varB : null;
  const rfD = Math.pow(1 + rf, 1 / 252) - 1;
  const alpha = beta === null ? null : (mp - rfD - beta * (mb - rfD)) * 252;
  const sp = stdev(px);
  const sb = stdev(bx);
  return { alpha, beta, correlation: sp && sb ? cov / (sp * sb) : null, n };
}

/** Monthly TWR: { "2026-07": 0.034, ... } */
export function monthlyReturns(returns: DailyReturn[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of returns) {
    const k = x.date.slice(0, 7);
    m.set(k, ((m.get(k) ?? 0) + 1) * (1 + x.r) - 1);
  }
  return m;
}

/** Price-only daily returns for a benchmark close series. */
export function priceReturns(closes: { date: ISODate; close: Decimal }[]): DailyReturn[] {
  const out: DailyReturn[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1].close.isZero()) continue;
    out.push({ date: closes[i].date, r: closes[i].close.div(closes[i - 1].close).minus(1).toNumber() });
  }
  return out;
}
