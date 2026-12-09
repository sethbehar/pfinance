"use client";
import * as React from "react";
import type { LedgerRow } from "@/lib/services/queries";
import { fmtQty, fmtUSD } from "./fmt";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Table, TBody, THead, Td, Th } from "./ui/table";

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // neutralise spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function Ledger({ rows, tracked }: { rows: LedgerRow[]; tracked: string }) {
  const [f, setF] = React.useState({ q: "", from: "", to: "", account: tracked, type: "", ticker: "" });
  const [limit, setLimit] = React.useState(200);
  const accounts = [...new Set(rows.map((r) => r.account))];
  const types = [...new Set(rows.map((r) => r.type))].sort();
  const filtered = rows.filter((r) =>
    (!f.account || r.account === f.account) && (!f.type || r.type === f.type) && (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to) &&
    (!f.ticker || (r.ticker ?? r.rawTicker ?? "").toUpperCase().includes(f.ticker.toUpperCase())) &&
    (!f.q || `${r.description} ${r.ticker ?? ""} ${r.type}`.toLowerCase().includes(f.q.toLowerCase())));
  const exportCsv = () => {
    const head = ["Trade Date", "Settle Date", "Account", "Scope", "Type", "Action", "Ticker", "Description", "Quantity", "Price", "Amount"];
    const lines = [head.map(csvCell).join(","), ...filtered.map((r) => [r.date, r.settle, r.account, r.scope, r.type, r.action, r.ticker ?? r.rawTicker, r.description, r.quantity, r.price, r.amount].map(csvCell).join(","))];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const input = "h-8 rounded-md border border-border bg-card px-2 text-sm";
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col gap-1">Search<input className={input} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></label>
        <label className="flex flex-col gap-1">From<input type="date" className={input} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="flex flex-col gap-1">To<input type="date" className={input} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label className="flex flex-col gap-1">Account<select className={input} value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}><option value="">All</option>{accounts.map((a) => <option key={a} value={a}>{a}{a === tracked ? " (portfolio)" : " (lot history)"}</option>)}</select></label>
        <label className="flex flex-col gap-1">Type<select className={input} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">All</option>{types.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="flex flex-col gap-1">Ticker<input className={`${input} w-24`} value={f.ticker} onChange={(e) => setF({ ...f, ticker: e.target.value })} /></label>
        <Button size="sm" variant="outline" onClick={exportCsv}>Export CSV ({filtered.length})</Button>
      </div>
      <Table>
        <THead><tr><Th>Date</Th><Th>Account</Th><Th>Type</Th><Th>Ticker</Th><Th>Description</Th><Th className="text-right">Qty</Th><Th className="text-right">Price</Th><Th className="text-right">Amount</Th></tr></THead>
        <TBody>
          {filtered.slice(0, limit).map((r) => (
            <tr key={r.id}>
              <Td>{r.date}</Td><Td className="text-muted-foreground">{r.account}{r.scope !== "portfolio" ? <Badge className="ml-1">history</Badge> : null}</Td>
              <Td>{r.type}{r.action === "UNCLASSIFIED" ? <Badge tone="warn" className="ml-1">unclassified</Badge> : null}</Td>
              <Td>{r.ticker ?? r.rawTicker ?? ""}</Td><Td className="max-w-md truncate" title={r.description}>{r.description}</Td>
              <Td className="text-right">{r.quantity && Number(r.quantity) !== 0 ? fmtQty(r.quantity) : ""}</Td>
              <Td className="text-right">{r.price && Number(r.price) !== 0 ? fmtUSD(r.price) : ""}</Td>
              <Td className="text-right">{r.amount !== null ? fmtUSD(r.amount) : ""}</Td>
            </tr>
          ))}
        </TBody>
      </Table>
      {filtered.length > limit ? <Button size="sm" variant="ghost" className="mt-2" onClick={() => setLimit(limit + 500)}>Show more ({filtered.length - limit} hidden)</Button> : null}
    </div>
  );
}
