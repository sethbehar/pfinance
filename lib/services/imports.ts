import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { Decimal, ZERO } from "../money";
import * as s from "../db/schema";
import type { DB } from "../db/types";
import { parseTransactionsCsv, type ParsedTxn } from "../parsers/transactions";
import { parsePositionsCsv } from "../parsers/positions";
import { collectSecurities, lotHistoryAccounts, toEngineTxn, type SecurityInfo } from "../engine/securities";
import { CASH_KEY, resolveAction, securityKeyFor } from "../engine/keys";
import { computePortfolio } from "../engine/portfolio";
import { reconcile, type ReconRow } from "../engine/reconcile";
import { DEFAULT_TYPE_MAP, type EngineOutput } from "../engine/types";
import { getSettings, getTypeMappings, loadEngineState, toSecurityMeta } from "./load";
import { recalculate } from "./recalc";

export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** Other-account rows kept as lot history: security movements only (no cash, income or sweep). */
const LOT_ACTIONS = new Set(["BUY", "SELL", "REINVEST", "JOURNAL", "TRANSFER_IN", "TRANSFER_OUT"]);

type Disposition = "new" | "duplicate" | "skipped_other_account" | "lot_history_new" | "lot_history_duplicate";

export interface PreviewRow {
  rowNumber: number;
  tradeDate: string;
  account: string;
  type: string;
  action: string;
  ticker: string | null;
  quantity: string | null;
  amount: string | null;
  description: string;
  disposition: Disposition;
}

export interface PositionChange {
  securityKey: string;
  label: string;
  before: string;
  after: string;
  delta: string;
}

export interface TxnPreview {
  kind: "transactions";
  filename: string;
  fileSha256: string;
  fileAlreadyImported: boolean;
  rowsTotal: number;
  parseErrors: { rowNumber: number; message: string }[];
  counts: { new: number; duplicate: number; skippedOtherAccount: number; lotHistoryNew: number; lotHistoryDuplicate: number };
  accounts: { account: string; rows: number; disposition: "tracked" | "lot_history" | "skipped" }[];
  unclassified: { type: string; count: number }[];
  onlyOtherAccounts: boolean;
  minDate: string | null;
  maxDate: string | null;
  rows: PreviewRow[];
  positionChanges: PositionChange[];
  newWarnings: string[];
}

interface Analysis {
  preview: TxnPreview;
  parsed: ParsedTxn[];
  toInsert: { t: ParsedTxn; scope: "portfolio" | "lot_history" }[];
}

async function existingKeys(db: DB, parsed: ParsedTxn[]): Promise<Set<string>> {
  const fps = [...new Set(parsed.map((p) => p.fingerprint))];
  const out = new Set<string>();
  for (let i = 0; i < fps.length; i += 500) {
    const rows = await db.select({ fp: s.transactions.fingerprint, occ: s.transactions.occurrenceIndex }).from(s.transactions).where(inArray(s.transactions.fingerprint, fps.slice(i, i + 500)));
    for (const r of rows) out.add(`${r.fp}:${r.occ}`);
  }
  return out;
}

