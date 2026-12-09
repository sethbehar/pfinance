import { getDb } from "@/lib/db/client";
import { safe } from "@/lib/server/data";
import { getSettings } from "@/lib/services/load";
import * as s from "@/lib/db/schema";
import { ErrorState, Note, PageHeader } from "@/components/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, THead, Td, Th } from "@/components/ui/table";
import { JsonForm } from "@/components/forms";

async function load() {
  const db = getDb();
  const settings = await getSettings(db);
  const secs = await db.select().from(s.securities);
  return { settings, secs: secs.filter((x) => x.securityType !== "cash").sort((a, b) => (a.ticker ?? a.key).localeCompare(b.ticker ?? b.key)) };
}

export default async function SettingsPage() {
  const res = await safe(load);
  if (!res.ok) return <ErrorState res={res} />;
  const { settings: st, secs } = res.data;
  return (
    <div className="space-y-4">
      <PageHeader title="Settings" />
      <Card>
        <CardHeader><CardTitle>Portfolio</CardTitle><CardDescription>Changing any value recalculates lots, positions and cash from the full ledger.</CardDescription></CardHeader>
        <CardContent>
          <JsonForm endpoint="/api/settings" fields={[
            { name: "trackedAccountNumber", label: "Tracked account (as shown in the CSV)", defaultValue: st.trackedAccountNumber, required: true, width: "w-32" },
            { name: "defaultCostMethod", label: "Default cost method", type: "select", options: [["FIFO", "FIFO"], ["AVERAGE", "Average cost"]], defaultValue: st.defaultCostMethod },
            { name: "engineMode", label: "Engine mode", type: "select", options: [["baseline", "Baseline (snapshot + transactions)"], ["replay", "Replay (transactions only, cross-check)"]], defaultValue: st.engineMode },
            { name: "sweepTicker", label: "Sweep ticker", defaultValue: st.sweepTicker, width: "w-24" },
            { name: "riskFreeRate", label: "Risk-free rate (0.04 = 4%)", type: "number", defaultValue: st.riskFreeRate, width: "w-28" },
            { name: "concentrationThreshold", label: "Concentration alert (0.10 = 10%)", type: "number", defaultValue: st.concentrationThreshold, width: "w-28" },
          ]} submit="Save settings" confirmText="Save settings and recalculate?" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Per-security overrides</CardTitle><CardDescription>Cost method: empty = use default. Changing the Yahoo symbol clears that security&apos;s cached prices.</CardDescription></CardHeader>
        <CardContent>
          {secs.length ? (
            <Table><THead><tr><Th>Security</Th><Th>Description</Th><Th>Type</Th><Th>Cost method</Th><Th>Yahoo symbol</Th></tr></THead>
              <TBody>{secs.map((x) => (
                <tr key={x.id}><Td className="font-medium">{x.ticker ?? x.key}</Td><Td className="max-w-xs truncate text-xs">{x.description}</Td><Td className="text-xs">{x.securityType}</Td>
                  <Td><JsonForm endpoint={`/api/securities/${x.id}`} fields={[{ name: "costMethod", label: "", type: "select", options: [["", "Default"], ["FIFO", "FIFO"], ["AVERAGE", "Average"]], defaultValue: x.costMethod ?? "" }]} submit="Set" /></Td>
                  <Td>{x.fixedPrice ? <span className="text-xs text-muted-foreground">fixed ${x.fixedPrice}</span> : <JsonForm endpoint={`/api/securities/${x.id}`} fields={[{ name: "yahooSymbol", label: "", defaultValue: x.yahooSymbol ?? "", width: "w-28" }]} submit="Set" />}</Td></tr>
              ))}</TBody></Table>
          ) : <Note>No securities yet — upload a positions or transactions file.</Note>}
        </CardContent>
      </Card>
      <Note>Privacy: account data is stored only in your Neon database. Price lookups send ticker symbols only. Set PRICE_PROVIDER=none in .env.local to disable them entirely.</Note>
    </div>
  );
}
