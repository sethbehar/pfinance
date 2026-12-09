import { thirdFriday, type ISODate } from "../dates";
import { Decimal } from "../money";

export interface OptionSymbol {
  underlying: string;
  expiry: ISODate;
  putCall: "C" | "P";
  strike: string; // canonical decimal string, e.g. "170"
  multiplier: number;
  /** OCC-style symbol as used by Yahoo, e.g. ACME270319C00050000 */
  occ: string;
  /** true when the expiry day was inferred (ticker only had month/year) */
  expiryInferred: boolean;
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

export function buildOcc(underlying: string, expiry: ISODate, pc: "C" | "P", strike: string): string {
  const [y, m, d] = expiry.split("-");
  const k = new Decimal(strike).times(1000).toDecimalPlaces(0).toFixed().padStart(8, "0");
  return `${underlying.toUpperCase()}${y.slice(2)}${m}${d}${pc}${k}`;
}

function make(underlying: string, yy: string, mm: number, dd: number | null, pc: string, strikeRaw: string): OptionSymbol {
  const year = 2000 + Number(yy.length === 4 ? Number(yy) - 2000 : yy);
  const expiry = dd ? `${year}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}` : thirdFriday(year, mm);
  const putCall = pc.toUpperCase().startsWith("C") ? "C" : "P";
  const strike = new Decimal(strikeRaw.replace(/[$,]/g, "")).toFixed();
  return {
    underlying: underlying.toUpperCase(),
    expiry,
    putCall,
    strike,
    multiplier: 100,
    occ: buildOcc(underlying, expiry, putCall, strike),
    expiryInferred: !dd,
  };
}

const SYM = "([A-Z][A-Z0-9.\\-]{0,9})";

/** Transactions Description: "CALL ACME 03/19/27 50 ACME CORP ..." */
const RE_DESC = new RegExp(`^\\s*(CALL|PUT)\\s+${SYM}\\s+(\\d{1,2})/(\\d{1,2})/(\\d{2,4})\\s+\\$?([\\d,]+(?:\\.\\d+)?)`, "i");
/** Positions Ticker/Description: "ACME CALL 03/19/27 $50.00" (also matches "ACME CORP CALL 03/19/27 $50.00" via underlying arg) */
const RE_POS = new RegExp(`^\\s*${SYM}\\s+(CALL|PUT)\\s+(\\d{1,2})/(\\d{1,2})/(\\d{2,4})\\s+\\$?([\\d,]+(?:\\.\\d+)?)\\s*$`, "i");
/** Transactions Ticker: "ACME MAR 27 CALL 50.00" */
const RE_TXN_TICKER = new RegExp(`^\\s*${SYM}\\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\\s+(\\d{2})\\s+(CALL|PUT)\\s+\\$?([\\d,]+(?:\\.\\d+)?)\\s*$`, "i");
/** OCC: ACME270319C00050000 */
const RE_OCC = /^\s*([A-Z][A-Z0-9.]{0,5})\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})\s*$/i;

/**
 * Normalise any of the observed option formats to one canonical symbol.
 * Prefer the full date from the Description (transactions) over the ticker,
 * which only carries month/year.
 */
export function parseOption(ticker?: string | null, description?: string | null): OptionSymbol | null {
  const t = (ticker ?? "").trim();
  const desc = (description ?? "").trim();
  let m = desc.match(RE_DESC);
  if (m) return make(m[2], m[5], Number(m[3]), Number(m[4]), m[1], m[6]);
  m = t.match(RE_POS);
  if (m) return make(m[1], m[5], Number(m[3]), Number(m[4]), m[2], m[6]);
  m = t.match(RE_OCC);
  if (m) return make(m[1], m[2], Number(m[3]), Number(m[4]), m[5], String(Number(m[6]) / 1000));
  m = t.match(RE_TXN_TICKER);
  if (m) return make(m[1], m[3], MONTHS[m[2].toUpperCase()], null, m[4], m[5]);
  return null;
}

export function describeOption(o: OptionSymbol): string {
  const [y, m, d] = o.expiry.split("-");
  return `${o.underlying} ${m}/${d}/${y.slice(2)} ${o.strike} ${o.putCall === "C" ? "CALL" : "PUT"}`;
}
