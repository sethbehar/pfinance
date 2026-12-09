import type { Decimal } from "../money";
import type { ISODate } from "../dates";

/** Normalised actions a raw broker `Type` maps to (stored in type_mappings). */
export const ACTIONS = [
  "BUY", "SELL", "DIVIDEND", "INTEREST", "REINVEST", "SWEEP", "DEPOSIT", "JOURNAL",
  "FEE", "TAX", "TRANSFER_OUT", "TRANSFER_IN", "OPTION_EXPIRE", "OPTION_ASSIGN",
  "CASH_ONLY", "IGNORE", "UNCLASSIFIED",
] as const;
export type Action = (typeof ACTIONS)[number];

export const ACTION_HELP: Record<Action, string> = {
  BUY: "Purchase: +qty, new tax lot at |Amount| (closes a short option if one is open)",
  SELL: "Sale: −qty, closes lots (opens a short option if none held)",
  DIVIDEND: "Cash dividend / distribution → income",
  INTEREST: "Interest → income",
  REINVEST: "Reinvestment into a fund or sweep: +qty at |Amount|",
  SWEEP: "Internal sweep deposit/withdrawal (not an external flow)",
  DEPOSIT: "External cash contribution or withdrawal (e.g. ACH)",
  JOURNAL: "Transfer to/from another account; cash or in-kind (external flow)",
  FEE: "Fee / expense",
  TAX: "Tax withholding",
  TRANSFER_OUT: "Transfer out of the account (external flow); securities leave at cost",
  TRANSFER_IN: "Transfer into the account (external flow); securities arrive with unknown cost",
  OPTION_EXPIRE: "Option expired worthless: closes open contracts at $0",
  OPTION_ASSIGN: "Option assigned/exercised: closes open contracts at $0 (the stock leg arrives as its own Buy/Sell)",
  CASH_ONLY: "Apply Amount to cash only; no position effect",
  IGNORE: "No effect at all (kept for the record)",
  UNCLASSIFIED: "Not yet mapped: applied as cash-only and flagged",
};

export const DEFAULT_TYPE_MAP: Record<string, Action> = {
  Buy: "BUY",
  Sell: "SELL",
  Dividend: "DIVIDEND",
  Reinvest: "REINVEST",
  Interest: "INTEREST",
  DBS: "SWEEP",
  WDL: "SWEEP",
  BNK: "DEPOSIT",
  Journal: "JOURNAL",
  DBT: "FEE",
  DEL: "TRANSFER_OUT",
  RCL: "TRANSFER_IN",
  FEE: "FEE",
  "W/H": "TAX",
};

export type CostMethod = "FIFO" | "AVERAGE";
export type Scope = "portfolio" | "lot_history";

export interface EngineTxn {
  id: number | string;
  account: string;
  scope: Scope;
  securityKey: string | null;
  tradeDate: ISODate;
  rawType: string;
  action: Action;
  quantity: Decimal | null;
  price: Decimal | null;
  amount: Decimal | null;
  taxWithheld: Decimal | null;
  description: string;
  fileSeq: number;
  /** `${fingerprint}:${occurrence_index}` — stable identity used for lot keys */
  uid: string;
}

export interface SecurityMeta {
  key: string;
  multiplier?: number;
  costMethod?: CostMethod | null;
  /** cash-like pool without lots (deposit sweep) */
  isPool?: boolean;
  isOption?: boolean;
  /** stock | etf | mmf | sweep | option | cash | other */
  kind?: string | null;
  expiry?: ISODate | null;
}

export interface BaselineHolding {
  securityKey: string;
  quantity: Decimal;
  reportedCost: Decimal | null;
  accountingMethod?: string | null;
}

export interface Baseline {
  asOf: ISODate;
  holdings: BaselineHolding[];
}

export type Adjustment =
  | { id: number | string; kind: "split"; securityKey: string; date: ISODate; ratio: Decimal; reason?: string }
  | { id: number | string; kind: "qty_adjust"; securityKey: string; date: ISODate; quantity: Decimal; cost?: Decimal | null; openDate?: ISODate | null; reason?: string }
  | { id: number | string; kind: "lot_override"; lotKey: string; openDate?: ISODate | null; cost?: Decimal | null; reason?: string };

