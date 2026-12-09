/**
 * Pure position / lot engine. Same input → same output; no I/O.
 *
 * Model
 * - Every account in the input is replayed in date order. Only the tracked account is
 *   "the portfolio"; other accounts (scope lot_history) are replayed solely so that
 *   in-kind journals carry the ORIGINAL lot cost and acquisition date across.
 * - A pre-pass seeds each (account, security) with an undated, unknown-cost
 *   "pre-history" lot large enough that holdings never go negative. FIFO then relieves
 *   those (older) shares first, as the broker would.
 * - Baseline mode: at the baseline date the tracked account is snapped to the positions
 *   snapshot. Where replayed quantities match, the replayed lots (with real dates) are
 *   kept and unknown-cost lots are filled from the snapshot's cost residual; their earlier
 *   closures get the same per-share cost, flagged as estimated. Where quantities differ,
 *   the snapshot wins (one lot per holding, basis_source = positions_snapshot).
 * - Replay mode: no snapping; everything is reconstructed from transactions.
 */
import { D, Decimal, ZERO } from "../money";
import { isLongTerm, type ISODate } from "../dates";
import { CASH_KEY, parseCounterparty } from "./keys";
import type {
  Adjustment, BaselineDiff, Closure, CostMethod, DayState, EngineInput, EngineOutput, EngineTxn,
  ExpenseEvent, FlowEvent, IncomeEvent, Lot, PositionOut, SecurityMeta, Warning,
} from "./types";

type Event =
  | { kind: "txn"; date: ISODate; prio: number; seq: number; txn: EngineTxn }
  | { kind: "adj"; date: ISODate; prio: number; seq: number; adj: Exclude<Adjustment, { kind: "lot_override" }> }
  | { kind: "snap"; date: ISODate; prio: number; seq: number };

class AccountState {
  lots = new Map<string, Lot[]>();
  pools = new Map<string, Decimal>();
  cash = ZERO;
  constructor(public id: string) {}
  lotsFor(key: string): Lot[] {
    let l = this.lots.get(key);
    if (!l) this.lots.set(key, (l = []));
    return l;
  }
  qtyOf(key: string): Decimal {
    return (this.lots.get(key) ?? []).reduce((a, l) => a.plus(l.qty), ZERO);
  }
}

const isNeg = (d: Decimal | null | undefined) => !!d && d.isNeg() && !d.isZero();
const isPos = (d: Decimal | null | undefined) => !!d && d.isPos() && !d.isZero();
const abs = (d: Decimal | null | undefined) => (d ? d.abs() : ZERO);

function priority(t: EngineTxn): number {
  const desc = t.description.toUpperCase();
  switch (t.action) {
    case "BUY": return desc.includes("CLOSING CONTRACT") ? 30 : 0;
    case "SELL": return desc.includes("OPEN CONTRACT") ? 0 : 30;
    case "REINVEST":
    case "TRANSFER_IN": return 0;
    case "TRANSFER_OUT": return 10;
    case "JOURNAL": return isNeg(t.quantity) ? 10 : isPos(t.quantity) ? 20 : 30;
    case "OPTION_EXPIRE":
    case "OPTION_ASSIGN": return 40;
    default: return 30;
  }
}

/** Signed share delta a transaction applies to its security (null = none). */
function qtyDelta(t: EngineTxn): Decimal | null {
  if (!t.securityKey || !t.quantity || t.quantity.isZero()) return null;
  switch (t.action) {
    case "BUY":
    case "REINVEST":
    case "TRANSFER_IN": return t.quantity.abs();
    case "SELL":
    case "TRANSFER_OUT": return t.quantity.abs().neg();
    case "JOURNAL":
    case "SWEEP": return t.quantity;
    default: return null;
  }
}

export function sortLotsFIFO(lots: Lot[]): Lot[] {
  return lots.sort((a, b) => {
    if (a.openDate === b.openDate) return a.seq - b.seq;
    if (a.openDate === null) return -1; // undated (pre-history / assumed long-term) = oldest
    if (b.openDate === null) return 1;
    return a.openDate < b.openDate ? -1 : 1;
  });
}

