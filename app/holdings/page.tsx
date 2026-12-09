import { loadDashboard } from "@/lib/server/data";
import { EmptyState, ErrorState, Note, PageHeader } from "@/components/states";
import { HoldingsTable } from "@/components/holdings-table";
import { Card, CardContent } from "@/components/ui/card";
import { fmtUSD, fmtPct } from "@/components/fmt";

export default async function HoldingsPage() {
  const res = await loadDashboard();
  if (!res.ok) return <ErrorState res={res} />;
  const d = res.data.dashboard;
  if (!d) return <EmptyState />;
  return (
    <div className="space-y-4">
      <PageHeader title="Holdings">
        <span className="text-sm text-muted-foreground num">{d.holdings.length} positions · {fmtUSD(d.overview.securitiesValue)} + cash {fmtUSD(d.overview.cash)} · top-5 {fmtPct(d.concentration.top5)} · HHI {d.concentration.hhi.toFixed(3)}</span>
      </PageHeader>
      <Card><CardContent className="pt-4"><HoldingsTable rows={d.holdings} /></CardContent></Card>
      <Note>Weights are of total portfolio value including cash. Option value = contracts × 100 × mark (short positions are negative). Unrealized G/L excludes lots whose cost is unknown. Edit lot dates or costs on the Data health page.</Note>
    </div>
  );
}
