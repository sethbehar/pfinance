import Decimal from "decimal.js";

// High precision; money is rounded only for display/storage (numeric(14,2)).
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type Dec = Decimal;

export const ZERO = new Decimal(0);
export const ONE = new Decimal(1);

/** Decimal from a stored/normalised decimal string, number-free. null/undefined → 0. */
export function D(v: string | number | Decimal | null | undefined): Decimal {
  if (v === null || v === undefined || v === "") return ZERO;
  return new Decimal(v);
}

/** null-preserving variant. */
export function Dn(v: string | Decimal | null | undefined): Decimal | null {
  if (v === null || v === undefined || v === "") return null;
  return new Decimal(v);
}

/**
 * Parse a broker numeric cell: strips quotes, thousands separators, $ and spaces,
 * handles parentheses negatives. Empty string → null (NOT zero).
 * Returns a canonical decimal string (no exponent) or null.
 */
export function parseNum(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (s === "" || s === "-" || s.toLowerCase() === "n/a") return null;
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$,\s]/g, "");
  if (s.endsWith("%")) s = s.slice(0, -1);
  if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(s)) {
    throw new Error(`Not a number: "${raw}"`);
  }
  let d = new Decimal(s);
  if (neg) d = d.neg();
  return d.toFixed();
}

export const round2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const toMoney = (d: Decimal) => round2(d).toFixed(2);
export const toQty = (d: Decimal) => d.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed();

export function sum(items: Decimal[]): Decimal {
  return items.reduce((a, b) => a.plus(b), ZERO);
}

/** Display helpers (UI only). */
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function fmtUSD(v: string | number | Decimal | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  // Intl needs a number; rounding to cents first makes this exact for display.
  return usd.format(Number(new Decimal(v).toDecimalPlaces(2).toFixed(2)));
}
export function fmtQty(v: string | number | Decimal | null | undefined, dp = 5): string {
  if (v === null || v === undefined || v === "") return "—";
  const d = new Decimal(v).toDecimalPlaces(dp);
  const [i, f] = d.abs().toFixed().split(".");
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (d.isNeg() ? "-" : "") + int + (f ? "." + f : "");
}
export function fmtPct(v: number | null | undefined, dp = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return (v * 100).toFixed(dp) + "%";
}