async function analyzeTransactions(db: DB, text: string, filename: string): Promise<Analysis> {
  const settings = await getSettings(db);
  const tracked = settings.trackedAccountNumber;
  const res = parseTransactionsCsv(text);
  if (!tracked) {
    const found = [...new Set(res.rows.map((r) => r.accountNumber))].sort().join(", ");
    throw new ImportBlockedError(`Set the account number to track on the Settings page first${found ? ` (accounts in this file: ${found})` : ""}.`);
  }
  const mappings = await getTypeMappings(db);
  const fileSha256 = sha256(text);
  const [prior] = await db.select({ id: s.imports.id }).from(s.imports).where(and(eq(s.imports.fileSha256, fileSha256), isNull(s.imports.undoneAt))).limit(1);

  const knownHistory = await db.selectDistinct({ a: s.transactions.accountNumber }).from(s.transactions).where(eq(s.transactions.scope, "lot_history"));
  const histAccounts = new Set([...lotHistoryAccounts(res.rows, tracked), ...knownHistory.map((r) => r.a)]);
  histAccounts.delete(tracked);
  const existing = await existingKeys(db, res.rows);

  const rows: PreviewRow[] = [];
  const toInsert: Analysis["toInsert"] = [];
  const counts = { new: 0, duplicate: 0, skippedOtherAccount: 0, lotHistoryNew: 0, lotHistoryDuplicate: 0 };
  const acctCount = new Map<string, number>();
  const unclassified = new Map<string, number>();
  for (const t of res.rows) {
    acctCount.set(t.accountNumber, (acctCount.get(t.accountNumber) ?? 0) + 1);
    const action = resolveAction(t.type, mappings, DEFAULT_TYPE_MAP);
    const dup = existing.has(`${t.fingerprint}:${t.occurrenceIndex}`);
    let disposition: Disposition;
    if (t.accountNumber === tracked) {
      disposition = dup ? "duplicate" : "new";
      if (action === "UNCLASSIFIED") unclassified.set(t.type, (unclassified.get(t.type) ?? 0) + 1);
    } else if (histAccounts.has(t.accountNumber) && LOT_ACTIONS.has(action) && (t.cusip || t.option) && t.quantity && !new Decimal(t.quantity).isZero()) {
      disposition = dup ? "lot_history_duplicate" : "lot_history_new";
    } else disposition = "skipped_other_account";
    if (disposition === "new") counts.new++;
    else if (disposition === "duplicate") counts.duplicate++;
    else if (disposition === "lot_history_new") counts.lotHistoryNew++;
    else if (disposition === "lot_history_duplicate") counts.lotHistoryDuplicate++;
    else counts.skippedOtherAccount++;
    if (disposition === "new") toInsert.push({ t, scope: "portfolio" });
    if (disposition === "lot_history_new") toInsert.push({ t, scope: "lot_history" });
    rows.push({ rowNumber: t.rowNumber, tradeDate: t.tradeDate, account: t.accountNumber, type: t.type, action, ticker: t.option?.occ ?? t.ticker, quantity: t.quantity, amount: t.amount, description: t.description, disposition });
  }
  const accounts = [...acctCount].map(([account, n]) => ({
    account, rows: n, disposition: account === tracked ? ("tracked" as const) : histAccounts.has(account) ? ("lot_history" as const) : ("skipped" as const),
  }));

  // projected change to positions: engine before vs. after (pure, nothing written)
  const state = await loadEngineState(db);
  const before = computePortfolio(state.input);
  const newSecs = collectSecurities(toInsert.map((x) => x.t));
  const extraMeta = Object.fromEntries([...newSecs].filter(([k]) => !state.input.securities[k]).map(([k, v]) => [k, v]));
  const extraTxns = toInsert.map((x, i) => toEngineTxn(x.t, `new:${i}`, { trackedAccount: tracked, mappings }));
  const after = computePortfolio({ ...state.input, txns: [...state.input.txns, ...extraTxns], securities: { ...state.input.securities, ...extraMeta } });
  const label = (k: string) => state.secByKey.get(k)?.ticker ?? newSecs.get(k)?.ticker ?? k;
  const positionChanges = diffPositions(before, after, label);
  const beforeW = new Set(before.warnings.map((w) => w.message));

  return {
    parsed: res.rows,
    toInsert,
    preview: {
      kind: "transactions", filename, fileSha256, fileAlreadyImported: !!prior, rowsTotal: res.rows.length, parseErrors: res.errors,
      counts, accounts, unclassified: [...unclassified].map(([type, count]) => ({ type, count })),
      onlyOtherAccounts: res.rows.length > 0 && !acctCount.has(tracked),
      minDate: res.minDate, maxDate: res.maxDate, rows, positionChanges,
      newWarnings: after.warnings.filter((w) => !beforeW.has(w.message)).map((w) => w.message),
    },
  };
}

function qtyMap(o: EngineOutput): Map<string, Decimal> {
  const m = new Map<string, Decimal>();
  for (const p of o.positions) m.set(p.securityKey, p.quantity);
  for (const [k, v] of o.pools) m.set(k, v);
  m.set(CASH_KEY, o.coreCash);
  return m;
}

export function diffPositions(before: EngineOutput, after: EngineOutput, label: (k: string) => string): PositionChange[] {
  const a = qtyMap(before);
  const b = qtyMap(after);
  const out: PositionChange[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k) ?? ZERO;
    const y = b.get(k) ?? ZERO;
    if (!x.eq(y)) out.push({ securityKey: k, label: k === CASH_KEY ? "Cash (USD)" : label(k), before: x.toFixed(), after: y.toFixed(), delta: y.minus(x).toFixed() });
  }
  return out.sort((p, q) => p.label.localeCompare(q.label));
}

export async function previewTransactionsImport(db: DB, text: string, filename: string): Promise<TxnPreview> {
  return (await analyzeTransactions(db, text, filename)).preview;
}

