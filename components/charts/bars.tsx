import * as React from "react";
import { fmtPct, fmtUSD } from "@/lib/money";

/** Horizontal magnitude bars (one hue), every bar direct-labelled with value and weight. */
export function HBars({ data, max = 12 }: { data: { name: string; value: string; weight: number }[]; max?: number }) {
  const rows = data.length > max ? [...data.slice(0, max - 1), { name: `Other (${data.length - max + 1})`, value: data.slice(max - 1).reduce((a, d) => a + Number(d.value), 0).toFixed(2), weight: data.slice(max - 1).reduce((a, d) => a + d.weight, 0) }] : data;
  const top = Math.max(...rows.map((r) => Math.abs(r.weight)), 0.0001);
  return (
    <ul className="space-y-1.5" aria-label="Allocation">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 text-xs" title={`${r.name}: ${fmtUSD(r.value)} (${fmtPct(r.weight, 1)})`}>
          <span className="truncate text-muted-foreground">{r.name}</span>
          <span className="h-3 rounded-r-[4px] bg-[var(--series-1)]" style={{ width: `${Math.max(0.5, (Math.abs(r.weight) / top) * 100)}%` }} />
          <span className="num w-36 text-right"><span className="font-medium">{fmtPct(r.weight, 1)}</span> <span className="text-muted-foreground">{fmtUSD(r.value)}</span></span>
        </li>
      ))}
    </ul>
  );
}
