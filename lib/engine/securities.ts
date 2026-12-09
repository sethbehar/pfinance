import { Decimal } from "../money";
import type { ParsedTxn } from "../parsers/transactions";
import type { ParsedPosition } from "../parsers/positions";
import { CASH_KEY, resolveAction, securityKeyFor } from "./keys";
import { DEFAULT_TYPE_MAP, type Action, type CostMethod, type EngineTxn, type SecurityMeta } from "./types";

export interface SecurityInfo extends SecurityMeta {
  ticker: string | null;
  cusip: string | null;
  isin: string | null;
  description: string | null;
  assetClass: string | null;
  assetStrategy: string | null;
  underlying: string | null;
  putCall: string | null;
  strike: string | null;
  fixedPrice: string | null;
  yahooSymbol: string | null;
}

/** stock | etf | mmf | sweep | option | cash | other */
export function inferKind(p: { securityType?: string | null; cusip?: string | null; description?: string | null; assetStrategy?: string | null; option?: unknown; key?: string | null }): string {
  if (p.key === CASH_KEY) return "cash";
  if (p.option) return "option";
  const st = (p.securityType ?? "").toLowerCase();
  const strat = (p.assetStrategy ?? "").toLowerCase();
  if (st === "money market" || strat === "money market funds") return p.cusip ? "mmf" : "sweep";
  if (strat === "cash") return "cash";
  if (/\bETF\b|EXCHANGE TRADED/i.test(p.description ?? "")) return "etf";
  if (st === "stock" || st === "") return "stock";
  return "other";
}

/** Yahoo uses '-' for share classes (BRK.B → BRK-B). */
export function defaultYahooSymbol(kind: string, ticker: string | null, occ?: string | null): string | null {
  if (kind === "option") return occ ?? null;
  if (kind === "cash" || kind === "sweep" || !ticker) return null;
  return ticker.replace(/\./g, "-").toUpperCase();
}

/** Merge security info seen in transactions and positions files (positions win for display fields). */
export function collectSecurities(txns: ParsedTxn[], positions: ParsedPosition[] = [], aliases?: Map<string, string>): Map<string, SecurityInfo> {
  const out = new Map<string, SecurityInfo>();
  const upsert = (key: string, info: Partial<SecurityInfo>) => {
    const cur = out.get(key);
    const merged = { ...(cur ?? {}), ...Object.fromEntries(Object.entries(info).filter(([, v]) => v !== null && v !== undefined)) } as SecurityInfo;
    merged.key = key;
    out.set(key, merged);
  };
  const add = (key: string, kind: string, p: { ticker: string | null; cusip: string | null; description: string; option: ParsedTxn["option"] }, extra: Partial<SecurityInfo> = {}) => {
    const o = p.option;
    upsert(key, {
      key, kind, ticker: o ? o.occ : p.ticker, cusip: p.cusip, description: p.description,
      isOption: !!o, multiplier: o ? o.multiplier : 1, underlying: o?.underlying ?? null, expiry: o?.expiry ?? null,
      putCall: o?.putCall ?? null, strike: o?.strike ?? null, isPool: kind === "sweep",
      fixedPrice: kind === "mmf" || kind === "sweep" || kind === "cash" ? "1" : null,
      yahooSymbol: defaultYahooSymbol(kind, p.ticker, o?.occ), ...extra,
    });
  };
  for (const t of [...txns].sort((a, b) => a.fileSeq - b.fileSeq)) {
    const key = securityKeyFor(t, aliases);
    if (!key) continue;
    const kind = inferKind({ ...t, key });
    // in-kind journal descriptions carry a "FROM (...2222) DIG" suffix: keep the cleaner name if we have one
    const description = t.description.replace(/\s*(FROM|TO)\s*\(\.\.\.\d+\).*$/i, "").replace(/\s+(UNSOLICITED|ROME:).*$/i, "").trim();
    if (out.has(key) && out.get(key)!.description && t.type !== "Buy") {
      add(key, kind, { ...t, description: out.get(key)!.description! });
    } else add(key, kind, { ...t, description });
  }
  for (const p of positions) {
    const key = securityKeyFor(p, aliases);
    if (!key) continue;
    const kind = inferKind({ ...p, key, securityType: null });
    add(key, kind, p, {
      isin: p.isin, assetClass: p.assetClass, assetStrategy: p.assetStrategy,
      costMethod: p.accountingMethod === "Average Cost" ? ("AVERAGE" as CostMethod) : null,
    });
  }
  return out;
}

export interface ToEngineOptions {
  trackedAccount: string;
  mappings?: Map<string, string>;
  aliases?: Map<string, string>;
}

export function toEngineTxn(t: ParsedTxn, id: number | string, opts: ToEngineOptions): EngineTxn {
  const n = (s: string | null) => (s === null ? null : new Decimal(s));
  return {
    id,
    account: t.accountNumber,
    scope: t.accountNumber === opts.trackedAccount ? "portfolio" : "lot_history",
    securityKey: securityKeyFor(t, opts.aliases),
    tradeDate: t.tradeDate,
    rawType: t.type,
    action: resolveAction(t.type, opts.mappings ?? new Map(), DEFAULT_TYPE_MAP) as Action,
    quantity: n(t.quantity),
    price: n(t.price),
    amount: n(t.amount),
    taxWithheld: n(t.taxWithheld),
    description: t.description,
    fileSeq: t.fileSeq,
    uid: `${t.fingerprint}:${t.occurrenceIndex}`,
  };
}

/**
 * Accounts other than the tracked one are kept ONLY when they are the counterparty
 * of an in-kind journal into the tracked account (lot history). Everything else is skipped.
 */
export function lotHistoryAccounts(txns: ParsedTxn[], trackedAccount: string): Set<string> {
  const s = new Set<string>();
  for (const t of txns) {
    if (t.accountNumber !== trackedAccount || t.type !== "Journal") continue;
    if (!t.quantity || new Decimal(t.quantity).isZero()) continue;
    const m = t.description.match(/\bFROM\s*\((\.\.\.\d+)\)/i);
    if (m) s.add(m[1]);
  }
  return s;
}
