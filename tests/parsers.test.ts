import { describe, expect, it } from "vitest";
import { parseTransactionsCsv, fingerprintTxn } from "@/lib/parsers/transactions";
import { parsePositionsCsv, splitPositionsTable } from "@/lib/parsers/positions";
import { detectFileKind } from "@/lib/parsers/detect";
import { parseOption, buildOcc } from "@/lib/parsers/options";
import { parseNum } from "@/lib/money";
import { parseUSDate, thirdFriday, isLongTerm } from "@/lib/dates";
import { readFixture, TRACKED } from "./helpers";

const txText = readFixture("transactions.csv");
const posText = readFixture("positions.csv");
const TX_HEADER = "Trade Date,Post Date,Settlement Date,Account Name,Account Number,Account Type,Type,Description,Cusip,Ticker,Security Type,Local Currency,Price USD,Price Local,Quantity,G/L Short USD,G/L Short Local,G/L Long USDs,G/L Long Local,Amount USD,Amount Local,Income USD,Income Local,Balance,Commissions USD,Commissions Local,Tran Code,Tran Code Description,Broker,Check Number,Tax Withheld";

describe("transactions export (synthetic fixture)", () => {
  const res = parseTransactionsCsv(txText);
  it("parses every data row with no errors", () => {
    expect(res.errors).toEqual([]);
    expect(res.rows.length).toBe(29);
  });
  it("splits tracked vs other accounts", () => {
    const mine = res.rows.filter((r) => r.accountNumber === TRACKED);
    expect(mine.length).toBe(19);
    const others = new Set(res.rows.filter((r) => r.accountNumber !== TRACKED).map((r) => r.accountNumber));
    expect([...others].sort()).toEqual(["...2222", "...3333"]);
  });
  it("strips the BOM from the first header", () => {
    expect(txText.charCodeAt(0)).toBe(0xfeff);
    expect(Object.keys(res.rows[0].raw)[0]).toBe("Trade Date");
  });
  it("normalises dates and keeps empty numbers as null", () => {
    const first = res.rows[0];
    expect(first.tradeDate).toBe("2026-05-20");
    expect(first.type).toBe("Buy");
    expect(first.amount).toBe("-55");
    expect(first.glShort).toBeNull();
    const inKind = res.rows.find((r) => r.type === "Journal" && r.ticker === "ACME" && r.accountNumber === TRACKED)!;
    expect(inKind.amount).toBeNull();
    expect(inKind.quantity).toBe("16");
  });
  it("detects the option row and its full expiry from the description", () => {
    const opt = res.rows.find((r) => r.securityType === "Option")!;
    expect(opt.option?.occ).toBe("ACME270319C00050000");
    expect(opt.option?.expiryInferred).toBe(false);
    expect(opt.quantity).toBe("-1");
  });
  it("date range and oldest-first fileSeq", () => {
    expect(res.minDate).toBe("2025-02-03");
    expect(res.maxDate).toBe("2026-05-20");
    const byseq = [...res.rows].sort((a, b) => a.fileSeq - b.fileSeq);
    expect(byseq[0].tradeDate).toBe("2025-02-03");
    expect(byseq.at(-1)!.tradeDate).toBe("2026-05-20");
  });
  it("fingerprints are unique (no identical rows)", () => {
    expect(new Set(res.rows.map((r) => r.fingerprint)).size).toBe(res.rows.length);
    expect(res.rows.every((r) => r.occurrenceIndex === 0)).toBe(true);
  });
});

describe("fingerprint + occurrence index", () => {
  const header = TX_HEADER;
  const row = `"6/1/2026","6/1/2026","6/2/2026","Self-Directed","...1111","Brokerage","Buy","X","111","XYZ","Stock","USD","10","10","1","","","","","-10","-10","","","0","","","0","Buy","","0","0"`;
  it("identical rows on the same day get occurrence 0,1,2", () => {
    const r = parseTransactionsCsv([header, row, row, row].join("\n"));
    expect(r.rows.map((x) => x.occurrenceIndex).sort()).toEqual([0, 1, 2]);
    expect(new Set(r.rows.map((x) => x.fingerprint)).size).toBe(1);
  });
  it("is insensitive to number formatting and whitespace", () => {
    const a = parseTransactionsCsv([header, row].join("\n")).rows[0];
    const b = parseTransactionsCsv([header, row.replace('"-10","-10"', '"-10.00","-10"').replace('"X"', '" x "')].join("\n")).rows[0];
    expect(fingerprintTxn(a)).toBe(fingerprintTxn(b));
  });
});