async function upsertSecurities(db: DB, infos: Iterable<SecurityInfo>, fromPositions: boolean): Promise<Map<string, number>> {
  const list = [...infos];
  if (!list.length) return new Map();
  const values = list.map((i) => ({
    key: i.key, ticker: i.ticker, cusip: i.cusip, isin: i.isin ?? null, description: i.description, assetClass: i.assetClass ?? null,
    assetStrategy: i.assetStrategy ?? null, securityType: i.kind ?? null, yahooSymbol: i.yahooSymbol ?? null, fixedPrice: i.fixedPrice ?? null,
    costMethod: i.costMethod ?? null, underlying: i.underlying ?? null, expiry: i.expiry ?? null, putCall: i.putCall ?? null,
    strike: i.strike ?? null, multiplier: i.multiplier ?? 1,
  }));
  // Positions files carry the authoritative display data; transaction files only fill gaps.
  const pick = (col: string) => fromPositions ? sql.raw(`COALESCE(excluded.${col}, securities.${col})`) : sql.raw(`COALESCE(securities.${col}, excluded.${col})`);
  for (let i = 0; i < values.length; i += 300) {
    await db.insert(s.securities).values(values.slice(i, i + 300)).onConflictDoUpdate({
      target: s.securities.key,
      set: {
        ticker: pick("ticker"), cusip: pick("cusip"), isin: pick("isin"), description: pick("description"),
        assetClass: pick("asset_class"), assetStrategy: pick("asset_strategy"), securityType: pick("security_type"),
        // never clobber a user's own choices
        yahooSymbol: sql.raw("COALESCE(securities.yahoo_symbol, excluded.yahoo_symbol)"),
        costMethod: sql.raw("COALESCE(securities.cost_method, excluded.cost_method)"),
        fixedPrice: sql.raw("COALESCE(securities.fixed_price, excluded.fixed_price)"),
        underlying: pick("underlying"), expiry: pick("expiry"), putCall: pick("put_call"), strike: pick("strike"),
        multiplier: sql.raw("GREATEST(securities.multiplier, excluded.multiplier)"),
        updatedAt: sql`now()`,
      },
    });
  }
  const rows = await db.select({ id: s.securities.id, key: s.securities.key }).from(s.securities).where(inArray(s.securities.key, list.map((l) => l.key)));
  return new Map(rows.map((r) => [r.key, r.id]));
}

export interface CommitResult {
  importId: number;
  inserted: number;
  preview: TxnPreview;
}

export class ImportBlockedError extends Error {}

export async function commitTransactionsImport(db: DB, text: string, filename: string, opts: { confirmOnlyOtherAccounts?: boolean } = {}): Promise<CommitResult> {
  const { preview, parsed, toInsert } = await analyzeTransactions(db, text, filename);
  if (preview.parseErrors.length) throw new ImportBlockedError(`File has ${preview.parseErrors.length} unparseable row(s); nothing imported.`);
  if (preview.onlyOtherAccounts && !opts.confirmOnlyOtherAccounts) throw new ImportBlockedError("This file contains no rows for the tracked account. Confirm to import anyway.");

  const importId = await db.transaction(async (tx) => {
    const [imp] = await tx.insert(s.imports).values({
      kind: "transactions", filename, fileSha256: preview.fileSha256, rowsTotal: preview.rowsTotal,
      rowsNew: preview.counts.new, rowsDup: preview.counts.duplicate + preview.counts.lotHistoryDuplicate,
      rowsSkippedOtherAccount: preview.counts.skippedOtherAccount, rowsLotHistory: preview.counts.lotHistoryNew,
      rowsUnclassified: preview.unclassified.reduce((a, u) => a + u.count, 0), minDate: preview.minDate, maxDate: preview.maxDate,
      summary: { accounts: preview.accounts, unclassified: preview.unclassified },
    }).returning({ id: s.imports.id });
    const raw = parsed.map((t) => ({ importId: imp.id, rowNumber: t.rowNumber, raw: t.raw, fingerprint: t.fingerprint, occurrenceIndex: t.occurrenceIndex }));
    for (let i = 0; i < raw.length; i += 500) await tx.insert(s.rawRows).values(raw.slice(i, i + 500));
    const ids = await upsertSecurities(tx as unknown as DB, collectSecurities(toInsert.map((x) => x.t)).values(), false);
    const mappings = await getTypeMappings(tx as unknown as DB);
    const values = toInsert.map(({ t, scope }) => {
      const key = securityKeyFor(t);
      return {
        importId: imp.id, accountNumber: t.accountNumber, scope, securityId: key ? ids.get(key) ?? null : null,
        tradeDate: t.tradeDate, postDate: t.postDate, settleDate: t.settleDate, type: t.type,
        normalizedAction: resolveAction(t.type, mappings, DEFAULT_TYPE_MAP), quantity: t.quantity, price: t.price, amount: t.amount,
        commission: t.commission, taxWithheld: t.taxWithheld, income: t.income, description: t.description, cusip: t.cusip,
        ticker: t.ticker, securityType: t.securityType, optionOcc: t.option?.occ ?? null, fileSeq: t.fileSeq,
        fingerprint: t.fingerprint, occurrenceIndex: t.occurrenceIndex,
      };
    });
    for (let i = 0; i < values.length; i += 500) await tx.insert(s.transactions).values(values.slice(i, i + 500)).onConflictDoNothing();
    return imp.id;
  });
  await recalculate(db);
  return { importId, inserted: toInsert.length, preview };
}

