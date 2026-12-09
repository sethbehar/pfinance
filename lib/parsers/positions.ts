import { parseNum } from "../money";
import { parseUSDate, type ISODate } from "../dates";
import { clean, parseCsv, stripBOM } from "./common";
import { parseOption, type OptionSymbol } from "./options";

export interface ParsedPosition {
  rowNumber: number;
  raw: Record<string, string>;
  assetClass: string | null;
  assetStrategy: string | null;
  assetStrategyDetail: string | null;
  description: string;
  ticker: string | null;
  cusip: string | null;
  isin: string | null;
  quantity: string;
  price: string | null;
  value: string | null;
  /** cost as REPORTED by the broker (may be user-supplied, footnote X) */
  cost: string | null;
  unrealizedGL: string | null;
  todaysPriceChange: string | null;
  todaysValueChange: string | null;
  estAnnualIncome: string | null;
  dividendYield: string | null;
  sevenDayYield: string | null;
  accountingMethod: string | null;
  disclaimersCost: string | null;
  asOf: ISODate | null;
  pricingDate: ISODate | null;
  option: OptionSymbol | null;
  isCash: boolean;
}

export interface PositionsParseResult {
  rows: ParsedPosition[];
  asOf: ISODate | null;
  footnotes: string[];
}

/** Everything up to the first blank line is the table; after it comes FOOTNOTES. */
export function splitPositionsTable(text: string): { table: string; rest: string } {
  const lines = stripBOM(text).split(/\r?\n/);
  const blank = lines.findIndex((l, i) => i > 0 && l.replace(/[",\s]/g, "") === "");
  if (blank === -1) return { table: lines.join("\n"), rest: "" };
  return { table: lines.slice(0, blank).join("\n"), rest: lines.slice(blank + 1).join("\n") };
}

export function parsePositionsCsv(text: string): PositionsParseResult {
  const { table, rest } = splitPositionsTable(text);
  const { fields, rows } = parseCsv(table);
  for (const c of ["Asset Class", "Description", "Ticker", "CUSIP", "Quantity", "Cost", "As of"]) {
    if (!fields.includes(c)) throw new Error(`Not a positions export: missing column ${c}`);
  }
  const out: ParsedPosition[] = rows.map((r, i) => {
    const ticker = clean(r["Ticker"]);
    const description = (r["Description"] ?? "").trim();
    const quantity = parseNum(r["Quantity"]);
    if (quantity === null) throw new Error(`Positions row ${i + 1}: missing Quantity`);
    const option = /\b(CALL|PUT)\b/.test(ticker ?? "") ? parseOption(ticker, null) : null;
    const assetStrategy = clean(r["Asset Strategy"]);
    return {
      rowNumber: i + 1,
      raw: r,
      assetClass: clean(r["Asset Class"]),
      assetStrategy,
      assetStrategyDetail: clean(r["Asset Strategy Detail"]),
      description,
      ticker,
      cusip: clean(r["CUSIP"]),
      isin: clean(r["ISIN"]),
      quantity,
      price: parseNum(r["Price"]),
      value: parseNum(r["Value"]),
      cost: parseNum(r["Cost"]),
      unrealizedGL: parseNum(r["Unrealized G/L Amt."]),
      todaysPriceChange: parseNum(r["Today's Price Change"]),
      todaysValueChange: parseNum(r["Today's Value Change"]),
      estAnnualIncome: parseNum(r["Est. Annual Income"]),
      dividendYield: parseNum(r["Dividend Yield"]),
      sevenDayYield: parseNum(r["7-day average yield"]),
      accountingMethod: clean(r["Accounting Method"]),
      disclaimersCost: clean(r["Disclaimers-Cost"]),
      asOf: parseUSDate(r["As of"]),
      pricingDate: parseUSDate(r["Pricing Date"]),
      option,
      isCash: assetStrategy === "Cash" || description.toUpperCase() === "US DOLLAR",
    };
  });
  const asOfs = out.map((p) => p.asOf).filter(Boolean) as string[];
  const footnotes = rest.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && l.toUpperCase() !== "FOOTNOTES");
  return { rows: out, asOf: asOfs.sort().at(-1) ?? null, footnotes };
}
