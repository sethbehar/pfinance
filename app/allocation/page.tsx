import { loadDashboard } from "@/lib/server/data";
import { EmptyState, ErrorState, Note, PageHeader } from "@/components/states";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HBars } from "@/components/charts/bars";

export default async function AllocationPage() {
  const res = await loadDashboard();
  if (!res.ok) return <ErrorState res={res} />;
  const d = res.data.dashboard;
  if (!d) return <EmptyState />;
  const a = d.allocation;
  const blocks: [string, typeof a.byAssetClass][] = [
    ["By asset class", a.byAssetClass], ["By asset strategy (cap size / region)", a.byStrategy],
    ["By sector (Yahoo profile, cached)", a.bySector], ["By security type", a.byType],
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Allocation" />
      <div className="grid gap-4 lg:grid-cols-2">
        {blocks.map(([t, rows]) => (
          <Card key={t}><CardHeader><CardTitle>{t}</CardTitle></CardHeader><CardContent><HBars data={rows} /></CardContent></Card>
        ))}
      </div>
      <Note>Sectors come from Yahoo&apos;s asset profile on the first price refresh; ETFs are shown as “ETF (diversified)” (no look-through). Short options carry negative value.</Note>
    </div>
  );
}
