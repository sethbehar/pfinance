import { loadDashboard } from "@/lib/server/data";
import { EmptyState, ErrorState, Note, PageHeader } from "@/components/states";
import { Card, CardContent } from "@/components/ui/card";
import { Signed, fmtPct, fmtQty, fmtUSD } from "@/components/fmt";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, THead, Td, Th } from "@/components/ui/table";

export default async function OptionsPage() {
  const res = await loadDashboard();
  if (!res.ok) return <ErrorState res={res} />;
  const d = res.data.dashboard;
  if (!d) return <EmptyState />;
  return (
    <div className="space-y-4">
      <PageHeader title="Options" />
      <Card><CardContent className="pt-4">
        {d.options.length ? (
          <Table>
            <THead><tr>{["Contract", "Side", "Qty", "Strike", "Expiry", "DTE", "Premium", "Mark", "Value", "P/L", "Underlying", "Moneyness", "Coverage"].map((h) => <Th key={h}>{h}</Th>)}</tr></THead>
            <TBody>{d.options.map((o) => (
              <tr key={o.key}>
                <Td className="font-medium">{o.label}</Td><Td>{o.side}</Td><Td>{fmtQty(o.qty)}</Td><Td>{fmtUSD(o.strike)}</Td><Td>{o.expiry}</Td><Td>{o.dte}</Td>
                <Td>{fmtUSD(o.premium)}</Td><Td>{fmtUSD(o.mark)}{o.markSource !== "live" ? <div className="text-[10px] text-muted-foreground">{o.markSource}</div> : null}</Td>
                <Td>{fmtUSD(o.value)}</Td><Td><Signed v={o.pl} /></Td>
                <Td>{fmtUSD(o.underlyingPrice)}{o.distancePct !== null ? <div className="text-[10px] text-muted-foreground">strike {fmtPct(o.distancePct, 1)} away</div> : null}</Td>
                <Td>{o.moneyness ? <Badge tone={o.moneyness === "ITM" ? "warn" : "neutral"}>{o.moneyness}</Badge> : "—"}</Td>
                <Td>{o.coverage ? (o.coverage.covered ? <Badge tone="good">✓ covered ({fmtQty(o.coverage.sharesHeld)} / {o.coverage.sharesRequired} sh)</Badge> : <Badge tone="bad">✕ uncovered ({fmtQty(o.coverage.sharesHeld)} / {o.coverage.sharesRequired})</Badge>) : "—"}</Td>
              </tr>
            ))}</TBody>
          </Table>
        ) : <Note>No open option contracts.</Note>}
      </CardContent></Card>
      <Note>Contracts × 100 multiplier. P/L = premium received − cost to close at the mark. Expirations/assignments arrive as their own transaction types; map them on Data health if they show as unclassified.</Note>
    </div>
  );
}