// ---------------- positions ----------------

export interface PositionsPreview {
  kind: "positions";
  filename: string;
  fileSha256: string;
  fileAlreadyImported: boolean;
  asOf: string | null;
  holdings: { securityKey: string; ticker: string | null; description: string; quantity: string; value: string | null; cost: string | null; accountingMethod: string | null }[];
  totalValue: string;
  hasActiveBaseline: boolean;
  reconciliation: ReconRow[] | null;
}

async function analyzePositions(db: DB, text: string, filename: string) {
  const res = parsePositionsCsv(text);
  const fileSha256 = sha256(text);
  const [prior] = await db.select({ id: s.imports.id }).from(s.imports).where(and(eq(s.imports.fileSha256, fileSha256), isNull(s.imports.undoneAt))).limit(1);
  const [active] = await db.select().from(s.baselines).where(eq(s.baselines.active, true)).limit(1);
  const holdings = res.rows.map((p) => ({ securityKey: securityKeyFor(p)!, ticker: p.option?.occ ?? p.ticker, description: p.description, quantity: p.quantity, value: p.value, cost: p.cost, accountingMethod: p.accountingMethod }));
  let reconciliation: ReconRow[] | null = null;
  const txCount = (await db.select({ n: sql<number>`count(*)::int` }).from(s.transactions))[0]?.n ?? 0;
  if (txCount > 0 && res.asOf) reconciliation = await reconcileSnapshot(db, holdings.map((h) => ({ securityKey: h.securityKey, quantity: new Decimal(h.quantity), label: h.ticker ?? h.description })), res.asOf);
  const preview: PositionsPreview = {
    kind: "positions", filename, fileSha256, fileAlreadyImported: !!prior, asOf: res.asOf, holdings,
    totalValue: holdings.reduce((a, h) => a.plus(h.value ?? 0), ZERO).toFixed(2), hasActiveBaseline: !!active, reconciliation,
  };
  return { res, preview };
}

export async function reconcileSnapshot(db: DB, holdings: { securityKey: string; quantity: Decimal; label: string }[], asOf: string, opts: { excludeBaselineId?: number } = {}): Promise<ReconRow[]> {
  const state = await loadEngineState(db, { asOf });
  // Compare against the ledger, not against the snapshot itself.
  const input = opts.excludeBaselineId && state.baselineRow?.id === opts.excludeBaselineId ? { ...state.input, mode: "replay" as const } : state.input;
  const out = computePortfolio(input);
  const pools = new Set(Object.values(state.input.securities).filter((m) => m.isPool).map((m) => m.key));
  const labels = new Map(state.securities.map((r) => [r.key, r.ticker ?? r.description ?? r.key]));
  return reconcile(holdings.map((h) => ({ ...h, isPool: pools.has(h.securityKey) })), out, state.input.txns.filter((t) => t.tradeDate <= asOf && t.account === state.input.trackedAccount), labels);
}

export async function previewPositionsImport(db: DB, text: string, filename: string): Promise<PositionsPreview> {
  return (await analyzePositions(db, text, filename)).preview;
}

