"use client";
import * as React from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTable, LegendRow, TipBox, axisProps, pct, shortDate } from "./common";

type Pt = { date: string; twrIndex: number; SPY?: number | null; QQQ?: number | null; VOO?: number | null };

const SERIES = [
  { key: "twrIndex", name: "Portfolio (TWR)", color: "var(--series-1)" },
  { key: "SPY", name: "SPY", color: "var(--series-2)" },
  { key: "QQQ", name: "QQQ", color: "var(--series-3)" },
  { key: "VOO", name: "VOO", color: "var(--series-4)" },
] as const;

/** Growth of $1, all series indexed to 1.0 at inception (one axis, common base). */
export function PerformanceChart({ data }: { data: Pt[] }) {
  const present = SERIES.filter((s) => data.some((d) => typeof d[s.key as keyof Pt] === "number"));
  return (
    <div>
      <LegendRow items={present.map((s) => ({ color: s.color, name: s.name }))} />
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="date" {...axisProps} tickFormatter={shortDate} minTickGap={40} />
            <YAxis {...axisProps} width={52} domain={["auto", "auto"]} tickFormatter={(v: number) => pct(v - 1, 0)} />
            <Tooltip cursor={{ stroke: "var(--text-secondary)", strokeWidth: 1 }} content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox title={shortDate(String(label))} rows={present.map((s) => {
                  const v = payload[0].payload[s.key] as number | null | undefined;
                  return { color: s.color, name: s.name, value: typeof v === "number" ? pct(v - 1, 2) : "—" };
                })} />
              ) : null} />
            {present.map((s) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false}
                activeDot={{ r: 4, stroke: "var(--surface-1)", strokeWidth: 2 }} connectNulls isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ChartTable columns={["Date", ...present.map((s) => s.name)]}
        rows={data.filter((_, i) => i % 5 === 0 || i === data.length - 1).map((d) => [d.date, ...present.map((s) => { const v = d[s.key as keyof Pt]; return typeof v === "number" ? pct(v - 1, 2) : "—"; })])} />
    </div>
  );
}
