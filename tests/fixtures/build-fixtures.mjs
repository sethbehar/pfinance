// Generates the synthetic J.P. Morgan-format fixtures in this folder.
// Every account, security, CUSIP and amount here is invented.  Run: node tests/fixtures/build-fixtures.mjs
import { writeFileSync } from "node:fs";
const dir = import.meta.dirname;
const q = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
const A = "...1111", H = "...2222", X = "...3333";

const TX_COLS = ["Trade Date","Post Date","Settlement Date","Account Name","Account Number","Account Type","Type","Description","Cusip","Ticker","Security Type","Local Currency","Price USD","Price Local","Quantity","G/L Short USD","G/L Short Local","G/L Long USDs","G/L Long Local","Amount USD","Amount Local","Income USD","Income Local","Balance","Commissions USD","Commissions Local","Tran Code","Tran Code Description","Broker","Check Number","Tax Withheld"];
const ACME = { cusip: "00000A101", ticker: "ACME", st: "Stock" }, WIDG = { cusip: "00000W108", ticker: "WIDG", st: "Stock" };
const ZEN = { cusip: "00000N103", ticker: "ZEN", st: "Stock" }, GONE = { cusip: "00000G107", ticker: "GONE", st: "Stock" };
const MMF = { cusip: "00000M109", ticker: "FKTXX", st: "Money Market" }, SWEEP = { cusip: "", ticker: "QACDS", st: "Money Market" };
// [date M/D/YYYY, account, type, description, security|null, price, qty, amount]
const tx = [
  ["2/3/2025", H, "Buy", "ACME CORP COMMON STOCK UNSOLICITED", ACME, "20", "10", "-200"],
  ["9/2/2025", H, "Buy", "ACME CORP COMMON STOCK UNSOLICITED", ACME, "25", "6", "-150"],
  ["9/2/2025", H, "Buy", "FAKE TREASURY MONEY MARKET FUND UNSOLICITED", MMF, "1", "500", "-500"],
  ["1/5/2026", X, "Buy", "ZORP INDUSTRIES UNSOLICITED", { cusip: "00000Z105", ticker: "ZORP", st: "Stock" }, "10", "3", "-30"],
  ["1/6/2026", X, "FEE", "Account Termination Fee", null, "0", "0", "-75"],
  ["2/2/2026", H, "Journal", "ACME CORP TO (...1111) DIG", ACME, "0", "-16", ""],
  ["2/2/2026", A, "Journal", "ACME CORP FROM (...2222) DIG", ACME, "0", "16", ""],
  ["2/2/2026", H, "Journal", "FAKE TREASURY MONEY MARKET FUND TO (...1111) DIG", MMF, "0", "-500", ""],
  ["2/2/2026", A, "Journal", "FAKE TREASURY MONEY MARKET FUNDFROM (...2222) DIG", MMF, "0", "500", ""],
  ["2/2/2026", H, "Journal", "TO (...1111) DIG", null, "0", "0", "-1000"],
  ["2/2/2026", A, "Journal", "FROM (...2222) DIG", null, "0", "0", "1000"],
  ["2/2/2026", H, "Journal", "ZENITH LABS INC TO (...1111) DIG", ZEN, "0", "-10", ""],
  ["2/2/2026", A, "Journal", "ZENITH LABS INC FROM (...2222) DIG", ZEN, "0", "10", ""],
  ["2/2/2026", H, "Journal", "GONE HOLDINGS TO (...1111) DIG", GONE, "0", "-2", ""],
  ["2/2/2026", A, "Journal", "GONE HOLDINGS FROM (...2222) DIG", GONE, "0", "2", ""],
  ["3/2/2026", A, "Sell", "ZENITH LABS INC UNSOLICITED", ZEN, "50", "-4", "200"],
  ["3/3/2026", A, "Sell", "GONE HOLDINGS UNSOLICITED", GONE, "10", "-2", "20"],
  ["2/3/2026", A, "BNK", "BANKLINK ACH PULL 00000001", null, "0", "0", "5000"],
  ["2/4/2026", A, "Buy", "WIDGET INDUSTRIES INC COMMON STOCK UNSOLICITED", WIDG, "100", "20", "-2000"],
  ["2/4/2026", A, "DBS", "CHASE DEPOSIT SWEEP INTRA-DAY DEPOSIT", SWEEP, "0", "3000", "-3000"],
  ["3/16/2026", A, "Dividend", "WIDGET INDUSTRIES INC CASH DIV ON 20 SHS", WIDG, "0", "0", "15"],
  ["3/31/2026", A, "Dividend", "FAKE TREASURY MONEY MARKET FUND DIVIDEND", MMF, "0", "0", "1.5"],
  ["3/31/2026", A, "Interest", "CHASE DEPOSIT SWEEP MONTHLY INTEREST", null, "0", "0", "0.25"],
  ["3/31/2026", A, "Reinvest", "CHASE DEPOSIT SWEEP MONTHLY INTEREST REINVEST", SWEEP, "0", "0.25", "-0.25"],
  ["4/15/2026", A, "WDL", "CHASE DEPOSIT SWEEP INTRA-DAY WITHDRW", SWEEP, "0", "-500", "500"],
  ["4/15/2026", A, "Sell", "ACME CORP UNSOLICITED", ACME, "40", "-5", "200"],
  ["4/20/2026", A, "Sell", "ACME CORP UNSOLICITED", ACME, "30", "-8", "240"],
  ["5/1/2026", A, "Sell", "CALL ACME 03/19/27 50 ACME CORP UNSOLICITED", { cusip: "", ticker: "ACME MAR 27 CALL 50.00", st: "Option" }, "1.2", "-1", "119.95"],
  ["5/20/2026", A, "Buy", "WIDGET INDUSTRIES INC COMMON STOCK UNSOLICITED", WIDG, "110", "0.5", "-55"],
];
const txRow = ([d, acct, type, desc, sec, price, qty, amt]) => {
  const v = { "Trade Date": d, "Post Date": d, "Settlement Date": d, "Account Name": "Self-Directed", "Account Number": acct, "Account Type": "Brokerage",
    Type: type, Description: desc, Cusip: sec?.cusip, Ticker: sec?.ticker, "Security Type": sec?.st ?? "Other", "Local Currency": "USD",
    "Price USD": price, "Price Local": price, Quantity: qty, "Amount USD": amt, "Amount Local": amt, Balance: "0", "Tran Code": "0",
    "Tran Code Description": type, "Check Number": "0", "Tax Withheld": "0" };
  return TX_COLS.map((c) => q(v[c])).join(",");
};
// J.P. Morgan exports newest first
writeFileSync(`${dir}/transactions.csv`, "﻿" + [TX_COLS.map(q).join(","), ...[...tx].reverse().map(txRow)].join("\n") + "\n");