describe("positions export (synthetic fixture)", () => {
  const res = parsePositionsCsv(posText);
  it("stops at the blank line before FOOTNOTES", () => {
    expect(res.rows.length).toBe(7);
    expect(res.footnotes.length).toBe(2);
    expect(res.footnotes[0].startsWith("A,")).toBe(true);
    expect(splitPositionsTable(posText).table).not.toContain("FOOTNOTES");
  });
  it("parses thousands separators exactly", () => {
    const w = res.rows.find((r) => r.ticker === "WIDG")!;
    expect(w.value).toBe("2296");
    expect(w.cost).toBe("2055");
    expect(w.quantity).toBe("20.5");
    expect(res.rows.find((r) => r.ticker === "QACDS")!.quantity).toBe("2500.25");
  });
  it("as-of date, cash row and accounting method", () => {
    expect(res.asOf).toBe("2026-06-30");
    const cash = res.rows.find((r) => r.isCash)!;
    expect(cash.cusip).toBe("0USDPRAA7");
    expect(cash.quantity).toBe("2241.45");
    expect(res.rows.filter((r) => r.accountingMethod === "Average Cost").map((r) => r.ticker)).toEqual(["WIDG"]);
  });
  it("normalises the positions option format", () => {
    const opt = res.rows.find((r) => r.option)!;
    expect(opt.option!.occ).toBe("ACME270319C00050000");
    expect(opt.quantity).toBe("-1");
    expect(opt.cost).toBe("-119.95");
  });
});

describe("detectFileKind", () => {
  it("detects both export types", () => {
    expect(detectFileKind(txText)).toBe("transactions");
    expect(detectFileKind(posText)).toBe("positions");
    expect(detectFileKind("a,b,c\n1,2,3")).toBe("unknown");
  });
});

describe("option symbol normalisation", () => {
  it("all three broker formats give one canonical symbol", () => {
    const a = parseOption("ACME MAR 27 CALL 50.00", "CALL ACME 03/19/27 50 ACME CORP ROME: X OPEN CONTRACT");
    const b = parseOption("ACME CALL 03/19/27 $50.00", null);
    const c = parseOption("ACME MAR 27 CALL 50.00", null); // no description → third Friday
    const d = parseOption("ACME270319C00050000", null);
    for (const o of [a, b, c, d]) {
      expect(o?.occ).toBe("ACME270319C00050000");
      expect(o?.multiplier).toBe(100);
      expect(o?.putCall).toBe("C");
    }
    expect(c?.expiryInferred).toBe(true);
  });
  it("puts and fractional strikes", () => {
    expect(parseOption("WIDG PUT 01/16/26 $187.50", null)?.occ).toBe("WIDG260116P00187500");
    expect(buildOcc("SPY", "2027-12-17", "C", "600")).toBe("SPY271217C00600000");
  });
  it("non-options return null", () => {
    expect(parseOption("ACME", "ACME CORP")).toBeNull();
  });
});

describe("primitive parsing", () => {
  it("parseNum", () => {
    expect(parseNum("12,345.67")).toBe("12345.67");
    expect(parseNum("")).toBeNull();
    expect(parseNum("  ")).toBeNull();
    expect(parseNum("-0.01234")).toBe("-0.01234");
    expect(parseNum("(1,234.50)")).toBe("-1234.5");
    expect(parseNum("$1,000")).toBe("1000");
    expect(() => parseNum("abc")).toThrow();
  });
  it("dates", () => {
    expect(parseUSDate("1/2/2026")).toBe("2026-01-02");
    expect(parseUSDate("12/08/2026 07:00:00")).toBe("2026-12-08");
    expect(parseUSDate("")).toBeNull();
    expect(thirdFriday(2027, 3)).toBe("2027-03-19");
    expect(isLongTerm("2025-01-15", "2026-01-15")).toBe(false);
    expect(isLongTerm("2025-01-15", "2026-01-16")).toBe(true);
  });
});