export function computePortfolio(input: EngineInput): EngineOutput {
  const tracked = input.trackedAccount;
  const meta = (k: string): SecurityMeta => input.securities[k] ?? { key: k };
  const warnings: Warning[] = [];
  const closures: Closure[] = [];
  const income: IncomeEvent[] = [];
  const expenses: ExpenseEvent[] = [];
  const flows: FlowEvent[] = [];
  const timeline: DayState[] = [];
  const baselineDiffs: BaselineDiff[] = [];
  const accounts = new Map<string, AccountState>();
  const acct = (id: string) => {
    let a = accounts.get(id);
    if (!a) accounts.set(id, (a = new AccountState(id)));
    return a;
  };
  acct(tracked);
  let lotSeq = 0;
  const lotOpeningTxn = new Map<string, number | string | null>();
  const overrides = new Map<string, Extract<Adjustment, { kind: "lot_override" }>>();
  for (const a of input.adjustments ?? []) if (a.kind === "lot_override") overrides.set(a.lotKey, a);

  const asOf = input.asOf ?? null;
  const txns = input.txns.filter((t) => !asOf || t.tradeDate <= asOf);

  // Pools: deposit-sweep style holdings tracked as dollars, without lots.
  const poolKeys = new Set<string>();
  for (const [k, m] of Object.entries(input.securities)) if (m.isPool) poolKeys.add(k);
  for (const t of txns) if (t.action === "SWEEP" && t.securityKey) poolKeys.add(t.securityKey);
  const isPool = (k: string) => poolKeys.has(k);
  const isOption = (k: string) => meta(k).isOption || k.startsWith("OPT:");
  const multiplier = (k: string) => meta(k).multiplier ?? (k.startsWith("OPT:") ? 100 : 1);
  const isFixedNav = (k: string) => meta(k).kind === "mmf";
  const costMethod = (k: string): CostMethod => meta(k).costMethod ?? input.defaultCostMethod;

  // ---------- events ----------
  const events: Event[] = [];
  let seq = 0;
  for (const t of txns) events.push({ kind: "txn", date: t.tradeDate, prio: priority(t), seq: t.fileSeq * 1e-6 + seq++ * 1e-12, txn: t });
  for (const a of input.adjustments ?? []) {
    if (a.kind === "lot_override") continue;
    if (asOf && a.date > asOf) continue;
    events.push({ kind: "adj", date: a.date, prio: a.kind === "split" ? -10 : 25, seq: seq++, adj: a });
  }
  const baseline = input.mode === "baseline" && input.baseline && (!asOf || input.baseline.asOf <= asOf) ? input.baseline : null;
  if (baseline) events.push({ kind: "snap", date: baseline.asOf, prio: 99, seq: seq++ });
  events.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.prio !== b.prio ? a.prio - b.prio : a.seq - b.seq));

  // ---------- helpers ----------
  const newLot = (p: Omit<Lot, "seq" | "openDateAssumed" | "costEstimated" | "provenance"> & Partial<Pick<Lot, "openDateAssumed" | "costEstimated" | "provenance">>): Lot => {
    const lot: Lot = { openDateAssumed: p.openDate === null, costEstimated: false, provenance: {}, ...p, seq: lotSeq++ };
    // MMFs hold a fixed $1 NAV: an unknown cost is exactly the quantity.
    if (lot.cost === null && isFixedNav(lot.securityKey) && !lot.qty.isNeg()) {
      lot.cost = lot.qty;
      lot.costOpened = lot.qtyOpened;
      lot.provenance = { ...lot.provenance, costFrom: "fixed_nav" };
    }
    const o = overrides.get(lot.key);
    if (o) {
      if (o.openDate !== undefined) {
        lot.openDate = o.openDate ?? null;
        lot.openDateAssumed = lot.openDate === null;
      }
      if (o.cost !== undefined && o.cost !== null) {
        lot.costOpened = o.cost;
        lot.cost = o.cost.times(lot.qty).div(lot.qtyOpened);
        lot.costEstimated = false;
      }
      lot.provenance = { ...lot.provenance, overrideId: o.id };
    }
    if (!lotOpeningTxn.has(lot.key)) lotOpeningTxn.set(lot.key, lot.openingTxnId);
    return lot;
  };

  const addClosure = (a: AccountState, c: Closure) => {
    if (a.id === tracked) closures.push(c);
  };

  /** Close long lots FIFO (or average cost). Returns the unfilled quantity. */
  const closeLong = (a: AccountState, key: string, q: Decimal, proceedsTotal: Decimal, date: ISODate, txnId: number | string | null, kind: Closure["kind"]): Decimal => {
    const lots = sortLotsFIFO(a.lotsFor(key)).filter((l) => l.qty.isPos());
    let remaining = q;
    let allocated = ZERO;
    const avg = costMethod(key) === "AVERAGE" ? averageCost(lots) : undefined;
    for (const lot of lots) {
      if (remaining.isZero()) break;
      const take = Decimal.min(lot.qty, remaining);
      const frac = take.div(lot.qty);
      const isLast = take.eq(remaining);
      const proceeds = isLast ? proceedsTotal.minus(allocated) : proceedsTotal.times(take).div(q);
      allocated = allocated.plus(proceeds);
      let cost: Decimal | null;
      if (avg) cost = avg.times(take);
      else cost = lot.cost === null ? null : lot.cost.times(frac);
      lot.qty = lot.qty.minus(take);
      if (lot.cost !== null) lot.cost = avg ? avg.times(lot.qty) : lot.cost.minus(cost ?? ZERO);
      remaining = remaining.minus(take);
      addClosure(a, {
        lotKey: lot.key, securityKey: key, closeTxnId: txnId, closeDate: date, openDate: lot.openDate, kind,
        qty: take, proceeds, cost, gain: cost === null ? null : proceeds.minus(cost),
        term: lot.openDate === null ? "long" : isLongTerm(lot.openDate, date) ? "long" : "short",
        termAssumed: lot.openDate === null, costEstimated: lot.costEstimated, washSale: false, washTxnIds: [],
      });
    }
    if (avg) for (const l of lots) if (l.cost !== null) l.cost = avg.times(l.qty);
    prune(a, key);
    return remaining;
  };

  /** Close short lots (written options). `costTotal` = what it cost to close (≥0). */
  const closeShort = (a: AccountState, key: string, q: Decimal, costTotal: Decimal, date: ISODate, txnId: number | string | null, kind: Closure["kind"]): Decimal => {
    const lots = sortLotsFIFO(a.lotsFor(key)).filter((l) => l.qty.isNeg());
    let remaining = q;
    let allocated = ZERO;
    for (const lot of lots) {
      if (remaining.isZero()) break;
      const take = Decimal.min(lot.qty.abs(), remaining);
      const frac = take.div(lot.qty.abs());
      const isLast = take.eq(remaining);
      const cost = isLast ? costTotal.minus(allocated) : costTotal.times(take).div(q);
      allocated = allocated.plus(cost);
      const premium = lot.cost === null ? null : lot.cost.times(frac).neg(); // lot.cost is negative (credit)
      lot.qty = lot.qty.plus(take);
      if (lot.cost !== null) lot.cost = lot.cost.minus(lot.cost.times(frac));
      remaining = remaining.minus(take);
      addClosure(a, {
        lotKey: lot.key, securityKey: key, closeTxnId: txnId, closeDate: date, openDate: lot.openDate, kind,
        qty: take, proceeds: premium ?? ZERO, cost, gain: premium === null ? null : premium.minus(cost),
        term: "short", termAssumed: false, costEstimated: lot.costEstimated, washSale: false, washTxnIds: [],
      });
    }
    prune(a, key);
    return remaining;
  };

  const prune = (a: AccountState, key: string) => {
    const l = a.lots.get(key);
    if (l) a.lots.set(key, l.filter((x) => !x.qty.isZero()));
  };

  // in-kind transfers in flight: `${destAccount}|${key}|${date}` → lot pieces
  const inFlight = new Map<string, Lot[]>();

  /** Remove q shares FIFO from `a` without realising gains; returns the moved pieces. */
  const transferOut = (a: AccountState, key: string, q: Decimal, txn: EngineTxn): Lot[] => {
    const lots = sortLotsFIFO(a.lotsFor(key)).filter((l) => l.qty.isPos());
    const pieces: Lot[] = [];
    let remaining = q;
    for (const lot of lots) {
      if (remaining.isZero()) break;
      const take = Decimal.min(lot.qty, remaining);
      const whole = take.eq(lot.qty);
      const frac = take.div(lot.qty);
      const costPart = lot.cost === null ? null : whole ? lot.cost : lot.cost.times(frac);
      const costOpenedPart = lot.costOpened === null ? null : lot.costOpened.times(take).div(lot.qtyOpened);
      pieces.push({
        ...lot,
        key: whole && lot.qty.eq(lot.qtyOpened) ? lot.key : `${lot.key}>${txn.uid.slice(0, 12)}`,
        qty: take, qtyOpened: take, cost: costPart, costOpened: costPart ?? costOpenedPart,
        provenance: { ...lot.provenance, transferredFrom: a.id, originalLotKey: lot.key, transferTxnId: txn.id },
      });
      lot.qty = lot.qty.minus(take);
      if (lot.cost !== null && costPart !== null) lot.cost = lot.cost.minus(costPart);
      remaining = remaining.minus(take);
    }
    prune(a, key);
    if (isPos(remaining) && a.id === tracked) {
      warnings.push({ code: "OVERSELL", severity: "warn", message: `Transfer out of ${remaining.toFixed()} ${key} exceeds known holdings`, securityKey: key, date: txn.tradeDate, txnId: txn.id });
    }
    return pieces;
  };

  const transferIn = (a: AccountState, key: string, q: Decimal, from: string | null, txn: EngineTxn): Lot[] => {
    const created: Lot[] = [];
    let remaining = q;
    const queueKey = `${a.id}|${key}|${txn.tradeDate}`;
    const queue = from ? inFlight.get(queueKey) ?? [] : [];
    while (isPos(remaining) && queue.length) {
      const piece = queue[0];
      if (piece.qty.lte(remaining)) {
        queue.shift();
        remaining = remaining.minus(piece.qty);
        created.push(newLot({ ...piece, account: a.id, basisSource: piece.basisSource === "missing_history" ? "journal_unknown" : "transfer_in" }));
      } else {
        const frac = remaining.div(piece.qty);
        const part: Lot = { ...piece, key: `${piece.key}#${txn.uid.slice(0, 8)}`, qty: remaining, qtyOpened: remaining, cost: piece.cost?.times(frac) ?? null, costOpened: piece.cost?.times(frac) ?? null };
        piece.qty = piece.qty.minus(remaining);
        if (piece.cost) piece.cost = piece.cost.minus(part.cost!);
        piece.qtyOpened = piece.qty;
        piece.costOpened = piece.cost;
        created.push(newLot({ ...part, account: a.id, basisSource: part.basisSource === "missing_history" ? "journal_unknown" : "transfer_in" }));
        remaining = ZERO;
      }
    }
    if (isPos(remaining)) {
      if (from && a.id === tracked && accounts.has(from)) {
        warnings.push({ code: "TRANSFER_UNMATCHED", severity: "info", message: `In-kind ${key} from ${from}: ${remaining.toFixed()} shares had no matching lots in the source history (cost unknown)`, securityKey: key, date: txn.tradeDate, txnId: txn.id });
      }
      created.push(newLot({
        key: `J:${txn.uid}`, securityKey: key, account: a.id, openDate: null, qtyOpened: remaining, qty: remaining,
        costOpened: null, cost: null, basisSource: "journal_unknown", openingTxnId: txn.id,
        provenance: { transferredFrom: from, transferTxnId: txn.id },
      }));
    }
    a.lotsFor(key).push(...created);
    return created;
  };

  // ---------- pre-history seeding ----------
  {
    const running = new Map<string, Decimal>();
    const minRun = new Map<string, Decimal>();
    for (const e of events) {
      if (e.kind !== "txn") continue;
      const t = e.txn;
      if (!t.securityKey || isPool(t.securityKey) || isOption(t.securityKey)) continue;
      if (t.action === "SELL" && t.description.toUpperCase().includes("OPEN CONTRACT")) continue;
      const d = qtyDelta(t);
      if (!d) continue;
      const k = `${t.account}|${t.securityKey}`;
      const r = (running.get(k) ?? ZERO).plus(d);
      running.set(k, r);
      if (r.lt(minRun.get(k) ?? ZERO)) minRun.set(k, r);
    }
    for (const [k, m] of minRun) {
      if (!m.isNeg()) continue;
      const [account, key] = [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];
      const a = acct(account);
      a.lotsFor(key).push(newLot({
        key: `H:${account}:${key}`, securityKey: key, account, openDate: null, qtyOpened: m.abs(), qty: m.abs(),
        costOpened: null, cost: null, basisSource: "missing_history", openingTxnId: null,
        provenance: { reason: "sells/transfers exceed known buys: holdings pre-date the history" },
      }));
      if (account === tracked) {
        warnings.push({ code: "OVERSELL", severity: input.mode === "replay" ? "warn" : "info", message: `${key}: sells exceed known holdings by ${m.abs().toFixed()} — history before the first transaction is missing (seeded an undated lot of unknown cost)`, securityKey: key });
      }
    }
  }

  // ---------- main loop ----------
  let currentDate: ISODate | null = null;
  // The portfolio's history starts with the tracked account's first event (lot-history
  // accounts may have earlier activity that is not part of the portfolio).
  let trackedStarted = false;
  const pushDay = () => {
    if (!currentDate || !trackedStarted) return;
    const a = acct(tracked);
    const q = new Map<string, Decimal>();
    for (const [k, l] of a.lots) {
      const s = l.reduce((x, y) => x.plus(y.qty), ZERO);
      if (!s.isZero()) q.set(k, s);
    }
    for (const [k, v] of a.pools) if (!v.isZero()) q.set(k, v);
    timeline.push({ date: currentDate, qty: q, coreCash: a.cash });
  };

  for (const e of events) {
    if (e.date !== currentDate) {
      pushDay();
      currentDate = e.date;
    }
    if (e.kind !== "txn" || e.txn.account === tracked) trackedStarted = true;
    if (e.kind === "snap") {
      applyBaseline();
      continue;
    }
    if (e.kind === "adj") {
      applyAdjustment(e.adj);
      continue;
    }
    processTxn(e.txn);
  }
  pushDay();

  function processTxn(t: EngineTxn) {
    const a = acct(t.account);
    const isTracked = t.account === tracked;
    const key = t.securityKey;
    const amount = t.amount ?? ZERO;
    if (t.action === "IGNORE") return;
    a.cash = a.cash.plus(amount);

    switch (t.action) {
      case "BUY":
      case "REINVEST": {
        if (!key || !t.quantity || t.quantity.isZero()) break;
        let q = t.quantity.abs();
        if (isPool(key)) {
          a.pools.set(key, (a.pools.get(key) ?? ZERO).plus(q));
          break;
        }
        const cost = t.amount !== null ? t.amount.abs() : t.price ? t.price.times(q).times(multiplier(key)) : null;
        const shortQty = a.lotsFor(key).filter((l) => l.qty.isNeg()).reduce((x, l) => x.plus(l.qty.abs()), ZERO);
        if (isPos(shortQty)) {
          const closeQ = Decimal.min(q, shortQty);
          const closeCost = cost ? cost.times(closeQ).div(q) : ZERO;
          closeShort(a, key, closeQ, closeCost, t.tradeDate, t.id, "buy_to_close");
          q = q.minus(closeQ);
          if (q.isZero()) break;
        }
        a.lotsFor(key).push(newLot({
          key: `T:${t.uid}`, securityKey: key, account: t.account, openDate: t.tradeDate, qtyOpened: q, qty: q,
          costOpened: cost, cost, basisSource: t.action === "REINVEST" ? "reinvest" : "buy", openingTxnId: t.id,
        }));
        break;
      }
      case "SELL": {
        if (!key || !t.quantity || t.quantity.isZero()) break;
        const q = t.quantity.abs();
        if (isPool(key)) {
          a.pools.set(key, (a.pools.get(key) ?? ZERO).minus(q));
          break;
        }
        const opening = t.description.toUpperCase().includes("OPEN CONTRACT");
        const left = opening ? q : closeLong(a, key, q, amount, t.tradeDate, t.id, "sell");
        if (isPos(left)) {
          if (opening || isOption(key)) {
            const premium = amount.times(left).div(q);
            a.lotsFor(key).push(newLot({
              key: `T:${t.uid}`, securityKey: key, account: t.account, openDate: t.tradeDate, qtyOpened: left.neg(), qty: left.neg(),
              costOpened: premium.neg(), cost: premium.neg(), basisSource: "short_open", openingTxnId: t.id,
            }));
          } else {
            // Pre-history seeding should make this unreachable; keep as a guard.
            addClosure(a, {
              lotKey: `X:${t.uid}`, securityKey: key, closeTxnId: t.id, closeDate: t.tradeDate, openDate: null, kind: "sell",
              qty: left, proceeds: amount.times(left).div(q), cost: null, gain: null, term: "long", termAssumed: true,
              costEstimated: false, washSale: false, washTxnIds: [],
            });
            if (isTracked) warnings.push({ code: "OVERSELL", severity: "warn", message: `Sell of ${q.toFixed()} ${key} exceeds holdings by ${left.toFixed()}`, securityKey: key, date: t.tradeDate, txnId: t.id });
          }
        }
        break;
      }
      case "SWEEP": {
        if (key && t.quantity) a.pools.set(key, (a.pools.get(key) ?? ZERO).plus(t.quantity));
        break;
      }
      case "DIVIDEND":
      case "INTEREST": {
        if (!isTracked) break;
        const cashLike = !key || isPool(key) || isFixedNav(key);
        if (!amount.isZero()) {
          income.push({ date: t.tradeDate, securityKey: key, amount, kind: cashLike ? "cash_yield" : t.action === "DIVIDEND" ? "dividend" : "interest", txnId: t.id });
        }
        if (t.taxWithheld && !t.taxWithheld.isZero()) {
          expenses.push({ date: t.tradeDate, securityKey: key, amount: t.taxWithheld.abs(), kind: "tax", txnId: t.id });
        }
        break;
      }
      case "DEPOSIT":
        if (isTracked && !amount.isZero()) flows.push({ date: t.tradeDate, kind: "deposit", amount, securityKey: null, quantity: null, costBasis: null, counterparty: null, txnId: t.id, description: t.description });
        break;
      case "JOURNAL":
      case "TRANSFER_IN":
      case "TRANSFER_OUT": {
        const cp = parseCounterparty(t.description);
        const inKind = !!key && !!t.quantity && !t.quantity.isZero();
        const signed = !inKind ? null : t.action === "TRANSFER_OUT" ? t.quantity!.abs().neg() : t.action === "TRANSFER_IN" ? t.quantity!.abs() : t.quantity!;
        let costBasis: Decimal | null = null;
        if (inKind && key && signed) {
          if (isPool(key)) {
            a.pools.set(key, (a.pools.get(key) ?? ZERO).plus(signed));
            costBasis = signed.abs();
          } else if (signed.isPos()) {
            const created = transferIn(a, key, signed, cp?.dir === "from" ? cp.account : null, t);
            costBasis = created.every((l) => l.cost !== null) ? created.reduce((x, l) => x.plus(l.cost!), ZERO) : null;
          } else {
            const pieces = transferOut(a, key, signed.abs(), t);
            costBasis = pieces.every((l) => l.cost !== null) ? pieces.reduce((x, l) => x.plus(l.cost!), ZERO) : null;
            const dest = cp?.dir === "to" ? cp.account : null;
            if (dest) {
              const qk = `${dest}|${key}|${t.tradeDate}`;
              inFlight.set(qk, [...(inFlight.get(qk) ?? []), ...pieces]);
            }
          }
        }
        if (isTracked) {
          const kind: FlowEvent["kind"] = t.action === "JOURNAL" ? (inKind ? "journal_in_kind" : "journal_cash") : inKind ? "transfer_in_kind" : "transfer_cash";
          if (inKind || !amount.isZero()) {
            flows.push({
              date: t.tradeDate, kind, amount: inKind ? (t.amount && !t.amount.isZero() ? t.amount : null) : amount,
              securityKey: inKind ? key : null, quantity: signed, costBasis: costBasis && signed?.isNeg() ? costBasis.neg() : costBasis,
              counterparty: cp?.account ?? null, txnId: t.id, description: t.description,
            });
          }
        }
        break;
      }
      case "FEE":
        if (isTracked && !amount.isZero()) expenses.push({ date: t.tradeDate, securityKey: key, amount: amount.neg(), kind: "fee", txnId: t.id });
        break;
      case "TAX":
        if (isTracked && !amount.isZero()) expenses.push({ date: t.tradeDate, securityKey: key, amount: amount.neg(), kind: "tax", txnId: t.id });
        break;
      case "OPTION_EXPIRE":
      case "OPTION_ASSIGN": {
        if (!key) break;
        const lots = a.lotsFor(key);
        const shortQ = lots.filter((l) => l.qty.isNeg()).reduce((x, l) => x.plus(l.qty.abs()), ZERO);
        const longQ = lots.filter((l) => l.qty.isPos()).reduce((x, l) => x.plus(l.qty), ZERO);
        const q = t.quantity && !t.quantity.isZero() ? t.quantity.abs() : null;
        const kind = t.action === "OPTION_EXPIRE" ? "expire" : "assign";
        if (isPos(shortQ)) closeShort(a, key, q ? Decimal.min(q, shortQ) : shortQ, ZERO, t.tradeDate, t.id, kind);
        else if (isPos(longQ)) closeLong(a, key, q ? Decimal.min(q, longQ) : longQ, ZERO, t.tradeDate, t.id, kind);
        break;
      }
      case "UNCLASSIFIED":
        if (isTracked) warnings.push({ code: "UNCLASSIFIED", severity: "warn", message: `Unclassified type "${t.rawType}" applied as cash-only — map it on the Data health page`, securityKey: key, date: t.tradeDate, txnId: t.id });
        break;
      case "CASH_ONLY":
      default:
        break;
    }
  }

  function applyAdjustment(adj: Exclude<Adjustment, { kind: "lot_override" }>) {
    if (adj.kind === "split") {
      for (const a of accounts.values()) {
        for (const lot of a.lots.get(adj.securityKey) ?? []) {
          lot.qty = lot.qty.times(adj.ratio);
          lot.qtyOpened = lot.qtyOpened.times(adj.ratio);
        }
      }
      return;
    }
    const a = acct(tracked);
    if (adj.quantity.isPos()) {
      a.lotsFor(adj.securityKey).push(newLot({
        key: `A:${adj.id}`, securityKey: adj.securityKey, account: tracked, openDate: adj.openDate ?? null,
        qtyOpened: adj.quantity, qty: adj.quantity, costOpened: adj.cost ?? null, cost: adj.cost ?? null,
        basisSource: "adjustment", openingTxnId: null, provenance: { adjustmentId: adj.id, reason: adj.reason },
      }));
    } else if (adj.quantity.isNeg()) {
      transferOut(a, adj.securityKey, adj.quantity.abs(), { id: `adj:${adj.id}`, uid: `adj${adj.id}`, tradeDate: adj.date } as EngineTxn);
    }
  }

  function applyBaseline() {
    if (!baseline) return;
    const a = acct(tracked);
    const bmap = new Map(baseline.holdings.map((h) => [h.securityKey, h]));
    // cash and pools
    const bCash = bmap.get(CASH_KEY);
    if (bCash) {
      if (!a.cash.eq(bCash.quantity)) {
        warnings.push({ code: "BASELINE_CASH_MISMATCH", severity: input.mode === "baseline" ? "info" : "warn", message: `Core cash: replay ${a.cash.toFixed(2)} vs baseline ${bCash.quantity.toFixed(2)}`, securityKey: CASH_KEY, date: baseline.asOf });
      }
      baselineDiffs.push({ securityKey: CASH_KEY, replayQty: a.cash, baselineQty: bCash.quantity, replayCost: null, baselineCost: bCash.reportedCost, resolution: "cash" });
      a.cash = bCash.quantity;
    }
    for (const h of baseline.holdings) {
      if (h.securityKey === CASH_KEY) continue;
      if (isPool(h.securityKey) || (meta(h.securityKey).kind === "sweep")) {
        poolKeys.add(h.securityKey);
        const cur = a.pools.get(h.securityKey) ?? ZERO;
        baselineDiffs.push({ securityKey: h.securityKey, replayQty: cur, baselineQty: h.quantity, replayCost: null, baselineCost: h.reportedCost, resolution: cur.eq(h.quantity) ? "match" : "snapped" });
        if (!cur.eq(h.quantity)) warnings.push({ code: "BASELINE_QTY_MISMATCH", severity: "info", message: `${h.securityKey}: replay ${cur.toFixed()} vs baseline ${h.quantity.toFixed()}`, securityKey: h.securityKey, date: baseline.asOf });
        a.pools.set(h.securityKey, h.quantity);
      }
    }
    for (const [k, v] of a.pools) {
      if (!bmap.has(k) && !v.isZero()) {
        baselineDiffs.push({ securityKey: k, replayQty: v, baselineQty: ZERO, replayCost: null, baselineCost: null, resolution: "removed" });
        a.pools.set(k, ZERO);
      }
    }
    const keys = new Set<string>([...a.lots.keys()].filter((k) => !a.qtyOf(k).isZero()));
    for (const h of baseline.holdings) if (h.securityKey !== CASH_KEY && !isPool(h.securityKey)) keys.add(h.securityKey);

    for (const key of keys) {
      const h = bmap.get(key);
      const lots = a.lotsFor(key);
      const replayQty = a.qtyOf(key);
      const known = lots.filter((l) => l.cost !== null);
      const replayCost = known.length === lots.length ? known.reduce((x, l) => x.plus(l.cost!), ZERO) : null;
      if (!h) {
        warnings.push({ code: "NOT_IN_BASELINE", severity: "warn", message: `${key}: replay holds ${replayQty.toFixed()} but the baseline has none — removed`, securityKey: key, date: baseline.asOf });
        baselineDiffs.push({ securityKey: key, replayQty, baselineQty: ZERO, replayCost, baselineCost: null, resolution: "removed" });
        a.lots.set(key, []);
        continue;
      }
      if (replayQty.eq(h.quantity) && lots.length) {
        const unknown = lots.filter((l) => l.cost === null);
        if (unknown.length && h.reportedCost !== null) {
          const knownCost = known.reduce((x, l) => x.plus(l.cost!), ZERO);
          const residual = h.reportedCost.minus(knownCost);
          const unknownQty = unknown.reduce((x, l) => x.plus(l.qty), ZERO);
          const perShare = residual.div(unknownQty);
          if (perShare.isNeg()) warnings.push({ code: "NEGATIVE_RESIDUAL", severity: "warn", message: `${key}: baseline cost ${h.reportedCost.toFixed(2)} is below the known lots' cost ${knownCost.toFixed(2)}`, securityKey: key, date: baseline.asOf });
          const exact = unknown.length === 1 && unknown[0].qty.eq(unknown[0].qtyOpened);
          for (const lot of unknown) {
            lot.cost = perShare.times(lot.qty);
            lot.costOpened = perShare.times(lot.qtyOpened);
            lot.costEstimated = !exact;
            lot.provenance = { ...lot.provenance, costFrom: exact ? "baseline_residual" : "baseline_residual_pro_rata", perShare: perShare.toFixed() };
            for (const c of closures) {
              if (c.lotKey !== lot.key || c.cost !== null) continue;
              c.cost = perShare.times(c.qty);
              c.gain = c.proceeds.minus(c.cost);
              c.costEstimated = true;
            }
            if (!exact) warnings.push({ code: "COST_ESTIMATED", severity: "info", message: `${key}: cost of lot ${lot.key} (and shares sold from it before the baseline) estimated pro-rata at ${perShare.toFixed(4)}/sh from the baseline cost`, securityKey: key, date: baseline.asOf });
          }
          baselineDiffs.push({ securityKey: key, replayQty, baselineQty: h.quantity, replayCost: knownCost, baselineCost: h.reportedCost, resolution: "residual_fill" });
        } else {
          if (replayCost && h.reportedCost && replayCost.minus(h.reportedCost).abs().gt("0.01")) {
            warnings.push({ code: "BASELINE_COST_MISMATCH", severity: "info", message: `${key}: computed cost ${replayCost.toFixed(2)} vs reported ${h.reportedCost.toFixed(2)} (reported cost kept separately)`, securityKey: key, date: baseline.asOf });
          }
          baselineDiffs.push({ securityKey: key, replayQty, baselineQty: h.quantity, replayCost, baselineCost: h.reportedCost, resolution: "match" });
        }
        continue;
      }
      // quantity differs (or nothing replayed): the snapshot wins
      if (!replayQty.isZero() || lots.length) {
        warnings.push({ code: "BASELINE_QTY_MISMATCH", severity: "warn", message: `${key}: replay ${replayQty.toFixed()} vs baseline ${h.quantity.toFixed()} — using the baseline`, securityKey: key, date: baseline.asOf });
      }
      a.lots.set(key, [newLot({
        key: `B:${key}:${baseline.asOf}`, securityKey: key, account: tracked, openDate: null,
        qtyOpened: h.quantity, qty: h.quantity, costOpened: h.reportedCost, cost: h.reportedCost,
        basisSource: "positions_snapshot", openingTxnId: null, provenance: { baselineAsOf: baseline.asOf },
      })]);
      baselineDiffs.push({ securityKey: key, replayQty, baselineQty: h.quantity, replayCost, baselineCost: h.reportedCost, resolution: replayQty.isZero() && !lots.length ? "added" : "snapped" });
    }
  }

  // ---------- wash sales (informational) ----------
  const buysByKey = new Map<string, EngineTxn[]>();
  for (const t of txns) {
    if (t.account !== tracked || !t.securityKey) continue;
    if ((t.action === "BUY" || t.action === "REINVEST") && t.quantity && !t.quantity.isZero() && !isPool(t.securityKey)) {
      buysByKey.set(t.securityKey, [...(buysByKey.get(t.securityKey) ?? []), t]);
    }
  }
  for (const c of closures) {
    if (c.kind !== "sell" || !c.gain || !c.gain.isNeg() || isFixedNav(c.securityKey)) continue;
    const opening = lotOpeningTxn.get(c.lotKey) ?? null;
    const hits = (buysByKey.get(c.securityKey) ?? []).filter((b) => b.id !== opening && Math.abs(dayDiff(b.tradeDate, c.closeDate)) <= 30);
    if (hits.length) {
      c.washSale = true;
      c.washTxnIds = hits.map((h) => h.id);
    }
  }

  // ---------- output ----------
  const a = acct(tracked);
  const positions: PositionOut[] = [];
  const openLots: Lot[] = [];
  for (const [key, lots] of a.lots) {
    const live = sortLotsFIFO(lots.filter((l) => !l.qty.isZero()));
    if (!live.length) continue;
    const qty = live.reduce((x, l) => x.plus(l.qty), ZERO);
    if (qty.isZero()) continue;
    const knownLots = live.filter((l) => l.cost !== null);
    const dates = live.map((l) => l.openDate).filter(Boolean) as string[];
    positions.push({
      securityKey: key, quantity: qty, lots: live,
      costBasis: knownLots.length ? knownLots.reduce((x, l) => x.plus(l.cost!), ZERO) : null,
      costComplete: knownLots.length === live.length,
      firstOpenDate: live.some((l) => l.openDate === null) ? null : dates.sort()[0] ?? null,
    });
    openLots.push(...live);
    if (knownLots.length !== live.length) warnings.push({ code: "COST_UNKNOWN", severity: "warn", message: `${key}: ${live.length - knownLots.length} open lot(s) with unknown cost`, securityKey: key });
  }
  for (const c of closures) {
    if (c.cost === null) warnings.push({ code: "COST_UNKNOWN", severity: "warn", message: `${c.securityKey}: ${c.qty.toFixed()} sold on ${c.closeDate} from lot ${c.lotKey} has unknown cost — enter it to include in realized G/L`, securityKey: c.securityKey, date: c.closeDate, txnId: c.closeTxnId });
  }
  const undated = openLots.filter((l) => l.openDate === null);
  if (undated.length) warnings.push({ code: "OPEN_DATE_ASSUMED", severity: "info", message: `${undated.length} open lot(s) have no acquisition date (treated as long-term until edited)` });
  const lastDate = asOf ?? timeline.at(-1)?.date ?? null;
  for (const l of openLots) {
    const exp = meta(l.securityKey).expiry;
    if (exp && lastDate && exp < lastDate) warnings.push({ code: "OPTION_EXPIRED_OPEN", severity: "warn", message: `${l.securityKey} expired ${exp} but is still open — map the expiration/assignment row`, securityKey: l.securityKey });
  }

  return {
    asOf: lastDate,
    positions: positions.sort((x, y) => (x.securityKey < y.securityKey ? -1 : 1)),
    pools: new Map([...a.pools].filter(([, v]) => !v.isZero())),
    coreCash: a.cash,
    closures, income, expenses, flows, timeline, warnings, baselineDiffs, openLots,
  };
}

function averageCost(lots: Lot[]): Decimal | null {
  const q = lots.reduce((x, l) => x.plus(l.qty), ZERO);
  if (q.isZero()) return ZERO;
  if (lots.some((l) => l.cost === null)) return null;
  return lots.reduce((x, l) => x.plus(l.cost!), ZERO).div(q);
}

function dayDiff(a: ISODate, b: ISODate): number {
  return (Date.parse(b) - Date.parse(a)) / 86_400_000;
}

export { D };
