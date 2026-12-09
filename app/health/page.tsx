import { getDb } from "@/lib/db/client";
import { safe } from "@/lib/server/data";
import { loadEngineState } from "@/lib/services/load";
import { computePortfolio } from "@/lib/engine/portfolio";
import { reconcileSnapshot } from "@/lib/services/imports";
import { latestSnapshot } from "@/lib/services/dashboard";
import { getAdjustments, getAliases, rawTypes } from "@/lib/services/queries";
import { loadPriceRows } from "@/lib/prices/service";
import { ACTIONS, ACTION_HELP, DEFAULT_TYPE_MAP } from "@/lib/engine/types";
import { CASH_KEY } from "@/lib/engine/keys";
import { ErrorState, Note, PageHeader } from "@/components/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, THead, Td, Th } from "@/components/ui/table";
import { JsonForm } from "@/components/forms";
import { fmtQty, fmtUSD } from "@/components/fmt";
import { Decimal } from "@/lib/money";

async function load() {
  const db = getDb();
  const st = await loadEngineState(db);
  const out = computePortfolio(st.input);
  const latest = await latestSnapshot(db);
  const recon = latest ? await reconcileSnapshot(db, latest.rows.map(({ r, key }) => ({ securityKey: st.aliasMap.get(key) ?? key, quantity: new Decimal(r.quantity), label: st.secByKey.get(key)?.ticker ?? key })), latest.snap.asOfDate, { excludeBaselineId: st.baselineRow?.snapshotId === latest.snap.id ? st.baselineRow.id : undefined }) : null;
  const { closes, quotes } = await loadPriceRows(db);
  const priced = new Set([...closes.map((c) => c.id), ...quotes.map((q) => q.securityId)]);
  const [adj, aliases, types] = await Promise.all([getAdjustments(db), getAliases(db), rawTypes(db)]);
  return { st, out, latest, recon, priced, adj, aliases, types };
}