const POS_COLS = ["Asset Class","Asset Strategy","Asset Strategy Detail","Description","Ticker","CUSIP","Quantity","Base CCY","Local CCY","Price","PriceInd","Local Price","Today's Price Change","Price Change %","Pricing Date","Value","Today's Value Change","Value Change %","Local Value","Cost","Unit Cost","Local Unit Cost","Orig Cost (Base)","Orig Cost (Local)","Cost Source","Local Cost","Unrealized G/L Amt.","Orig. $ Gain/Loss (Base)","Orig. $ Gain/Loss (Local)","Local Unrealized G/L Amt.","Unrealized Gain/Loss (%)","Orig. % Gain/Loss (Base)","Orig. % Gain/Loss (Local)","Local Unrealized Gain/Loss (%)","Disallowed Loss (Base)","Disallowed Loss (Local)","Acquisition Date","Adj Date","Accrued/Income Earned","Local Accrued/Income Earned","Accrued Income","Local Accrued Income","Est. Annual Income","Local Est. Annual Income","YTM","Maturity Date","Coupon Rate","S&P Rating","Moody Rating","Buy/Call Amount","Buy/Call Currency","Sell/Put Amount","Sell/Put Currency","Market Spot Rate","Market Forward Rate","Contract Rate","Subscription Amount","Net Distributions","Used/Outstanding","Interest Rate","Finance Charges (MTD)","As of","Acct Type","Accounting Method","Current Face Value","Disclaimers-Cost","Disclaimers-Quantity","Dividend Yield","Amount invested","7-day average yield","ISIN"];
const pos = [
  ["Equity", "US Large Cap", "ACME CORP", "ACME", "00000A101", "3", "32", "96", "75", "Original Cost"],
  ["Equity", "US Small Cap", "WIDGET INDUSTRIES INC", "WIDG", "00000W108", "20.5", "112", "2,296", "2,055", "Average Cost"],
  ["Equity", "US Large Cap", "ACME CORP CALL 03/19/27 $50.00", "ACME CALL 03/19/27 $50.00", "00FAKEOP1", "-1", "0.9", "-90", "-119.95", "Original Cost"],
  ["Equity", "US Small Cap", "ZENITH LABS INC", "ZEN", "00000N103", "6", "55", "330", "180", "Original Cost"],
  ["Cash & Money Market Funds", "Money Market Funds", "FAKE TREASURY MONEY MARKET FUND", "FKTXX", "00000M109", "500", "1", "500", "500", "Original Cost"],
  ["Cash & Money Market Funds", "Money Market Funds", "CHASE DEPOSIT SWEEP", "QACDS", "", "2,500.25", "1", "2,500.25", "2,500.25", "Original Cost"],
  ["Cash & Money Market Funds", "Cash", "US DOLLAR", "", "0USDPRAA7", "2,241.45", "1", "2,241.45", "2,241.45", "Original Cost"],
];
const posRow = ([cls, strat, desc, ticker, cusip, qty, price, value, cost, method]) => {
  const v = { "Asset Class": cls, "Asset Strategy": strat, Description: desc, Ticker: ticker, CUSIP: cusip, Quantity: qty, "Base CCY": "USD",
    Price: price, PriceInd: "false", "Pricing Date": "06/29/2026 07:00:00", Value: value, Cost: cost, "As of": "06/30/2026", "Accounting Method": method };
  return POS_COLS.map((c) => q(v[c])).join(",");
};
writeFileSync(`${dir}/positions.csv`, "﻿" + [POS_COLS.map(q).join(","), ...pos.map(posRow), "", "FOOTNOTES",
  'A,"This security is held at average cost."', 'X,"Some or all of these shares include cost and/or acquisition date data not provided or validated."'].join("\n") + "\n");
console.log("fixtures written");
