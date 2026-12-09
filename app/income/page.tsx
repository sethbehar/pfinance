import { loadDashboard } from "@/lib/server/data";
import { EmptyState, ErrorState, Note, PageHeader } from "@/components/states";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Stat, fmtPct, fmtUSD } from "@/components/fmt";
import { IncomeChart } from "@/components/charts/income-chart";
import { Table, TBody, THead, Td, Th } from "@/components/ui/table";

export default async function IncomePage() {
  const res = await loadDashboard();
  if (!res.ok) return <ErrorState res={res} />;
  const d = res.data.dashboard;
  if (!d) return <EmptyState />;
  const i = d.income;
  const year = d.today.slice(0, 4);
  return (
    <div className="space-y-4">
      <PageHeader title="Income" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Income YTD ${year}`} value={fmtUSD(i.ytd)} sub={<>Dividends {fmtUSD(i.dividendsYtd)} · cash yield {fmtUSD(i.cashYieldYtd)}</>} />
        <Stat label="Prior year, same period" value={fmtUSD(i.priorYtd)} sub={i.firstIncomeDate && i.firstIncomeDate > `${Number(year) - 1}-12-31` ? "No history before " + i.firstIncomeDate : `Full prior year ${fmtUSD(i.priorYear)}`} />
        <Stat label="Trailing 12 months" value={fmtUSD(i.ttm)} />
        <Stat label="Forward est. annual income" value={fmtUSD(i.forwardAnnual)} sub={<>Yield {fmtPct(i.portfolioYield)} · on cost {fmtPct(i.yieldOnCost)}</>} />
      </div>
      <Card><CardHeader><CardTitle>Income by month</CardTitle></CardHeader><CardContent>{i.byMonth.length ? <IncomeChart data={i.byMonth} /> : <Note>No income yet.</Note>}</CardContent></Card>
      <Card>
        <CardHeader><CardTitle>By security</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <THead><tr><Th>Security</Th><Th>Type</Th><Th className="text-right">YTD</Th><Th className="text-right">TTM</Th><Th className="text-right">All time</Th></tr></THead>
            <TBody>
              {i.bySecurity.map((r) => (
                <tr key={r.key}><Td>{r.ticker}</Td><Td className="text-muted-foreground">{r.kind === "cash_yield" ? "MMF / sweep interest" : r.kind}</Td><Td className="text-right">{fmtUSD(r.ytd)}</Td><Td className="text-right">{fmtUSD(r.ttm)}</Td><Td className="text-right">{fmtUSD(r.total)}</Td></tr>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>
      <Note>Forward income uses the broker&apos;s “Est. Annual Income” from the latest positions snapshot, scaled to current quantity. Money-market distributions and sweep interest are shown separately as cash yield.</Note>
    </div>
  );
}
