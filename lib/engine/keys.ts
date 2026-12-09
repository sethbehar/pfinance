import type { OptionSymbol } from "../parsers/options";

export const CASH_KEY = "CASH:USD";
const CASH_CUSIPS = new Set(["0USDPRAA7"]);

export interface KeyInput {
  cusip?: string | null;
  ticker?: string | null;
  option?: OptionSymbol | null;
  description?: string | null;
}

/**
 * Security identity: options by canonical OCC symbol (the two files disagree on CUSIP
 * presence), otherwise CUSIP, otherwise ticker. Aliases (old key → new key) are applied last.
 */
export function securityKeyFor(r: KeyInput, aliases?: Map<string, string>): string | null {
  let key: string | null = null;
  if (r.option) key = `OPT:${r.option.occ}`;
  else if (r.cusip && CASH_CUSIPS.has(r.cusip.toUpperCase())) key = CASH_KEY;
  else if (r.cusip) key = `CUSIP:${r.cusip.toUpperCase()}`;
  else if (r.ticker) key = `TICKER:${r.ticker.toUpperCase()}`;
  if (!aliases || aliases.size === 0) return key;
  const candidates = [
    key,
    r.ticker ? `TICKER:${r.ticker.toUpperCase()}` : null,
    r.description ? `DESC:${r.description.replace(/\s+/g, " ").trim().toUpperCase()}` : null,
  ];
  for (const c of candidates) if (c && aliases.has(c)) return aliases.get(c)!;
  return key;
}

/** "FROM (...2222) DIG" / "TO (...2222) DIG" → { dir, account } */
export function parseCounterparty(description: string): { dir: "from" | "to"; account: string } | null {
  const m = description.match(/\b(FROM|TO)\s*\((\.\.\.\d+)\)/i);
  return m ? { dir: m[1].toUpperCase() === "FROM" ? "from" : "to", account: m[2] } : null;
}

export function resolveAction(rawType: string, mappings: Map<string, string>, defaults: Record<string, string>): string {
  return mappings.get(rawType) ?? defaults[rawType] ?? "UNCLASSIFIED";
}
