import { sql } from "drizzle-orm";
import {
  boolean, date, index, integer, jsonb, numeric, pgTable, primaryKey, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Money columns are numeric(14,2) (as exported), quantities numeric(20,8),
 * derived cost/proceeds numeric(20,6) (pro-rata estimates can carry sub-cent
 * precision; round only for display). Drizzle returns numeric as string, never float.
 */
const money = (n: string) => numeric(n, { precision: 14, scale: 2 });
const qty = (n: string) => numeric(n, { precision: 20, scale: 8 });
const amt6 = (n: string) => numeric(n, { precision: 20, scale: 6 });
const ts = (n: string) => timestamp(n, { withTimezone: true }).notNull().defaultNow();

export const settings = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  trackedAccountNumber: text("tracked_account_number").notNull().default(""),
  defaultCostMethod: text("default_cost_method").notNull().default("FIFO"), // FIFO | AVERAGE
  sweepTicker: text("sweep_ticker").notNull().default("QACDS"),
  riskFreeRate: numeric("risk_free_rate", { precision: 8, scale: 6 }).notNull().default("0.04"),
  concentrationThreshold: numeric("concentration_threshold", { precision: 6, scale: 4 }).notNull().default("0.10"),
  engineMode: text("engine_mode").notNull().default("baseline"), // baseline | replay
  updatedAt: ts("updated_at"),
});

