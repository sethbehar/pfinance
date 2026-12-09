import { asc, desc, eq, isNull, sql } from "drizzle-orm";
import * as s from "../db/schema";
import type { DB } from "../db/types";

export async function getLedger(db: DB) {
  const rows = await db.select({
    id: s.transactions.id, date: s.transactions.tradeDate, settle: s.transactions.settleDate, account: s.transactions.accountNumber,
    scope: s.transactions.scope, type: s.transactions.type, action: s.transactions.normalizedAction, ticker: s.securities.ticker,
    rawTicker: s.transactions.ticker, description: s.transactions.description, quantity: s.transactions.quantity,
    price: s.transactions.price, amount: s.transactions.amount, importId: s.transactions.importId,
  }).from(s.transactions).leftJoin(s.securities, eq(s.securities.id, s.transactions.securityId))
    .orderBy(desc(s.transactions.tradeDate), desc(s.transactions.fileSeq));
  return rows;
}
export type LedgerRow = Awaited<ReturnType<typeof getLedger>>[number];

export async function getImports(db: DB) {
  return db.select().from(s.imports).orderBy(desc(s.imports.createdAt), desc(s.imports.id));
}

export async function getAdjustments(db: DB) {
  return db.select({ a: s.adjustments, ticker: s.securities.ticker }).from(s.adjustments).leftJoin(s.securities, eq(s.securities.id, s.adjustments.securityId)).orderBy(desc(s.adjustments.id));
}

export async function getAliases(db: DB) {
  return db.select({ id: s.securityAliases.id, alias: s.securityAliases.aliasKey, note: s.securityAliases.note, ticker: s.securities.ticker, key: s.securities.key })
    .from(s.securityAliases).innerJoin(s.securities, eq(s.securities.id, s.securityAliases.securityId)).orderBy(asc(s.securityAliases.aliasKey));
}

export async function unclassifiedTypes(db: DB, tracked: string) {
  return db.select({ type: s.transactions.type, n: sql<number>`count(*)::int` }).from(s.transactions)
    .where(sql`${s.transactions.accountNumber} = ${tracked} AND ${s.transactions.normalizedAction} = 'UNCLASSIFIED'`).groupBy(s.transactions.type);
}

export async function rawTypes(db: DB) {
  return db.select({ type: s.transactions.type, n: sql<number>`count(*)::int` }).from(s.transactions).groupBy(s.transactions.type).orderBy(s.transactions.type);
}

export { isNull };