export async function commitPositionsImport(db: DB, text: string, filename: string, opts: { asBaseline: boolean; asOf?: string | null }): Promise<{ importId: number; snapshotId: number }> {
  const { res, preview } = await analyzePositions(db, text, filename);
  const asOf = opts.asOf || res.asOf;
  if (!asOf) throw new ImportBlockedError("No 'As of' date in the file; please provide one.");
  const result = await db.transaction(async (tx) => {
    const [imp] = await tx.insert(s.imports).values({
      kind: "positions", filename, fileSha256: preview.fileSha256, rowsTotal: res.rows.length, rowsNew: res.rows.length,
      minDate: asOf, maxDate: asOf, summary: { asBaseline: opts.asBaseline, totalValue: preview.totalValue },
    }).returning({ id: s.imports.id });
    await tx.insert(s.rawRows).values(res.rows.map((p) => ({ importId: imp.id, rowNumber: p.rowNumber, raw: p.raw })));
    const ids = await upsertSecurities(tx as unknown as DB, collectSecurities([], res.rows).values(), true);
    const [snap] = await tx.insert(s.positionSnapshots).values({ importId: imp.id, asOfDate: asOf }).returning({ id: s.positionSnapshots.id });
    await tx.insert(s.positionSnapshotRows).values(res.rows.map((p) => ({
      snapshotId: snap.id, securityId: ids.get(securityKeyFor(p)!)!, quantity: p.quantity, price: p.price, value: p.value,
      reportedCost: p.cost, unrealizedGl: p.unrealizedGL, estAnnualIncome: p.estAnnualIncome,
      dividendYield: p.dividendYield, sevenDayYield: p.sevenDayYield, accountingMethod: p.accountingMethod, disclaimersCost: p.disclaimersCost,
    })));
    if (opts.asBaseline) {
      await tx.update(s.baselines).set({ active: false }).where(eq(s.baselines.active, true));
      await tx.insert(s.baselines).values({ asOfDate: asOf, importId: imp.id, snapshotId: snap.id, active: true });
    }
    return { importId: imp.id, snapshotId: snap.id };
  });
  await recalculate(db);
  return result;
}

// ---------------- undo ----------------

export async function undoImport(db: DB, importId: number): Promise<{ deleted: number; reassigned: number }> {
  const [imp] = await db.select().from(s.imports).where(eq(s.imports.id, importId));
  if (!imp) throw new ImportBlockedError(`Import ${importId} not found`);
  if (imp.undoneAt) throw new ImportBlockedError(`Import ${importId} was already undone`);
  const result = await db.transaction(async (tx) => {
    let deleted = 0;
    let reassigned = 0;
    if (imp.kind === "transactions") {
      const rows = await tx.select({ id: s.transactions.id, fp: s.transactions.fingerprint, occ: s.transactions.occurrenceIndex }).from(s.transactions).where(eq(s.transactions.importId, importId));
      // A row that a later (or earlier) still-active import ALSO contained is re-attributed to it, not lost.
      const others = rows.length
        ? await tx.select({ importId: s.rawRows.importId, fp: s.rawRows.fingerprint, occ: s.rawRows.occurrenceIndex })
            .from(s.rawRows).innerJoin(s.imports, eq(s.imports.id, s.rawRows.importId))
            .where(and(ne(s.rawRows.importId, importId), isNull(s.imports.undoneAt), eq(s.imports.kind, "transactions")))
            .orderBy(s.rawRows.importId)
        : [];
      const owner = new Map<string, number>();
      for (const o of others) if (o.fp && !owner.has(`${o.fp}:${o.occ}`)) owner.set(`${o.fp}:${o.occ}`, o.importId);
      const del: number[] = [];
      for (const r of rows) {
        const newOwner = owner.get(`${r.fp}:${r.occ}`);
        if (newOwner) {
          await tx.update(s.transactions).set({ importId: newOwner }).where(eq(s.transactions.id, r.id));
          reassigned++;
        } else del.push(r.id);
      }
      for (let i = 0; i < del.length; i += 500) await tx.delete(s.transactions).where(inArray(s.transactions.id, del.slice(i, i + 500)));
      deleted = del.length;
    } else {
      const [b] = await tx.select().from(s.baselines).where(eq(s.baselines.importId, importId));
      await tx.delete(s.baselines).where(eq(s.baselines.importId, importId));
      await tx.delete(s.positionSnapshots).where(eq(s.positionSnapshots.importId, importId));
      if (b?.active) {
        const [prev] = await tx.select().from(s.baselines).orderBy(desc(s.baselines.asOfDate), desc(s.baselines.id)).limit(1);
        if (prev) await tx.update(s.baselines).set({ active: true }).where(eq(s.baselines.id, prev.id));
      }
    }
    await tx.delete(s.rawRows).where(eq(s.rawRows.importId, importId));
    await tx.update(s.imports).set({ undoneAt: sql`now()` }).where(eq(s.imports.id, importId));
    return { deleted, reassigned };
  });
  await recalculate(db);
  return result;
}

export { toSecurityMeta };
