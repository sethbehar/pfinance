import { createHash } from "node:crypto";
import { parseNum } from "../money";
import { parseUSDate, type ISODate } from "../dates";
import { clean, parseCsv, stripBOM } from "./common";
import { parseOption, type OptionSymbol } from "./options";

export const TXN_REQUIRED_COLUMNS = [
  "Trade Date", "Settlement Date", "Account Number", "Type", "Description", "Cusip", "Ticker",
  "Security Type", "Price USD", "Quantity", "Amount USD",
] as const;

export interface ParsedTxn {
  /** 1-based data row number in the file (header excluded). */
  rowNumber: number;
  /** Order within the file, oldest first (file is newest-first). */
  fileSeq: number;
  raw: Record<string, string>;
  tradeDate: ISODate;
  postDate: ISODate | null;
  settleDate: ISODate | null;
  accountName: string | null;
  accountNumber: string;
  accountType: string | null;
  type: string;
  description: string;
  cusip: string | null;
  ticker: string | null;
  securityType: string | null;
  currency: string | null;
  price: string | null;
  quantity: string | null;
  amount: string | null;
  income: string | null;
  commission: string | null;
  taxWithheld: string | null;
  glShort: string | null;
  glLong: string | null;
  tranCode: string | null;
  option: OptionSymbol | null;
  fingerprint: string;
  occurrenceIndex: number;
}

export interface TxnParseResult {
  rows: ParsedTxn[];
  errors: { rowNumber: number; message: string }[];
  minDate: ISODate | null;
  maxDate: ISODate | null;
}

const normSpace = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim().toUpperCase();

/**
 * SHA-256 over the normalised key fields. Numbers are canonicalised so that
 * "50" and "50.00" (or "1,000" vs "1000") fingerprint identically.
 */
export function fingerprintTxn(t: Pick<ParsedTxn,
  "tradeDate" | "settleDate" | "accountNumber" | "type" | "cusip" | "ticker" | "quantity" | "amount" | "price" | "description">): string {
  const key = [
    t.tradeDate, t.settleDate ?? "", normSpace(t.accountNumber), normSpace(t.type),
    normSpace(t.cusip), normSpace(t.ticker), t.quantity ?? "", t.amount ?? "", t.price ?? "", normSpace(t.description),
  ].join("\u001f");
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export function parseTransactionsCsv(text: string): TxnParseResult {
  const { fields, rows } = parseCsv(stripBOM(text));
  const missing = TXN_REQUIRED_COLUMNS.filter((c) => !fields.includes(c));
  if (missing.length) throw new Error(`Not a transactions export: missing columns ${missing.join(", ")}`);

  const out: ParsedTxn[] = [];
  const errors: TxnParseResult["errors"] = [];
  rows.forEach((r, i) => {
    const rowNumber = i + 1;
    try {
      const tradeDate = parseUSDate(r["Trade Date"]);
      if (!tradeDate) throw new Error(`bad Trade Date "${r["Trade Date"]}"`);
      const accountNumber = clean(r["Account Number"]);
      if (!accountNumber) throw new Error("missing Account Number");
      const type = clean(r["Type"]);
      if (!type) throw new Error("missing Type");
      const securityType = clean(r["Security Type"]);
      const ticker = clean(r["Ticker"]);
      const description = (r["Description"] ?? "").trim();
      const looksOption = securityType?.toLowerCase() === "option" || /\b(CALL|PUT)\b/.test(ticker ?? "");
      const base = {
        rowNumber,
        fileSeq: rows.length - i, // reverse chronological file → oldest gets 1
        raw: r,
        tradeDate,
        postDate: parseUSDate(r["Post Date"]),
        settleDate: parseUSDate(r["Settlement Date"]),
        accountName: clean(r["Account Name"]),
        accountNumber,
        accountType: clean(r["Account Type"]),
        type,
        description,
        cusip: clean(r["Cusip"]),
        ticker,
        securityType,
        currency: clean(r["Local Currency"]),
        price: parseNum(r["Price USD"]),
        quantity: parseNum(r["Quantity"]),
        amount: parseNum(r["Amount USD"]),
        income: parseNum(r["Income USD"]),
        commission: parseNum(r["Commissions USD"]),
        taxWithheld: parseNum(r["Tax Withheld"]),
        glShort: parseNum(r["G/L Short USD"]),
        glLong: parseNum(r["G/L Long USDs"]),
        tranCode: clean(r["Tran Code"]),
        option: looksOption ? parseOption(ticker, description) : null,
      };
      out.push({ ...base, fingerprint: fingerprintTxn(base), occurrenceIndex: 0 });
    } catch (e) {
      errors.push({ rowNumber, message: (e as Error).message });
    }
  });

  // occurrence_index: 0,1,2… among identical rows, counted in chronological file order
  const seen = new Map<string, number>();
  [...out].sort((a, b) => a.fileSeq - b.fileSeq).forEach((t) => {
    const n = seen.get(t.fingerprint) ?? 0;
    t.occurrenceIndex = n;
    seen.set(t.fingerprint, n + 1);
  });

  const dates = out.map((t) => t.tradeDate).sort();
  return { rows: out, errors, minDate: dates[0] ?? null, maxDate: dates[dates.length - 1] ?? null };
}
