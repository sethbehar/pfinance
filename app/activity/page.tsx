import { getDb } from "@/lib/db/client";
import { loadDashboard, safe } from "@/lib/server/data";
import { getLedger } from "@/lib/services/queries";
import { getSettings } from "@/lib/services/load";
import { EmptyState, ErrorState, Note, PageHeader } from "@/components/states";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Signed, Stat, fmtPct, fmtQty, fmtUSD } from "@/components/fmt";
import { Ledger } from "@/components/ledger";
import { Badge } from "@/components/ui/badge";

const KIND: Record<string, string> = { deposit: "Deposit (ACH)", journal_cash: "Cash journal", journal_in_kind: "In-kind journal", transfer_cash: "Cash transfer", transfer_in_kind: "In-kind transfer" };

export default async function ActivityPage() {
  const res = await loadDashboard();
  if (!res.ok) return <ErrorState res={res} />;
  const d = res.data.dashboard;
  if (!d) return <EmptyState />;
  const led = await safe(async () => ({ rows: await getLedger(getDb()), settings: await getSettings(getDb()) }));
  if (!led.ok) return <ErrorState res={led} />;
  const a = d.activity;
  return (
    <div className="space-y-4">
      <PageHeader title="Activity" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Buys / sells" value={`${a.buys} / ${a.sells}`} sub={`${fmtUSD(a.buyVolume)} bought · ${fmtUSD(a.sellVolume)} sold`} />
        <Stat label="Turnover" value={fmtPct(a.turnover)} sub={`≈ ${fmtPct(a.turnoverAnnualized)} annualized`} />
        <Stat label="Avg holding period (closed, dated lots)" value={a.avgHoldingDays !== null ? `${Math.round(a.avgHoldingDays)} days` : "—"} />
        <Stat label="Win rate (closed trades)" value={fmtPct(a.winRate, 0)} sub={`${a.closedTrades} trades with known cost`} />
        <Stat label="Net contributions (all)" value={<Signed v={a.netContribItd} />} sub={`Deposits ${fmtUSD(a.deposits)} · YTD ${fmtUSD(a.netContribYtd)}`} />
      </div>
      <Card>
        <CardHeader><CardTitle>Cash-flow timeline (external flows)</CardTitle></CardHeader>
        <CardContent className="max-h-80 overflow-auto text-sm">
          {a.flows.map((f, i) => (
            <div key={i} className="flex items-center justify-between gap-3 border-b border-border py-1">
              <span className="flex items-center gap-2"><span className="num text-muted-foreground">{f.date}</span><Badge>{KIND[f.kind] ?? f.kind}</Badge>{f.ticker ? <span>{f.ticker} × {fmtQty(f.quantity)}</span> : null}{f.counterparty ? <span className="text-xs text-muted-foreground">{f.counterparty}</span> : null}</span>
              <span><Signed v={f.amount} />{f.estimated ? <span className="ml-1 text-[10px] text-muted-foreground">at cost</span> : null}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Transaction ledger</CardTitle></CardHeader>
        <CardContent><Ledger rows={led.data.rows} tracked={led.data.settings.trackedAccountNumber} /></CardContent>
      </Card>
      <Note>Lot-history rows (closed accounts) are kept only so transferred lots keep their original cost and dates; they never count as portfolio activity.</Note>
    </div>
  );
}
