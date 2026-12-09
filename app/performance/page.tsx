import { loadDashboard } from "@/lib/server/data";
import { EmptyState, ErrorState, Note, PageHeader } from "@/components/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Signed, Stat, fmtPct } from "@/components/fmt";
import { PerformanceChart } from "@/components/charts/performance-chart";
import { ValueChart } from "@/components/charts/value-chart";
import { MonthlyHeatmap } from "@/components/charts/heatmap";
import { Table, TBody, THead, Td, Th } from "@/components/ui/table";

const num = (v: number | null | undefined, dp = 2) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(dp));

export default async function PerformancePage() {
  const res = await loadDashboard();
  if (!res.ok) return <ErrorState res={res} />;
  const d = res.data.dashboard;
  if (!d) return <EmptyState />;
  const p = d.performance;
  const r = p.risk;
  const benches = ["SPY", "VOO", "QQQ"].filter((b) => p.periods.some((x) => x[b] !== undefined && x[b] !== null));
  return (
    <div className="space-y-4">
      <PageHeader title="Performance"><span className="text-xs text-muted-foreground">Inception {p.inception} · {p.valuationDays} valued days</span></PageHeader>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="TWR since inception" value={<Signed v={p.itd} pct />} sub={p.itdAnnualized !== null ? `Annualized ${fmtPct(p.itdAnnualized)}` : "Annualized once > 1 year of history"} />
        <Stat label="Money-weighted (XIRR)" value={fmtPct(p.xirrITD)} sub={`YTD ${fmtPct(p.xirrYTD)} (annualized rate)`} />
        <Stat label="Volatility (ann.)" value={fmtPct(r.annualizedVol)} sub={`Sharpe ${num(r.sharpe)} · Sortino ${num(r.sortino)}`} />
        <Stat label="Max drawdown" value={<Signed v={r.maxDrawdown} pct />} sub={r.maxDrawdownPeak ? `${r.maxDrawdownPeak} → ${r.maxDrawdownTrough}${r.maxDrawdownRecovery ? `, recovered ${r.maxDrawdownRecovery}` : ", not recovered"} · now ${fmtPct(r.currentDrawdown)}` : "—"} />
        <Stat label="Beta vs S&P 500 (SPY)" value={num(p.vsSpy.beta)} sub={`Alpha ${fmtPct(p.vsSpy.alpha)} /yr · corr ${num(p.vsSpy.correlation)} · n=${p.vsSpy.n}`} />
        <Stat label="Beta vs Nasdaq-100 (QQQ)" value={num(p.vsQqq.beta)} sub={`Alpha ${fmtPct(p.vsQqq.alpha)} /yr`} />
      </div>
      <Card>
        <CardHeader><CardTitle>Growth vs benchmarks</CardTitle><CardDescription>Time-weighted, indexed to inception (benchmarks are price return).</CardDescription></CardHeader>
        <CardContent>{p.series.length > 1 ? <PerformanceChart data={p.series as never} /> : <Note>Refresh prices to build history.</Note>}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Period returns</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <THead><tr><Th>Period</Th><Th>From</Th><Th className="text-right">Portfolio</Th>{benches.map((b) => <Th key={b} className="text-right">{b}</Th>)}</tr></THead>
            <TBody>
              {p.periods.map((x) => (
                <tr key={String(x.name)}><Td>{x.name}{x.partial ? <span className="ml-1 text-[10px] text-muted-foreground">({x.partial})</span> : null}</Td><Td className="text-muted-foreground">{x.from}</Td>
                  <Td className="text-right"><Signed v={x.portfolio as number | null} pct /></Td>
                  {benches.map((b) => <Td key={b} className="text-right"><Signed v={x[b] as number | null} pct /></Td>)}</tr>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle>Value vs. net contributions</CardTitle></CardHeader><CardContent><ValueChart data={p.series.map((x) => ({ date: x.date, value: x.value, contributions: x.contributions }))} /></CardContent></Card>
      <Card><CardHeader><CardTitle>Monthly returns (TWR)</CardTitle></CardHeader><CardContent>{p.monthly.length ? <MonthlyHeatmap data={p.monthly} /> : <Note>No monthly data yet.</Note>}</CardContent></Card>
      <Note>TWR chains daily returns r = V<sub>t</sub> / (V<sub>t−1</sub> + F<sub>t</sub>) − 1 with external flows at the start of the day. External flows: BNK deposits, cash journals at their amount, in-kind journals at that day&apos;s close{p.estimatedFlows ? ` (${p.estimatedFlows} valued at carried cost — no close cached)` : ""}. Sharpe/Sortino use the configured risk-free rate.</Note>
    </div>
  );
}
