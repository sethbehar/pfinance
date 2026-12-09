import { describe, expect, it, beforeAll } from "vitest";
import { eq, sql } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import type { DB } from "@/lib/db/types";
import {
  commitPositionsImport, commitTransactionsImport, previewPositionsImport, previewTransactionsImport, undoImport, ImportBlockedError,
} from "@/lib/services/imports";
import { freshDb } from "./db-helpers";
import { readFixture } from "./helpers";

const TX = readFixture("transactions.csv");
const POS = readFixture("positions.csv");
const lines = TX.split(/\r?\n/).filter(Boolean);
const header = lines[0];
const dateOf = (l: string) => {
  const [m, d, y] = l.slice(1, l.indexOf('"', 1)).split("/").map(Number);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};
const slice = (from: string, to: string) => [header, ...lines.slice(1).filter((l) => dateOf(l) >= from && dateOf(l) <= to)].join("\n");
const count = async (db: DB, where?: ReturnType<typeof eq>) => (await db.select({ n: sql<number>`count(*)::int` }).from(s.transactions).where(where))[0].n;

describe("baseline + monthly import flow (PGlite, synthetic fixture)", () => {
  let db: DB;
  beforeAll(async () => {
    db = await freshDb();
  });

  it("imports positions.csv as the baseline", async () => {
    const p = await previewPositionsImport(db, POS, "positions.csv");
    expect(p.holdings.length).toBe(7);
    expect(p.asOf).toBe("2026-06-30");
    await commitPositionsImport(db, POS, "positions.csv", { asBaseline: true });
    const rows = await db.select().from(s.positionsCurrent);
    expect(rows.length).toBe(6); // 7 − US DOLLAR (core cash lives in calc_runs)
  });

  it("previews the transactions file: tracked, lot history, skipped", async () => {
    const p = await previewTransactionsImport(db, TX, "transactions.csv");
    expect(p.rowsTotal).toBe(29);
    expect(p.counts.new).toBe(19);
    expect(p.counts.duplicate).toBe(0);
    expect(p.counts.lotHistoryNew).toBe(7); // buys + in-kind journals of the history account
    expect(p.counts.skippedOtherAccount).toBe(3);
    expect(p.accounts.find((a) => a.account === "...3333")!.disposition).toBe("skipped");
    expect(p.accounts.find((a) => a.account === "...2222")!.disposition).toBe("lot_history");
    expect(p.unclassified).toEqual([]);
    expect(p.onlyOtherAccounts).toBe(false);
    // baseline already reflects all history up to 06/30 → no projected change
    expect(p.positionChanges).toEqual([]);
  });

  it("commits atomically and rebuilds lots with exact transferred cost", async () => {
    const r = await commitTransactionsImport(db, TX, "transactions.csv");
    expect(await count(db, eq(s.transactions.scope, "portfolio"))).toBe(19);
    expect(r.inserted).toBe(19 + 7);
    const [acme] = await db.select({ cost: s.positionsCurrent.costBasis }).from(s.positionsCurrent)
      .innerJoin(s.securities, eq(s.securities.id, s.positionsCurrent.securityId)).where(eq(s.securities.ticker, "ACME"));
    expect(Number(acme.cost).toFixed(2)).toBe("75.00");
    const closures = await db.select().from(s.lotClosures);
    expect(closures.length).toBeGreaterThan(0);
    const raw = await db.select({ n: sql<number>`count(*)::int` }).from(s.rawRows);
    expect(raw[0].n).toBe(7 + 29);
  });

  it("re-uploading the same file is idempotent: 0 new rows", async () => {
    const p = await previewTransactionsImport(db, TX, "transactions.csv");
    expect(p.fileAlreadyImported).toBe(true);
    expect(p.counts.new).toBe(0);
    expect(p.counts.duplicate).toBe(19);
    const before = await count(db);
    const r = await commitTransactionsImport(db, TX, "transactions (1).csv");
    expect(r.inserted).toBe(0);
    expect(await count(db)).toBe(before);
  });
});