export default async function HealthPage() {
  const res = await safe(load);
  if (!res.ok) return <ErrorState res={res} />;
  const { st, out, latest, recon, priced, adj, aliases, types } = res.data;
  const sec = (k: string) => st.secByKey.get(k);
  const name = (k: string) => (k === CASH_KEY ? "USD cash" : sec(k)?.ticker ?? k);
  const unclassified = types.filter((t) => !st.mappings.has(t.type) && !DEFAULT_TYPE_MAP[t.type]);
  const mapped = [...st.mappings];
  const missingPrices = out.positions.filter((p) => { const s = sec(p.securityKey); return s && !s.fixedPrice && !priced.has(s.id); });
  const unknownLots = out.openLots.filter((l) => l.openDate === null || l.cost === null || l.costEstimated);
  const unknownClosures = out.closures.filter((c) => c.cost === null);
  const reconMismatch = recon?.filter((r) => r.status === "mismatch") ?? [];
  const warns = out.warnings.filter((w) => w.severity !== "info");
  const actionOptions = ACTIONS.filter((a) => a !== "UNCLASSIFIED").map((a) => [a, `${a} — ${ACTION_HELP[a]}`] as [string, string]);
  const secOptions = st.securities.filter((s) => s.securityType !== "cash").sort((a, b) => (a.ticker ?? "").localeCompare(b.ticker ?? "")).map((s) => [String(s.id), `${s.ticker ?? s.key} — ${s.description ?? ""}`.slice(0, 70)] as [string, string]);

  return (
    <div className="space-y-4">
      <PageHeader title="Data health"><span className="text-xs text-muted-foreground">Engine mode: {st.input.mode}{st.baselineRow ? ` · baseline ${st.baselineRow.asOfDate}` : " · no baseline"}</span></PageHeader>
      <div className="flex flex-wrap gap-2 text-xs">
        <Badge tone={unclassified.length ? "warn" : "good"}>{unclassified.length} unclassified type(s)</Badge>
        <Badge tone={reconMismatch.length ? "warn" : "good"}>{reconMismatch.length} reconciliation mismatch(es)</Badge>
        <Badge tone={missingPrices.length ? "warn" : "good"}>{missingPrices.length} holding(s) without cached prices</Badge>
        <Badge tone={unknownLots.length ? "info" : "good"}>{unknownLots.length} lot(s) with unknown/estimated date or cost</Badge>
        <Badge tone={unknownClosures.length ? "warn" : "good"}>{unknownClosures.length} sale(s) with unknown cost</Badge>
      </div>

      <Card>
        <CardHeader><CardTitle>Unclassified transaction types</CardTitle><CardDescription>Stored, applied as cash-only, and flagged until you map them. Mappings apply retroactively.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {unclassified.length ? unclassified.map((t) => (
            <div key={t.type} className="rounded-md border border-border p-3">
              <div className="mb-2 text-sm"><Badge tone="warn">{t.type}</Badge> {t.n} row(s)</div>
              <JsonForm endpoint="/api/mappings" fixed={{ rawType: t.type }} fields={[{ name: "action", label: "Handle as", type: "select", options: actionOptions }]} submit="Map type" />
            </div>
          )) : <Note>None — every type has a handler.</Note>}
          {mapped.length ? <div className="text-xs"><div className="font-medium">Your mappings</div>{mapped.map(([t, a]) => <div key={t} className="flex items-center gap-2">{t} → {a} <JsonForm endpoint="/api/mappings" method="DELETE" fixed={{ rawType: t }} fields={[]} submit="Remove" /></div>)}</div> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Reconciliation</CardTitle>
          <CardDescription>{latest ? `Latest positions snapshot (${latest.snap.asOfDate}) vs. quantities computed from the transaction ledger on that date.` : "Upload a positions snapshot to reconcile."}</CardDescription>
        </CardHeader>
        <CardContent>
          {recon ? (reconMismatch.length ? (
            <Table><THead><tr><Th>Security</Th><Th className="text-right">Snapshot</Th><Th className="text-right">Computed</Th><Th className="text-right">Difference</Th><Th>Suggested cause</Th></tr></THead>
              <TBody>{reconMismatch.map((r) => <tr key={r.securityKey}><Td>{r.label}</Td><Td className="text-right">{fmtQty(r.snapshotQty.toFixed())}</Td><Td className="text-right">{fmtQty(r.computedQty.toFixed())}</Td><Td className="text-right">{fmtQty(r.diff.toFixed())}</Td><Td className="whitespace-normal text-xs">{r.suggestion}</Td></tr>)}</TBody></Table>
          ) : <Note>✓ All {recon.length} holdings and cash match (quantities to 5 dp, cash to the cent).</Note>) : null}
          {out.baselineDiffs.some((d) => d.resolution === "residual_fill") ? (
            <div className="mt-3 text-xs">
              <div className="font-medium">Cost filled from the baseline residual</div>
              {out.baselineDiffs.filter((d) => d.resolution === "residual_fill").map((d) => <div key={d.securityKey}>{name(d.securityKey)}: known lots {fmtUSD(d.replayCost?.toFixed(2))}, baseline {fmtUSD(d.baselineCost?.toFixed(2))}</div>)}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {warns.length ? (
        <Card><CardHeader><CardTitle>Engine warnings</CardTitle></CardHeader><CardContent className="space-y-1 text-xs">
          {warns.map((w, i) => <div key={i}><Badge tone={w.severity === "error" ? "bad" : "warn"}>{w.code}</Badge> {w.date ? `${w.date} · ` : ""}{w.message.replace(/(CUSIP|OPT|TICKER):[A-Z0-9.]+/g, (m) => name(m))}</div>)}
        </CardContent></Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle>Securities missing prices</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {missingPrices.length ? missingPrices.map((p) => {
            const s = sec(p.securityKey)!;
            return (
              <div key={p.securityKey} className="flex flex-wrap items-center gap-3"><span className="w-28 font-medium">{s.ticker}</span>
                <JsonForm endpoint={`/api/securities/${s.id}`} fields={[{ name: "yahooSymbol", label: "Yahoo symbol", defaultValue: s.yahooSymbol ?? "", width: "w-32" }]} submit="Set symbol" />
              </div>
            );
          }) : <Note>All held securities have cached prices (or a fixed $1 NAV). If you haven&apos;t refreshed yet, press “Refresh prices” on the Overview.</Note>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Lots with unknown or estimated acquisition date / cost</CardTitle><CardDescription>Undated lots are treated as long-term until you set a date. Costs marked “est.” were filled pro-rata from the baseline.</CardDescription></CardHeader>
        <CardContent className="space-y-2">
          {unknownLots.map((l) => (
            <div key={l.key} className="rounded-md border border-border p-2">
              <div className="mb-1 text-xs"><span className="font-medium">{name(l.securityKey)}</span> · {fmtQty(l.qty.toFixed())} open of {fmtQty(l.qtyOpened.toFixed())} · cost {l.costOpened ? fmtUSD(l.costOpened.toFixed(2)) : "unknown"}{l.costEstimated ? " (est.)" : ""} · acquired {l.openDate ?? "unknown"} · <span className="font-mono text-[10px] text-muted-foreground">{l.key}</span></div>
              <JsonForm endpoint="/api/adjustments" fixed={{ kind: "lot_override", lotKey: l.key }} fields={[
                { name: "openDate", label: "Acquisition date", type: "date", defaultValue: l.openDate ?? "" },
                { name: "cost", label: `Total cost of the ${fmtQty(l.qtyOpened.toFixed())} sh opened`, type: "number", placeholder: l.costOpened?.toFixed(2) ?? "", width: "w-44" },
                { name: "reason", label: "Reason", required: true, placeholder: "e.g. from 1099-B", width: "w-48" },
              ]} submit="Save lot" />
            </div>
          ))}
          {unknownClosures.length ? (
            <div className="pt-2">
              <div className="mb-1 text-sm font-medium">Sales with unknown cost (excluded from realized G/L)</div>
              {[...new Set(unknownClosures.map((c) => c.lotKey))].map((k) => {
                const cs = unknownClosures.filter((c) => c.lotKey === k);
                const q = cs.reduce((a, c) => a.plus(c.qty), new Decimal(0));
                return (
                  <div key={k} className="mb-2 rounded-md border border-border p-2">
                    <div className="mb-1 text-xs"><span className="font-medium">{name(cs[0].securityKey)}</span> · {fmtQty(q.toFixed())} sh sold {cs.map((c) => c.closeDate).join(", ")} for {fmtUSD(cs.reduce((a, c) => a.plus(c.proceeds), new Decimal(0)).toFixed(2))} · <span className="font-mono text-[10px] text-muted-foreground">{k}</span></div>
                    <JsonForm endpoint="/api/adjustments" fixed={{ kind: "lot_override", lotKey: k }} fields={[
                      { name: "openDate", label: "Acquisition date", type: "date" },
                      { name: "cost", label: "Total cost of the whole lot", type: "number", width: "w-44" },
                      { name: "reason", label: "Reason", required: true, placeholder: "e.g. from 1099-B", width: "w-48" },
                    ]} submit="Save lot" />
                  </div>
                );
              })}
            </div>
          ) : null}
          {!unknownLots.length && !unknownClosures.length ? <Note>Every lot has a known date and cost.</Note> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Manual adjustments</CardTitle><CardDescription>Splits, corporate actions and missing history. Entries are never deleted — void them instead.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <div><div className="mb-1 text-xs font-medium">Stock split</div>
            <JsonForm endpoint="/api/adjustments" fixed={{ kind: "split" }} fields={[
              { name: "securityId", label: "Security", type: "select", options: secOptions }, { name: "effectiveDate", label: "Effective date", type: "date", required: true },
              { name: "ratio", label: "New shares per old (4 = 4-for-1, 0.1 = 1-for-10)", type: "number", required: true, width: "w-56" }, { name: "reason", label: "Reason", required: true },
            ]} submit="Add split" /></div>
          <div><div className="mb-1 text-xs font-medium">Quantity adjustment (corporate action / missing transaction)</div>
            <JsonForm endpoint="/api/adjustments" fixed={{ kind: "qty_adjust" }} fields={[
              { name: "securityId", label: "Security", type: "select", options: secOptions }, { name: "effectiveDate", label: "Date", type: "date", required: true },
              { name: "quantity", label: "± Quantity", type: "number", required: true, width: "w-28" }, { name: "cost", label: "Cost (for +qty)", type: "number", width: "w-28" },
              { name: "openDate", label: "Acquired (for +qty)", type: "date" }, { name: "reason", label: "Reason", required: true },
            ]} submit="Add adjustment" /></div>
          <div><div className="mb-1 text-xs font-medium">Security alias (rename / CUSIP change)</div>
            <JsonForm endpoint="/api/aliases" fields={[
              { name: "aliasKey", label: "Old identity (TICKER:OLD, CUSIP:XXXX, DESC:NAME)", required: true, width: "w-72" },
              { name: "securityId", label: "Maps to", type: "select", options: secOptions }, { name: "note", label: "Note" },
            ]} submit="Add alias" />
            {aliases.length ? <div className="mt-2 text-xs">{aliases.map((a) => <div key={a.id} className="flex items-center gap-2">{a.alias} → {a.ticker} <JsonForm endpoint="/api/aliases" method="DELETE" fixed={{ id: a.id }} fields={[]} submit="Remove" /></div>)}</div> : null}
          </div>
          <div>
            <div className="mb-1 text-xs font-medium">Audit trail</div>
            {adj.length ? (
              <Table><THead><tr><Th>#</Th><Th>Created</Th><Th>Kind</Th><Th>Security</Th><Th>Date</Th><Th>Details</Th><Th>Reason</Th><Th>Status</Th></tr></THead>
                <TBody>{adj.map(({ a, ticker }) => (
                  <tr key={a.id} className={a.voidedAt ? "opacity-50" : ""}><Td>{a.id}</Td><Td>{a.createdAt.toLocaleString()}</Td><Td>{a.kind}</Td><Td>{ticker ?? "—"}</Td><Td>{a.effectiveDate ?? "—"}</Td>
                    <Td className="max-w-xs truncate font-mono text-[10px]">{JSON.stringify(a.payload)}</Td><Td className="max-w-xs truncate">{a.reason}</Td>
                    <Td>{a.voidedAt ? <Badge>voided: {a.voidReason}</Badge> : <JsonForm endpoint={`/api/adjustments/${a.id}/void`} fields={[{ name: "reason", label: "", placeholder: "why void?", required: true, width: "w-28" }]} submit="Void" />}</Td></tr>
                ))}</TBody></Table>
            ) : <Note>No manual adjustments.</Note>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
