import { loadDashboard } from "@/lib/server/data";
import { EmptyState, ErrorState, Note, PageHeader } from "@/components/states";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Signed, Stat, fmtQty, fmtUSD } from "@/components/fmt";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, THead, Td, Th } from "@/components/ui/table";

export default async function RealizedPage() {
  const res = await loadDashboard();
  if (!res.ok) return <ErrorState res={res} />;
  const d = res.data.dashboard;
  if (!d) return <EmptyState />;
  const r = d.realized;
  const year = d.today.slice(0, 4);
  return (
    <div className="space-y-4">
      <PageHeader title="Realized gains & taxes" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label={`Short-term ${year}`} value={<Signed v={r.ytd.short} />} />
        <Stat label={`Long-term ${year}`} value={<Signed v={r.ytd.long} />} />
        <Stat label="Total realized" value={<Signed v={r.ytd.total} />} sub={`${r.ytd.estimatedCount} est. · ${r.ytd.unknownCount} unknown cost · ${r.ytd.washCount} wash-sale flags`} />
        <Stat label={`Fees ${year}`} value={fmtUSD(r.fees.ytd)} sub={`All time ${fmtUSD(r.fees.all)}`} />
        <Stat label={`Taxes withheld ${year}`} value={fmtUSD(r.taxes.ytd)} sub={`All time ${fmtUSD(r.taxes.all)}`} />
      </div>
      <Card>
        <CardHeader><CardTitle>Realized by security ({year})</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <THead><tr><Th>Security</Th><Th className="text-right">Proceeds</Th><Th className="text-right">Cost</Th><Th className="text-right">Short-term</Th><Th className="text-right">Long-term</Th><Th className="text-right">Total</Th><Th /></tr></THead>
            <TBody>{r.bySecurity.map((s) => (
              <tr key={s.key}><Td>{s.ticker}</Td><Td className="text-right">{fmtUSD(s.proceeds)}</Td><Td className="text-right">{fmtUSD(s.cost)}</Td><Td className="text-right"><Signed v={s.short} /></Td><Td className="text-right"><Signed v={s.long} /></Td><Td className="text-right font-medium"><Signed v={s.total} /></Td>
                <Td>{s.estimated ? <Badge tone="info">est. cost</Badge> : null}{s.unknown ? <Badge tone="warn">cost unknown</Badge> : null}</Td></tr>
            ))}</TBody>
          </Table>
        </CardContent>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {([["Biggest winners", r.winners], ["Biggest losers", r.losers]] as const).map(([t, list]) => (
          <Card key={t}><CardHeader><CardTitle>{t}</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
            {list.length ? list.map((g, i) => <div key={i} className="flex justify-between"><span>{g.date} · {d.holdings.find((h) => h.key === g.key)?.ticker ?? g.key.replace(/^[A-Z]+:/, "")} · {fmtQty(g.qty)} sh</span><Signed v={g.gain} /></div>) : <span className="text-muted-foreground">None</span>}
          </CardContent></Card>
        ))}
      </div>
      <Card>
        <CardHeader><CardTitle>Tax-loss harvesting candidates</CardTitle></CardHeader>
        <CardContent>
          {r.tlh.length ? (
            <Table>
              <THead><tr><Th>Security</Th><Th>Acquired</Th><Th className="text-right">Qty</Th><Th className="text-right">Cost</Th><Th className="text-right">Value</Th><Th className="text-right">Loss</Th><Th>Term</Th><Th>Wash-sale</Th></tr></THead>
              <TBody>{r.tlh.map((l) => (
                <tr key={l.lotKey}><Td>{l.ticker}</Td><Td>{l.openDate ?? "unknown"}</Td><Td className="text-right">{fmtQty(l.qty)}</Td><Td className="text-right">{fmtUSD(l.cost)}{l.costEstimated ? " (est.)" : ""}</Td><Td className="text-right">{fmtUSD(l.value)}</Td><Td className="text-right"><Signed v={l.loss} /></Td>
                  <Td>{l.term === "long" ? "Long" : "Short"}{l.openDateAssumed ? " (assumed)" : ""}</Td><Td>{l.washRisk ? <Badge tone="warn">⚠ bought in last 30 days</Badge> : <span className="text-xs text-muted-foreground">Don&apos;t rebuy within 30 days</span>}</Td></tr>
              ))}</TBody>
            </Table>
          ) : <Note>No lots with unrealized losses.</Note>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Lots turning long-term within 90 days</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {r.turningLong.length ? r.turningLong.map((l) => (
            <div key={l.lotKey} className="flex justify-between border-b border-border py-1"><span>{l.ticker} · {fmtQty(l.qty)} sh · acquired {l.openDate}</span><span className="num">long-term on {l.longTermOn} ({l.days}d) · <Signed v={l.unrealized} /></span></div>
          )) : <Note>None in the next 90 days.</Note>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Closed lots</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <THead><tr><Th>Closed</Th><Th>Security</Th><Th>Acquired</Th><Th className="text-right">Qty</Th><Th className="text-right">Proceeds</Th><Th className="text-right">Cost</Th><Th className="text-right">Gain</Th><Th>Term</Th><Th>Flags</Th></tr></THead>
            <TBody>{r.closures.map((c, i) => (
              <tr key={i}><Td>{c.closeDate}</Td><Td>{c.ticker}</Td><Td>{c.openDate ?? "—"}</Td><Td className="text-right">{fmtQty(c.qty)}</Td><Td className="text-right">{fmtUSD(c.proceeds)}</Td><Td className="text-right">{c.cost ? fmtUSD(c.cost) : "unknown"}</Td><Td className="text-right"><Signed v={c.gain} /></Td>
                <Td>{c.term}{c.termAssumed ? " (assumed)" : ""}</Td><Td className="space-x-1">{c.costEstimated ? <Badge tone="info">est.</Badge> : null}{c.washSale ? <Badge tone="warn">wash?</Badge> : null}{c.kind !== "sell" ? <Badge>{c.kind.replace(/_/g, " ")}</Badge> : null}</Td></tr>
            ))}</TBody>
          </Table>
        </CardContent>
      </Card>
      <Note>Informational only, not tax advice. Lots are relieved FIFO unless a security is set to average cost. “est.” = cost estimated pro-rata from the baseline; “assumed” = undated pre-history lot treated as long-term. Wash-sale flags mark loss sales with a purchase of the same security within ±30 days.</Note>
    </div>
  );
}