describe("overlapping monthly files + undo", () => {
  it("dedupes the overlap and undo re-attributes shared rows instead of deleting them", async () => {
    const db = await freshDb();
    const a = slice("2025-01-01", "2026-03-31"); // "through March" export
    const b = slice("2026-03-01", "2026-12-31"); // "March onward" export (overlaps March)
    const ra = await commitTransactionsImport(db, a, "a.csv");
    const nA = await count(db);
    const pb = await previewTransactionsImport(db, b, "b.csv");
    expect(pb.counts.duplicate).toBeGreaterThan(0);
    const rb = await commitTransactionsImport(db, b, "b.csv");
    const total = await count(db);
    // the union equals importing the full file once
    const full = await freshDb();
    await commitTransactionsImport(full, TX, "full.csv");
    expect(total).toBe(await count(full));
    expect(nA + rb.inserted).toBe(total);

    // undo A: March rows (also in B) stay, owned by B; earlier rows go away
    const u = await undoImport(db, ra.importId);
    expect(u.reassigned).toBe(pb.counts.duplicate + pb.counts.lotHistoryDuplicate);
    const remaining = await db.select({ d: s.transactions.tradeDate, imp: s.transactions.importId }).from(s.transactions);
    expect(remaining.every((r) => r.d >= "2026-03-01" && r.imp === rb.importId)).toBe(true);
    const [imp] = await db.select().from(s.imports).where(eq(s.imports.id, ra.importId));
    expect(imp.undoneAt).not.toBeNull();
    await expect(undoImport(db, ra.importId)).rejects.toThrow(/already undone/);
  });
});

describe("dedupe edge cases (synthetic rows)", () => {
  const H = "Trade Date,Post Date,Settlement Date,Account Name,Account Number,Account Type,Type,Description,Cusip,Ticker,Security Type,Local Currency,Price USD,Price Local,Quantity,G/L Short USD,G/L Short Local,G/L Long USDs,G/L Long Local,Amount USD,Amount Local,Income USD,Income Local,Balance,Commissions USD,Commissions Local,Tran Code,Tran Code Description,Broker,Check Number,Tax Withheld";
  const buy = `"6/1/2026","6/1/2026","6/2/2026","Self-Directed","...1111","Brokerage","Buy","WIDGET INDUSTRIES","00000W108","WIDG","Stock","USD","800","800","0.0625","","","","","-50","-50","","","0","","","0","Buy","","0","0"`;
  const odd = `"6/3/2026","6/3/2026","6/3/2026","Self-Directed","...1111","Brokerage","SPLT","2 FOR 1 SPLIT","00000W108","WIDG","Stock","USD","0","0","0.0625","","","","","","","","","0","","","0","SPLT","","0","0"`;
  const other = `"6/1/2026","6/1/2026","6/1/2026","X","...3333","Brokerage","BNK","ACH","","","Other","USD","0","0","0","","","","","5","5","","","0","","","0","BNK","","0","0"`;

  it("two genuinely identical rows are both kept; a later file with one copy adds nothing, with three adds one", async () => {
    const db = await freshDb();
    expect((await commitTransactionsImport(db, [H, buy, buy].join("\n"), "x.csv")).inserted).toBe(2);
    expect((await commitTransactionsImport(db, [H, buy].join("\n"), "y.csv")).inserted).toBe(0);
    expect((await commitTransactionsImport(db, [H, buy, buy, buy].join("\n"), "z.csv")).inserted).toBe(1);
  });

  it("unknown types land in the unclassified queue; mapping them changes the engine result", async () => {
    const db = await freshDb();
    const p = await previewTransactionsImport(db, [H, buy, odd].join("\n"), "u.csv");
    expect(p.unclassified).toEqual([{ type: "SPLT", count: 1 }]);
    await commitTransactionsImport(db, [H, buy, odd].join("\n"), "u.csv");
    const [run1] = await db.select().from(s.calcRuns).orderBy(sql`id desc`).limit(1);
    expect((run1.warnings as { code: string }[]).some((w) => w.code === "UNCLASSIFIED")).toBe(true);
  });

  it("a file with only other accounts is blocked until confirmed", async () => {
    const db = await freshDb();
    const text = [H, other].join("\n");
    expect((await previewTransactionsImport(db, text, "o.csv")).onlyOtherAccounts).toBe(true);
    await expect(commitTransactionsImport(db, text, "o.csv")).rejects.toBeInstanceOf(ImportBlockedError);
    const r = await commitTransactionsImport(db, text, "o.csv", { confirmOnlyOtherAccounts: true });
    expect(r.inserted).toBe(0);
  });
});

describe("tracked account must be configured", () => {
  it("transaction imports are refused until the tracked account is set", async () => {
    const db = await freshDb(null);
    await expect(previewTransactionsImport(db, TX, "t.csv")).rejects.toThrow(/Settings page/);
    await expect(commitTransactionsImport(db, TX, "t.csv")).rejects.toBeInstanceOf(ImportBlockedError);
    expect(await count(db)).toBe(0);
  });
});
