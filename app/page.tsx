import Link from "next/link";
import { loadDashboard } from "@/lib/server/data";
import { EmptyState, ErrorState, Note, PageHeader } from "@/components/states";
import { Signed, Stat, fmtPct, fmtUSD } from "@/components/fmt";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ValueChart } from "@/components/charts/value-chart";
import { RefreshPricesButton } from "@/components/refresh-button";
import { Badge } from "@/components/ui/badge";

export default async function OverviewPage() {
  const res = await loadDashboard();
  if (!res.ok) return <ErrorState res={res} />;
  const { dashboard: d, lastPriceFetch, refresh } = res.data;
  if (!d) return <EmptyState />;
  const o = d.overview;
  const p = d.performance;
  const period = (n: string) => p.periods.find((x) => x.name === n);
  const ret = (n: string) => {
    const x = period(n);
    return x ? <span><Signed v={x.portfolio as number | null} pct />{x.partial ? <span className="ml-1 text-[10px] text-muted-foreground">(since inception)</span> : null}</span> : "—";
  };
  const snapshotPriced = (o.priceSources.snapshot ?? 0) > 0;
  return (
    <div className="space-y-5">
      <PageHeader title="Overview"><RefreshPricesButton lastFetch={lastPriceFetch} /></PageHeader>
      {refresh?.errors.length ? <Badge tone="warn">Price refresh: {refresh.errors.length} symbol(s) failed — showing cached prices</Badge> : null}
      {snapshotPriced ? <Note>{o.priceSources.snapshot} holding(s) are priced from the latest positions snapshot (no live/close price cached yet). Use “Refresh prices”.</Note> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total market value" value={fmtUSD(o.totalValue)} sub={o.dayChange !== null ? <>Today <Signed v={o.dayChange} /> ({fmtPct(o.dayChangePct)})</> : "Today: no live quotes"} />
        <Stat label="Invested (securities)" value={fmtUSD(o.securitiesValue)} sub={<>incl. MMF {fmtUSD(o.mmfValue)}</>} />
        <Stat label="Cash (USD + sweep)" value={fmtUSD(o.cash)} sub={<>Core {fmtUSD(o.coreCash)}{o.sweep.map((s) => <span key={s.key}> · {s.ticker} {fmtUSD(s.value)}</span>)}</>} />
        <Stat label="Unrealized G/L" value={<Signed v={o.unrealized} />} sub={<>{fmtPct(o.unrealizedPct)} on cost {fmtUSD(o.costBasis)}{o.incompleteCostPositions ? ` · ${o.incompleteCostPositions} position(s) excluded (cost unknown)` : ""}</>} />
        <Stat label="YTD return (TWR)" value={ret("YTD")} sub={<>XIRR {fmtPct(p.xirrYTD)}</>} />
        <Stat label="1M / 3M" value={<span className="flex gap-3">{ret("1M")}{ret("3M")}</span>} />
        <Stat label="1Y / since inception" value={<span className="flex gap-3">{ret("1Y")}<Signed v={p.itd} pct /></span>} sub={<>Inception {p.inception} · XIRR {fmtPct(p.xirrITD)}</>} />
        <Stat label="Net contributions YTD" value={<Signed v={o.netContribYtd} />} sub="BNK deposits + journals (in-kind at market); sweeps excluded" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Value vs. net contributions</CardTitle>
          <CardDescription>Daily valuation from cached closes. The gap between the lines is investment gain.</CardDescription>
        </CardHeader>
        <CardContent>
          {p.series.length > 1 ? <ValueChart data={p.series.map((x) => ({ date: x.date, value: x.value, contributions: x.contributions }))} /> : <Note>Not enough price history yet — refresh prices.</Note>}
          {p.missingPriceKeys.length ? <Note>{p.missingPriceKeys.length} held security(ies) have no cached price for part of the history; those days under-count value. See <Link className="underline" href="/health">Data health</Link>.</Note> : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Top holdings</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {d.holdings.slice(0, 8).map((h) => (
              <div key={h.key} className="flex justify-between gap-2"><span>{h.ticker}</span><span className="num text-muted-foreground">{fmtPct(h.weight, 1)} · {fmtUSD(h.value)}</span></div>
            ))}
            <Link href="/holdings" className="block pt-1 text-xs underline">All holdings →</Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Concentration</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div className="flex justify-between"><span>Top 5</span><span className="num">{fmtPct(d.concentration.top5)}</span></div>
            <div className="flex justify-between"><span>Top 10</span><span className="num">{fmtPct(d.concentration.top10)}</span></div>
            <div className="flex justify-between"><span>Herfindahl (invested)</span><span className="num">{d.concentration.hhi.toFixed(3)} ≈ {d.concentration.effectiveN.toFixed(1)} equal positions</span></div>
            <div className="pt-1 text-xs text-muted-foreground">Over {fmtPct(d.concentration.threshold, 0)}:</div>
            <div className="flex flex-wrap gap-1">{d.concentration.over.length ? d.concentration.over.map((x) => <Badge key={x.ticker} tone="warn">⚠ {x.ticker} {fmtPct(x.weight, 1)}</Badge>) : <span className="text-xs">none</span>}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Income & realized ({d.today.slice(0, 4)})</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div className="flex justify-between"><span>Income YTD</span><span className="num">{fmtUSD(d.income.ytd)}</span></div>
            <div className="flex justify-between"><span>Forward annual income</span><span className="num">{fmtUSD(d.income.forwardAnnual)} ({fmtPct(d.income.portfolioYield)})</span></div>
            <div className="flex justify-between"><span>Realized short-term</span><Signed v={d.realized.ytd.short} /></div>
            <div className="flex justify-between"><span>Realized long-term</span><Signed v={d.realized.ytd.long} /></div>
            {d.realized.ytd.estimatedCount || d.realized.ytd.unknownCount ? <Note>{d.realized.ytd.estimatedCount} closure(s) use estimated cost; {d.realized.ytd.unknownCount} have unknown cost (excluded).</Note> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
