import * as React from "react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Year × month returns; diverging red ↔ gray ↔ blue, value printed in every cell (never colour alone). */
export function MonthlyHeatmap({ data }: { data: { month: string; r: number }[] }) {
  const byYear = new Map<string, Map<number, number>>();
  for (const d of data) {
    const [y, m] = d.month.split("-");
    if (!byYear.has(y)) byYear.set(y, new Map());
    byYear.get(y)!.set(Number(m), d.r);
  }
  const maxAbs = Math.max(0.05, ...data.map((d) => Math.abs(d.r)));
  const bg = (r: number) => {
    const t = Math.min(1, Math.abs(r) / maxAbs);
    const pole = r >= 0 ? "var(--div-pos)" : "var(--div-neg)";
    return `color-mix(in oklab, ${pole} ${Math.round(t * 85)}%, var(--div-mid))`;
  };
  const years = [...byYear.keys()].sort();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs num" style={{ borderCollapse: "separate", borderSpacing: 2 }}>
        <thead className="text-muted-foreground">
          <tr><th className="px-1 text-left font-medium">Year</th>{MONTHS.map((m) => <th key={m} className="font-medium">{m}</th>)}<th className="font-medium">Year</th></tr>
        </thead>
        <tbody>
          {years.map((y) => {
            const m = byYear.get(y)!;
            const yr = [...m.values()].reduce((a, r) => a * (1 + r), 1) - 1;
            return (
              <tr key={y}>
                <td className="px-1 font-medium">{y}</td>
                {MONTHS.map((_, i) => {
                  const r = m.get(i + 1);
                  return (
                    <td key={i} className="h-8 min-w-12 rounded text-center" style={{ background: r === undefined ? "transparent" : bg(r), color: r !== undefined && Math.abs(r) / maxAbs > 0.55 ? "#fff" : undefined }} title={r === undefined ? "" : `${MONTHS[i]} ${y}: ${(r * 100).toFixed(2)}%`}>
                      {r === undefined ? "" : `${(r * 100).toFixed(1)}%`}
                    </td>
                  );
                })}
                <td className="rounded text-center font-medium" style={{ background: bg(yr) }}>{(yr * 100).toFixed(1)}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
