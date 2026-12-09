"use client";
import * as React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTable, LegendRow, TipBox, axisProps, usd0, usd2 } from "./common";

const monthLabel = (m: string) => new Date(m + "-15T00:00:00Z").toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });

/** Stacked monthly income: dividends + cash yield (MMF distributions and sweep interest). */
export function IncomeChart({ data }: { data: { month: string; dividend: string; cashYield: string }[] }) {
  const rows = data.map((d) => ({ month: d.month, dividend: Number(d.dividend), cashYield: Number(d.cashYield) }));
  return (
    <div>
      <LegendRow items={[{ color: "var(--series-1)", name: "Dividends" }, { color: "var(--series-3)", name: "Cash yield (MMF + sweep)" }]} />
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} barCategoryGap="25%">
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="month" {...axisProps} tickFormatter={monthLabel} />
            <YAxis {...axisProps} width={48} tickFormatter={usd0} />
            <Tooltip cursor={{ fill: "var(--muted)" }} content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as { dividend: number; cashYield: number };
              return <TipBox title={monthLabel(String(label))} rows={[
                { color: "var(--series-1)", name: "Dividends", value: usd2(p.dividend) },
                { color: "var(--series-3)", name: "Cash yield", value: usd2(p.cashYield) },
                { color: "transparent", name: "Total", value: usd2(p.dividend + p.cashYield) },
              ]} />;
            }} />
            {/* 2px surface gap between stacked segments; rounded data-end on the top segment only */}
            <Bar dataKey="cashYield" stackId="a" fill="var(--series-3)" stroke="var(--surface-1)" strokeWidth={2} isAnimationActive={false} />
            <Bar dataKey="dividend" stackId="a" fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ChartTable columns={["Month", "Dividends", "Cash yield", "Total"]} rows={rows.map((r) => [r.month, usd2(r.dividend), usd2(r.cashYield), usd2(r.dividend + r.cashYield)])} />
    </div>
  );
}
