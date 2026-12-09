import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { Decimal } from "../money";
import * as s from "../db/schema";
import type { DB } from "../db/types";
import { DEFAULT_TYPE_MAP, type Action, type Adjustment, type Baseline, type CostMethod, type EngineInput, type EngineTxn, type SecurityMeta } from "../engine/types";
import { resolveAction } from "../engine/keys";

export type SettingsRow = typeof s.settings.$inferSelect;
export type SecurityRow = typeof s.securities.$inferSelect;
export type TxnRow = typeof s.transactions.$inferSelect;

export async function getSettings(db: DB): Promise<SettingsRow> {
  const [row] = await db.select().from(s.settings).where(eq(s.settings.id, 1));
  if (row) return row;
  const [created] = await db.insert(s.settings).values({ id: 1 }).onConflictDoNothing().returning();
  return created ?? (await db.select().from(s.settings).where(eq(s.settings.id, 1)))[0];
}

export async function getTypeMappings(db: DB): Promise<Map<string, string>> {
  const rows = await db.select().from(s.typeMappings);
  return new Map(rows.map((r) => [r.rawType, r.normalizedAction]));
}

export async function getAliasMap(db: DB): Promise<Map<string, string>> {
  const rows = await db.select({ alias: s.securityAliases.aliasKey, key: s.securities.key }).from(s.securityAliases).innerJoin(s.securities, eq(s.securities.id, s.securityAliases.securityId));
  return new Map(rows.map((r) => [r.alias, r.key]));
}

export function toSecurityMeta(r: SecurityRow): SecurityMeta {
  return {
    key: r.key, multiplier: r.multiplier, costMethod: (r.costMethod as CostMethod | null) ?? null,
    isPool: r.securityType === "sweep", isOption: r.securityType === "option", kind: r.securityType, expiry: r.expiry,
  };
}

const dn = (v: string | null) => (v === null ? null : new Decimal(v));

export function toEngineTxnFromRow(r: TxnRow, key: string | null, mappings: Map<string, string>): EngineTxn {
  return {
    id: r.id, account: r.accountNumber, scope: r.scope as EngineTxn["scope"], securityKey: key, tradeDate: r.tradeDate,
    rawType: r.type, action: resolveAction(r.type, mappings, DEFAULT_TYPE_MAP) as Action,
    quantity: dn(r.quantity), price: dn(r.price), amount: dn(r.amount), taxWithheld: dn(r.taxWithheld),
    description: r.description, fileSeq: r.fileSeq, uid: `${r.fingerprint}:${r.occurrenceIndex}`,
  };
}

export async function getActiveBaseline(db: DB) {
  const [b] = await db.select().from(s.baselines).where(eq(s.baselines.active, true)).orderBy(desc(s.baselines.asOfDate), desc(s.baselines.id)).limit(1);
  return b ?? null;
}

export async function getSnapshotHoldings(db: DB, snapshotId: number, aliasMap: Map<string, string>) {
  const rows = await db.select({ r: s.positionSnapshotRows, key: s.securities.key, sec: s.securities })
    .from(s.positionSnapshotRows).innerJoin(s.securities, eq(s.securities.id, s.positionSnapshotRows.securityId))
    .where(eq(s.positionSnapshotRows.snapshotId, snapshotId));
  return rows.map(({ r, key, sec }) => ({ row: r, sec, securityKey: aliasMap.get(key) ?? key }));
}

export interface LoadedState {
  input: EngineInput;
  settings: SettingsRow;
  securities: SecurityRow[];
  secByKey: Map<string, SecurityRow>;
  txnRows: TxnRow[];
  mappings: Map<string, string>;
  aliasMap: Map<string, string>;
  baselineRow: Awaited<ReturnType<typeof getActiveBaseline>>;
}

export async function loadEngineState(db: DB, opts: { asOf?: string | null; mode?: "baseline" | "replay"; extraTxns?: EngineTxn[] } = {}): Promise<LoadedState> {
  const settings = await getSettings(db);
  const [securities, mappings, aliasMap, txnRows, adjRows, baselineRow] = await Promise.all([
    db.select().from(s.securities),
    getTypeMappings(db),
    getAliasMap(db),
    db.select().from(s.transactions).orderBy(asc(s.transactions.tradeDate), asc(s.transactions.fileSeq)),
    db.select().from(s.adjustments).where(isNull(s.adjustments.voidedAt)).orderBy(asc(s.adjustments.id)),
    getActiveBaseline(db),
  ]);
  const byId = new Map(securities.map((r) => [r.id, r]));
  const secByKey = new Map(securities.map((r) => [r.key, r]));
  const keyOf = (id: number | null) => {
    if (id === null) return null;
    const k = byId.get(id)?.key ?? null;
    return k ? aliasMap.get(k) ?? k : null;
  };
  const txns = txnRows.map((r) => toEngineTxnFromRow(r, keyOf(r.securityId), mappings));

  let baseline: Baseline | null = null;
  if (baselineRow) {
    const holdings = await getSnapshotHoldings(db, baselineRow.snapshotId, aliasMap);
    baseline = {
      asOf: baselineRow.asOfDate,
      holdings: holdings.map((h) => ({ securityKey: h.securityKey, quantity: new Decimal(h.row.quantity), reportedCost: dn(h.row.reportedCost), accountingMethod: h.row.accountingMethod })),
    };
  }
  const adjustments: Adjustment[] = [];
  for (const a of adjRows) {
    const p = a.payload as Record<string, string | null>;
    const key = keyOf(a.securityId);
    if (a.kind === "split" && key && a.effectiveDate) adjustments.push({ id: a.id, kind: "split", securityKey: key, date: a.effectiveDate, ratio: new Decimal(p.ratio!), reason: a.reason });
    else if (a.kind === "qty_adjust" && key && a.effectiveDate) adjustments.push({ id: a.id, kind: "qty_adjust", securityKey: key, date: a.effectiveDate, quantity: new Decimal(p.quantity!), cost: dn(p.cost ?? null), openDate: p.openDate ?? null, reason: a.reason });
    else if (a.kind === "lot_override" && p.lotKey) adjustments.push({ id: a.id, kind: "lot_override", lotKey: p.lotKey, openDate: "openDate" in p ? p.openDate : undefined, cost: p.cost ? new Decimal(p.cost) : undefined, reason: a.reason });
  }
  const mode = opts.mode ?? (settings.engineMode as "baseline" | "replay");
  return {
    settings, securities, secByKey, txnRows, mappings, aliasMap, baselineRow,
    input: {
      trackedAccount: settings.trackedAccountNumber,
      defaultCostMethod: settings.defaultCostMethod as CostMethod,
      mode: baseline ? mode : "replay",
      txns: [...txns, ...(opts.extraTxns ?? [])],
      securities: Object.fromEntries(securities.map((r) => [r.key, toSecurityMeta(r)])),
      baseline,
      adjustments,
      asOf: opts.asOf ?? null,
    },
  };
}

export { and };
