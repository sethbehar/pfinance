"use client";
import * as React from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTable, LegendRow, TipBox, axisProps, shortDate, usd0, usd2 } from "./common";

/** Portfolio value vs cumulative net contributions (same $ axis). The gap is investment gain. */
export function ValueChart({ data }: { data: { date: string; value: number; contributions: number }[] }) {
  return (
    <div>
      <LegendRow items={[{ color: "var(--series-1)", name: "Market value" }, { color: "var(--series-muted)", name: "Net contributions" }]} />
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="date" {...axisProps} tickFormatter={shortDate} minTickGap={40} />
            <YAxis {...axisProps} width={56} tickFormatter={usd0} domain={["auto", "auto"]} />
            <Tooltip cursor={{ stroke: "var(--text-secondary)", strokeWidth: 1 }} content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as { value: number; contributions: number };
              return <TipBox title={shortDate(String(label))} rows={[
                { color: "var(--series-1)", name: "Market value", value: usd2(p.value) },
                { color: "var(--series-muted)", name: "Net contributions", value: usd2(p.contributions) },
                { color: "transparent", name: "Gain", value: usd2(p.value - p.contributions) },
              ]} />;
            }} />
            <Area type="stepAfter" dataKey="contributions" stroke="var(--series-muted)" strokeWidth={2} fill="var(--series-muted)" fillOpacity={0.25} isAnimationActive={false} />
            <Line type="monotone" dataKey="value" stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "var(--surface-1)", strokeWidth: 2 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ChartTable columns={["Date", "Market value", "Net contributions"]}
        rows={data.filter((_, i) => i % 5 === 0 || i === data.length - 1).map((d) => [d.date, usd2(d.value), usd2(d.contributions)])} />
    </div>
  );
}
