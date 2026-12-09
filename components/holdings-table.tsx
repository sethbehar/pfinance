"use client";
import * as React from "react";
import type { HoldingRow } from "@/lib/engine/analytics";
import { Signed, fmtPct, fmtQty, fmtUSD } from "./fmt";
import { Badge } from "./ui/badge";
import { Table, TBody, THead, Td, Th } from "./ui/table";

type Key = "ticker" | "qty" | "price" | "value" | "weight" | "cost" | "unrealized" | "unrealizedPct" | "dayChange" | "holdingDays" | "estAnnualIncome" | "yield";
const COLS: [Key, string, boolean][] = [
  ["ticker", "Ticker", false], ["qty", "Qty", true], ["price", "Price", true], ["value", "Value", true], ["weight", "Weight", true],
  ["cost", "Cost", true], ["unrealized", "Unrealized $", true], ["unrealizedPct", "Unrealized %", true], ["dayChange", "Day chg", true],
  ["holdingDays", "Held", true], ["estAnnualIncome", "Est. income", true], ["yield", "Yield", true],
];

const val = (r: HoldingRow, k: Key): number | string => {
  if (k === "ticker") return r.ticker;
  const v = r[k as keyof HoldingRow] as string | number | null;
  return v === null || v === undefined ? -Infinity : Number(v);
};

const SOURCE: Record<string, string> = { live: "", close: "close", snapshot: "snapshot", fixed: "$1 NAV", none: "no price" };

export function HoldingsTable({ rows }: { rows: HoldingRow[] }) {
  const [sort, setSort] = React.useState<{ k: Key; dir: 1 | -1 }>({ k: "value", dir: -1 });
  const [open, setOpen] = React.useState<Set<string>>(new Set());
  const [q, setQ] = React.useState("");
  const sorted = React.useMemo(() => {
    const f = rows.filter((r) => !q || (r.ticker + " " + r.description).toLowerCase().includes(q.toLowerCase()));
    return [...f].sort((a, b) => {
      const x = val(a, sort.k), y = val(b, sort.k);
      return (typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number)) * sort.dir;
    });
  }, [rows, sort, q]);
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <div>
      <input aria-label="Filter holdings" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-3 h-8 w-56 rounded-md border border-border bg-card px-2 text-sm" />
      <Table>
        <THead>
          <tr>
            <Th className="w-6" />
            {COLS.map(([k, label, right]) => (
              <Th key={k} className={right ? "text-right" : ""} aria-sort={sort.k === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                <button className="hover:underline" onClick={() => setSort((s) => ({ k, dir: s.k === k ? (-s.dir as 1 | -1) : k === "ticker" ? 1 : -1 }))}>
                  {label}{sort.k === k ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
                </button>
              </Th>
            ))}
          </tr>
        </THead>
        <TBody>
          {sorted.map((r) => (
            <React.Fragment key={r.key}>
              <tr className="hover:bg-muted/50">
                <Td>
                  <button aria-label={`${open.has(r.key) ? "Hide" : "Show"} lots for ${r.ticker}`} aria-expanded={open.has(r.key)} onClick={() => toggle(r.key)} className="text-muted-foreground">{open.has(r.key) ? "▾" : "▸"}</button>
                </Td>
                <Td><div className="font-medium">{r.ticker}</div><div className="max-w-56 truncate text-[11px] text-muted-foreground" title={r.description}>{r.description}</div></Td>
                <Td className="text-right">{fmtQty(r.qty)}</Td>
                <Td className="text-right">{r.price ? fmtUSD(r.price) : "—"}{SOURCE[r.priceSource] ? <div className="text-[10px] text-muted-foreground">{SOURCE[r.priceSource]}</div> : null}</Td>
                <Td className="text-right">{fmtUSD(r.value)}</Td>
                <Td className="text-right">{fmtPct(r.weight)}</Td>
                <Td className="text-right">{r.cost ? fmtUSD(r.cost) : <Badge tone="warn">unknown</Badge>}{!r.costComplete && r.cost ? <div className="text-[10px] text-muted-foreground">partial</div> : null}</Td>
                <Td className="text-right"><Signed v={r.unrealized} /></Td>
                <Td className="text-right"><Signed v={r.unrealizedPct} pct /></Td>
                <Td className="text-right"><Signed v={r.dayChange} /></Td>
                <Td className="text-right">{r.holdingDays !== null ? `${r.holdingDays}d` : <span className="text-muted-foreground" title="Some lots have no acquisition date">pre-history</span>}</Td>
                <Td className="text-right">{r.estAnnualIncome ? fmtUSD(r.estAnnualIncome) : "—"}</Td>
                <Td className="text-right">{fmtPct(r.yield)}</Td>
              </tr>
              {open.has(r.key) ? (
                <tr className="bg-muted/40">
                  <td colSpan={COLS.length + 1} className="px-8 py-2">
                    <table className="w-full text-xs num">
                      <thead className="text-muted-foreground"><tr>
                        {["Lot", "Acquired", "Qty", "Cost", "Cost/sh", "Value", "Unrealized", "Term", "Basis source"].map((h) => <th key={h} className="px-2 py-1 text-left font-medium">{h}</th>)}
                      </tr></thead>
                      <tbody>
                        {r.lots.map((l) => (
                          <tr key={l.key}>
                            <td className="px-2 py-1 font-mono text-[10px] text-muted-foreground" title={l.key}>{l.key.slice(0, 18)}…</td>
                            <td className="px-2 py-1">{l.openDate ?? <Badge tone="warn">unknown</Badge>}</td>
                            <td className="px-2 py-1">{fmtQty(l.qty)}</td>
                            <td className="px-2 py-1">{l.cost ? fmtUSD(l.cost) : <Badge tone="warn">unknown</Badge>}{l.costEstimated ? <Badge tone="info" className="ml-1">est.</Badge> : null}</td>
                            <td className="px-2 py-1">{l.costPerShare ? fmtUSD(l.costPerShare) : "—"}</td>
                            <td className="px-2 py-1">{l.value ? fmtUSD(l.value) : "—"}</td>
                            <td className="px-2 py-1"><Signed v={l.unrealized} /></td>
                            <td className="px-2 py-1">{l.term === "long" ? "Long" : "Short"}{l.openDateAssumed ? " (assumed)" : l.daysToLongTerm !== null ? ` · LT in ${l.daysToLongTerm}d` : ""}</td>
                            <td className="px-2 py-1">{l.basisSource.replace(/_/g, " ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </td>
                </tr>
              ) : null}
            </React.Fragment>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