export interface EngineInput {
  trackedAccount: string;
  defaultCostMethod: CostMethod;
  mode: "baseline" | "replay";
  txns: EngineTxn[];
  securities: Record<string, SecurityMeta>;
  baseline?: Baseline | null;
  adjustments?: Adjustment[];
  /** Only process events on or before this date (point-in-time reconstruction). */
  asOf?: ISODate | null;
}

export interface Lot {
  key: string;
  securityKey: string;
  account: string;
  openDate: ISODate | null;
  openDateAssumed: boolean;
  qtyOpened: Decimal;
  /** remaining; negative for short (written options) */
  qty: Decimal;
  costOpened: Decimal | null;
  /** remaining cost; null = unknown; negative for short = premium received */
  cost: Decimal | null;
  basisSource: string;
  costEstimated: boolean;
  openingTxnId: number | string | null;
  provenance: Record<string, unknown>;
  seq: number;
}

export interface Closure {
  lotKey: string;
  securityKey: string;
  closeTxnId: number | string | null;
  closeDate: ISODate;
  openDate: ISODate | null;
  kind: "sell" | "buy_to_close" | "expire" | "assign" | "adjustment";
  qty: Decimal;
  proceeds: Decimal;
  cost: Decimal | null;
  gain: Decimal | null;
  term: "short" | "long";
  termAssumed: boolean;
  costEstimated: boolean;
  washSale: boolean;
  washTxnIds: (number | string)[];
}

export interface IncomeEvent {
  date: ISODate;
  securityKey: string | null;
  amount: Decimal;
  /** dividend = securities; cash_yield = MMF distributions + sweep interest */
  kind: "dividend" | "interest" | "cash_yield";
  txnId: number | string;
}

export interface ExpenseEvent {
  date: ISODate;
  securityKey: string | null;
  amount: Decimal; // positive = cost to you
  kind: "fee" | "tax";
  txnId: number | string;
}

/** External flows of the tracked account. In-kind flows carry qty and are valued later at market. */
export interface FlowEvent {
  date: ISODate;
  kind: "deposit" | "journal_cash" | "journal_in_kind" | "transfer_cash" | "transfer_in_kind";
  amount: Decimal | null;
  securityKey: string | null;
  quantity: Decimal | null;
  /** cost basis carried, for reference when no market price is available */
  costBasis: Decimal | null;
  counterparty: string | null;
  txnId: number | string;
  description: string;
}

export interface Warning {
  code:
    | "OVERSELL" | "UNCLASSIFIED" | "COST_UNKNOWN" | "COST_ESTIMATED" | "BASELINE_QTY_MISMATCH"
    | "BASELINE_COST_MISMATCH" | "BASELINE_CASH_MISMATCH" | "NOT_IN_BASELINE" | "TRANSFER_UNMATCHED"
    | "NEGATIVE_RESIDUAL" | "OPEN_DATE_ASSUMED" | "OPTION_EXPIRED_OPEN";
  severity: "info" | "warn" | "error";
  message: string;
  securityKey?: string | null;
  date?: ISODate | null;
  txnId?: number | string | null;
}

export interface PositionOut {
  securityKey: string;
  quantity: Decimal;
  costBasis: Decimal | null; // sum of known lot costs
  costComplete: boolean;
  lots: Lot[];
  firstOpenDate: ISODate | null;
}

export interface DayState {
  date: ISODate;
  /** end-of-day quantities in the tracked account (pools included, core cash excluded) */
  qty: Map<string, Decimal>;
  coreCash: Decimal;
}

export interface BaselineDiff {
  securityKey: string;
  replayQty: Decimal;
  baselineQty: Decimal;
  replayCost: Decimal | null;
  baselineCost: Decimal | null;
  resolution: "match" | "residual_fill" | "snapped" | "removed" | "added" | "cash";
}

export interface EngineOutput {
  asOf: ISODate | null;
  positions: PositionOut[];
  /** cash-like pools (sweep) → qty (= dollars) */
  pools: Map<string, Decimal>;
  coreCash: Decimal;
  closures: Closure[];
  income: IncomeEvent[];
  expenses: ExpenseEvent[];
  flows: FlowEvent[];
  timeline: DayState[];
  warnings: Warning[];
  baselineDiffs: BaselineDiff[];
  /** lots of the tracked account still open */
  openLots: Lot[];
}
