"use client";
import * as React from "react";

export const axisProps = {
  stroke: "var(--grid)",
  tick: { fill: "var(--text-secondary)", fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;

export const usd0 = (v: number) => (Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${(v / 1e3).toFixed(0)}k` : `$${v.toFixed(0)}`);
export const usd2 = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const pct = (v: number | null | undefined, dp = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(dp)}%`);
export const shortDate = (d: string) => {
  const [y, m, dd] = d.split("-");
  return `${Number(m)}/${Number(dd)}/${y.slice(2)}`;
};

/** Tooltip shell: text in text inks; a colored swatch carries series identity. */
export function TipBox({ title, rows }: { title: string; rows: { color: string; name: string; value: string }[] }) {
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2 text-xs shadow-md">
      <div className="mb-1 font-medium">{title}</div>
      {rows.map((r) => (
        <div key={r.name} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block h-2 w-2 rounded-sm" style={{ background: r.color }} />
            {r.name}
          </span>
          <span className="num font-medium">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function LegendRow({ items }: { items: { color: string; name: string; dashed?: boolean }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-4 text-xs text-muted-foreground" role="list">
      {items.map((i) => (
        <span key={i.name} role="listitem" className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4" style={{ background: i.dashed ? `repeating-linear-gradient(90deg, ${i.color} 0 4px, transparent 4px 7px)` : i.color }} />
          {i.name}
        </span>
      ))}
    </div>
  );
}

/** Table view for every chart (accessibility + the contrast relief rule). */
export function ChartTable({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
      <div className="mt-2 max-h-64 overflow-auto">
        <table className="w-full num">
          <thead className="text-muted-foreground"><tr>{columns.map((c) => <th key={c} className="px-2 py-1 text-left font-medium">{c}</th>)}</tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="px-2 py-1">{c}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
    </details>
  );
}