export const securities = pgTable("securities", {
  id: serial("id").primaryKey(),
  /** Engine identity: CUSIP:xxx | OPT:<occ> | TICKER:xxx | CASH:USD */
  key: text("key").notNull().unique(),
  ticker: text("ticker"),
  cusip: text("cusip"),
  isin: text("isin"),
  description: text("description"),
  assetClass: text("asset_class"),
  assetStrategy: text("asset_strategy"),
  /** stock | etf | mmf | sweep | option | cash | other */
  securityType: text("security_type"),
  sector: text("sector"),
  industry: text("industry"),
  yahooSymbol: text("yahoo_symbol"),
  /** Fixed NAV for cash/sweep/MMFs (no price lookups). */
  fixedPrice: numeric("fixed_price", { precision: 20, scale: 6 }),
  /** Per-security override: FIFO | AVERAGE (null = settings default). */
  costMethod: text("cost_method"),
  underlying: text("underlying"),
  expiry: date("expiry", { mode: "string" }),
  putCall: text("put_call"),
  strike: numeric("strike", { precision: 20, scale: 6 }),
  multiplier: integer("multiplier").notNull().default(1),
  profileFetchedAt: timestamp("profile_fetched_at", { withTimezone: true }),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const securityAliases = pgTable("security_aliases", {
  id: serial("id").primaryKey(),
  /** e.g. TICKER:OLDT, CUSIP:<old cusip>, DESC:OLD NAME CORP COMMON STOCK */
  aliasKey: text("alias_key").notNull().unique(),
  securityId: integer("security_id").notNull().references(() => securities.id, { onDelete: "cascade" }),
  note: text("note"),
  createdAt: ts("created_at"),
});

export const imports = pgTable("imports", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(), // positions | transactions
  filename: text("filename").notNull(),
  fileSha256: text("file_sha256").notNull(),
  rowsTotal: integer("rows_total").notNull().default(0),
  rowsNew: integer("rows_new").notNull().default(0),
  rowsDup: integer("rows_dup").notNull().default(0),
  rowsSkippedOtherAccount: integer("rows_skipped_other_account").notNull().default(0),
  rowsLotHistory: integer("rows_lot_history").notNull().default(0),
  rowsUnclassified: integer("rows_unclassified").notNull().default(0),
  minDate: date("min_date", { mode: "string" }),
  maxDate: date("max_date", { mode: "string" }),
  summary: jsonb("summary"),
  createdAt: ts("created_at"),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
});

export const rawRows = pgTable("raw_rows", {
  id: serial("id").primaryKey(),
  importId: integer("import_id").notNull().references(() => imports.id, { onDelete: "cascade" }),
  rowNumber: integer("row_number").notNull(),
  raw: jsonb("raw").notNull(),
  fingerprint: text("fingerprint"),
  occurrenceIndex: integer("occurrence_index"),
}, (t) => [
  index("raw_rows_import_idx").on(t.importId),
  index("raw_rows_fp_idx").on(t.fingerprint, t.occurrenceIndex),
]);

export const transactions = pgTable("transactions", {
  id: serial("id").primaryKey(),
  importId: integer("import_id").notNull().references(() => imports.id),
  accountNumber: text("account_number").notNull(),
  /** portfolio = tracked account; lot_history = other accounts, used ONLY for transferred-lot cost/dates */
  scope: text("scope").notNull(),
  securityId: integer("security_id").references(() => securities.id),
  tradeDate: date("trade_date", { mode: "string" }).notNull(),
  postDate: date("post_date", { mode: "string" }),
  settleDate: date("settle_date", { mode: "string" }),
  type: text("type").notNull(),
  /** Resolution at import time (informational; the engine re-resolves via type_mappings). */
  normalizedAction: text("normalized_action"),
  quantity: qty("quantity"),
  price: numeric("price", { precision: 20, scale: 8 }),
  amount: money("amount"),
  commission: money("commission"),
  taxWithheld: money("tax_withheld"),
  income: money("income"),
  description: text("description").notNull().default(""),
  cusip: text("cusip"),
  ticker: text("ticker"),
  securityType: text("security_type"),
  optionOcc: text("option_occ"),
  fileSeq: integer("file_seq").notNull(),
  fingerprint: text("fingerprint").notNull(),
  occurrenceIndex: integer("occurrence_index").notNull(),
  createdAt: ts("created_at"),
}, (t) => [
  uniqueIndex("transactions_fp_occ_uq").on(t.fingerprint, t.occurrenceIndex),
  index("transactions_date_idx").on(t.tradeDate),
  index("transactions_import_idx").on(t.importId),
  index("transactions_security_idx").on(t.securityId),
]);

export const typeMappings = pgTable("type_mappings", {
  rawType: text("raw_type").primaryKey(),
  normalizedAction: text("normalized_action").notNull(),
  note: text("note"),
  createdAt: ts("created_at"),
});

export const positionSnapshots = pgTable("position_snapshots", {
  id: serial("id").primaryKey(),
  importId: integer("import_id").notNull().references(() => imports.id, { onDelete: "cascade" }),
  asOfDate: date("as_of_date", { mode: "string" }).notNull(),
  createdAt: ts("created_at"),
});

export const positionSnapshotRows = pgTable("position_snapshot_rows", {
  id: serial("id").primaryKey(),
  snapshotId: integer("snapshot_id").notNull().references(() => positionSnapshots.id, { onDelete: "cascade" }),
  securityId: integer("security_id").notNull().references(() => securities.id),
  quantity: qty("quantity").notNull(),
  price: numeric("price", { precision: 20, scale: 6 }),
  value: money("value"),
  /** Cost as REPORTED by the broker (may be user-supplied, footnote X). Never overwritten by calculations. */
  reportedCost: money("reported_cost"),
  unrealizedGl: money("unrealized_gl"),
  estAnnualIncome: money("est_annual_income"),
  dividendYield: numeric("dividend_yield", { precision: 10, scale: 4 }),
  sevenDayYield: numeric("seven_day_yield", { precision: 10, scale: 4 }),
  accountingMethod: text("accounting_method"),
  disclaimersCost: text("disclaimers_cost"),
}, (t) => [index("psr_snapshot_idx").on(t.snapshotId)]);

export const baselines = pgTable("baselines", {
  id: serial("id").primaryKey(),
  asOfDate: date("as_of_date", { mode: "string" }).notNull(),
  importId: integer("import_id").notNull().references(() => imports.id, { onDelete: "cascade" }),
  snapshotId: integer("snapshot_id").notNull().references(() => positionSnapshots.id, { onDelete: "cascade" }),
  active: boolean("active").notNull().default(true),
  createdAt: ts("created_at"),
});

/** Rebuilt by the engine on every recalculation (derived data). */
export const lots = pgTable("lots", {
  id: serial("id").primaryKey(),
  /** Deterministic across rebuilds; lot_override adjustments reference it. */
  lotKey: text("lot_key").notNull().unique(),
  securityId: integer("security_id").notNull().references(() => securities.id),
  openDate: date("open_date", { mode: "string" }),
  openDateAssumed: boolean("open_date_assumed").notNull().default(false),
  qtyOpened: qty("qty_opened").notNull(),
  qtyOpen: qty("qty_open").notNull(),
  closedQty: qty("closed_qty").notNull(),
  costOpened: amt6("cost_opened"),
  costOpen: amt6("cost_open"),
  /** buy | reinvest | positions_snapshot | transfer_in | journal_unknown | adjustment | short_open | missing_history */
  basisSource: text("basis_source").notNull(),
  costEstimated: boolean("cost_estimated").notNull().default(false),
  costUnknown: boolean("cost_unknown").notNull().default(false),
  openingTxnId: integer("opening_txn_id"),
  provenance: jsonb("provenance"),
});

export const lotClosures = pgTable("lot_closures", {
  id: serial("id").primaryKey(),
  lotKey: text("lot_key").notNull(),
  securityId: integer("security_id").notNull().references(() => securities.id),
  closeTxnId: integer("close_txn_id"),
  closeDate: date("close_date", { mode: "string" }).notNull(),
  kind: text("kind").notNull(), // sell | buy_to_close | expire | assign | transfer_out
  qty: qty("qty").notNull(),
  proceeds: amt6("proceeds").notNull(),
  cost: amt6("cost"),
  gain: amt6("gain"),
  term: text("term"), // short | long
  termAssumed: boolean("term_assumed").notNull().default(false),
  costEstimated: boolean("cost_estimated").notNull().default(false),
  costUnknown: boolean("cost_unknown").notNull().default(false),
  washSale: boolean("wash_sale").notNull().default(false),
  washTxnIds: jsonb("wash_txn_ids"),
}, (t) => [index("lot_closures_date_idx").on(t.closeDate)]);

export const positionsCurrent = pgTable("positions_current", {
  securityId: integer("security_id").primaryKey().references(() => securities.id),
  quantity: qty("quantity").notNull(),
  costBasis: amt6("cost_basis"),
  costComplete: boolean("cost_complete").notNull().default(true),
  lotsCount: integer("lots_count").notNull().default(0),
  firstOpenDate: date("first_open_date", { mode: "string" }),
  updatedAt: ts("updated_at"),
});

/** Output metadata of the last engine run (warnings drive the Data health panel). */
export const calcRuns = pgTable("calc_runs", {
  id: serial("id").primaryKey(),
  mode: text("mode").notNull(),
  asOf: date("as_of", { mode: "string" }),
  coreCash: money("core_cash"),
  warnings: jsonb("warnings").notNull().default(sql`'[]'::jsonb`),
  reconciliation: jsonb("reconciliation"),
  createdAt: ts("created_at"),
});

export const prices = pgTable("prices", {
  securityId: integer("security_id").notNull().references(() => securities.id, { onDelete: "cascade" }),
  date: date("date", { mode: "string" }).notNull(),
  close: numeric("close", { precision: 20, scale: 6 }).notNull(),
  source: text("source").notNull(),
  fetchedAt: ts("fetched_at"),
}, (t) => [primaryKey({ columns: [t.securityId, t.date] })]);

export const benchmarkPrices = pgTable("benchmark_prices", {
  symbol: text("symbol").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  close: numeric("close", { precision: 20, scale: 6 }).notNull(),
  source: text("source").notNull(),
  fetchedAt: ts("fetched_at"),
}, (t) => [primaryKey({ columns: [t.symbol, t.date] })]);

/** Latest intraday quote per security. */
export const quotes = pgTable("quotes", {
  securityId: integer("security_id").primaryKey().references(() => securities.id, { onDelete: "cascade" }),
  price: numeric("price", { precision: 20, scale: 6 }).notNull(),
  previousClose: numeric("previous_close", { precision: 20, scale: 6 }),
  change: numeric("change", { precision: 20, scale: 6 }),
  marketTime: timestamp("market_time", { withTimezone: true }),
  source: text("source").notNull(),
  fetchedAt: ts("fetched_at"),
});

export const snapshotsDaily = pgTable("snapshots_daily", {
  date: date("date", { mode: "string" }).primaryKey(),
  marketValue: money("market_value").notNull(),
  cash: money("cash").notNull(),
  netFlow: money("net_flow").notNull(),
  costBasis: money("cost_basis"),
  missingPrices: integer("missing_prices").notNull().default(0),
  computedAt: ts("computed_at"),
});

/** Manual entries, append-only audit trail (void instead of delete). */
export const adjustments = pgTable("adjustments", {
  id: serial("id").primaryKey(),
  /** split | qty_adjust | lot_override | corporate_action */
  kind: text("kind").notNull(),
  securityId: integer("security_id").references(() => securities.id),
  effectiveDate: date("effective_date", { mode: "string" }),
  payload: jsonb("payload").notNull(),
  reason: text("reason").notNull(),
  createdAt: ts("created_at"),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidReason: text("void_reason"),
});
