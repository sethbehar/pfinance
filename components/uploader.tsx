"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import type { PositionsPreview, TxnPreview } from "@/lib/services/imports";
import { fmtQty, fmtUSD } from "./fmt";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Table, TBody, THead, Td, Th } from "./ui/table";

type Preview = TxnPreview | PositionsPreview;

const DISP: Record<string, { label: string; tone: "good" | "neutral" | "warn" | "info" }> = {
  new: { label: "new", tone: "good" }, duplicate: { label: "duplicate", tone: "neutral" },
  skipped_other_account: { label: "skipped – other account", tone: "neutral" },
  lot_history_new: { label: "lot history", tone: "info" }, lot_history_duplicate: { label: "lot history (dup)", tone: "neutral" },
};

export function Uploader() {
  const router = useRouter();
  const [file, setFile] = React.useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const [drag, setDrag] = React.useState(false);
  const [asBaseline, setAsBaseline] = React.useState(true);
  const [asOf, setAsOf] = React.useState("");
  const [confirmOther, setConfirmOther] = React.useState(false);
  const [rowFilter, setRowFilter] = React.useState("new");

  async function load(f: File) {
    setErr(null); setPreview(null); setDone(null);
    if (f.size > 10 * 1024 * 1024) return setErr("File too large (10 MB max)");
    const text = await f.text();
    setFile({ name: f.name, text });
    setBusy(true);
    try {
      const r = await fetch("/api/import/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, filename: f.name }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setPreview(j);
      if (j.kind === "positions") { setAsBaseline(!j.hasActiveBaseline); setAsOf(j.asOf ?? ""); }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!file || !preview) return;
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/import/commit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: file.text, filename: file.name, asBaseline, asOf: asOf || undefined, confirmOnlyOtherAccounts: confirmOther }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setDone(preview.kind === "transactions" ? `Imported ${j.inserted} row(s) (import #${j.importId}). Positions recalculated.` : `Positions snapshot imported (import #${j.importId})${asBaseline ? " as the baseline" : ""}.`);
      setPreview(null); setFile(null);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <label
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) load(f); }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-sm ${drag ? "border-primary bg-muted" : "border-border bg-card"}`}>
        <span className="font-medium">Drop a J.P. Morgan CSV here, or click to choose</span>
        <span className="mt-1 text-xs text-muted-foreground">positions.csv or transactions.csv — the type is detected from the header row</span>
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = ""; }} />
      </label>
      {busy ? <p role="status" className="text-sm text-muted-foreground">Working…</p> : null}
      {err ? <p role="alert" className="rounded-md bg-warning-bg p-3 text-sm">{err}</p> : null}
      {done ? <p role="status" className="rounded-md bg-muted p-3 text-sm">✓ {done}</p> : null}

      {preview?.kind === "transactions" ? (
        <Card>
          <CardHeader><CardTitle>Preview: {preview.filename} — transactions {preview.minDate} → {preview.maxDate}</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-sm">
            {preview.fileAlreadyImported ? <Badge tone="warn">This exact file was imported before — everything below should be duplicates.</Badge> : null}
            {preview.onlyOtherAccounts ? (
              <div role="alert" className="rounded-md bg-warning-bg p-3">⚠ This file has no rows for the tracked account. <label className="ml-2"><input type="checkbox" checked={confirmOther} onChange={(e) => setConfirmOther(e.target.checked)} /> Import anyway</label></div>
            ) : null}
            {preview.parseErrors.length ? <div role="alert" className="rounded-md bg-warning-bg p-3">{preview.parseErrors.length} row(s) could not be parsed (import blocked): {preview.parseErrors.slice(0, 5).map((e) => `row ${e.rowNumber}: ${e.message}`).join("; ")}</div> : null}
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5 num">
              {[["Rows in file", preview.rowsTotal], ["New", preview.counts.new], ["Duplicates skipped", preview.counts.duplicate], ["Skipped – other account", preview.counts.skippedOtherAccount], ["Lot-history rows", `${preview.counts.lotHistoryNew} new`]].map(([l, v]) => (
                <div key={String(l)} className="rounded-md border border-border p-2"><div className="text-xs text-muted-foreground">{l}</div><div className="text-lg font-semibold">{v}</div></div>
              ))}
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-muted-foreground">Accounts in file</div>
              <div className="flex flex-wrap gap-2">{preview.accounts.map((a) => <Badge key={a.account} tone={a.disposition === "tracked" ? "good" : a.disposition === "lot_history" ? "info" : "neutral"}>{a.account}: {a.rows} rows · {a.disposition === "tracked" ? "portfolio" : a.disposition === "lot_history" ? "lot history only" : "skipped"}</Badge>)}</div>
            </div>
            {preview.unclassified.length ? <div className="rounded-md bg-warning-bg p-3">Unclassified types (stored and flagged; map them on Data health): {preview.unclassified.map((u) => `${u.type} ×${u.count}`).join(", ")}</div> : null}
            <div>
              <div className="mb-1 text-xs font-medium text-muted-foreground">Projected change to positions</div>
              {preview.positionChanges.length ? (
                <Table><THead><tr><Th>Security</Th><Th className="text-right">Before</Th><Th className="text-right">After</Th><Th className="text-right">Change</Th></tr></THead>
                  <TBody>{preview.positionChanges.map((c) => <tr key={c.securityKey}><Td>{c.label}</Td><Td className="text-right">{c.securityKey === "CASH:USD" ? fmtUSD(c.before) : fmtQty(c.before)}</Td><Td className="text-right">{c.securityKey === "CASH:USD" ? fmtUSD(c.after) : fmtQty(c.after)}</Td><Td className="text-right">{c.securityKey === "CASH:USD" ? fmtUSD(c.delta) : fmtQty(c.delta)}</Td></tr>)}</TBody></Table>
              ) : <p className="text-xs text-muted-foreground">No change (all rows are duplicates, or they fall on/before the baseline date and are already reflected in it).</p>}
            </div>
            {preview.newWarnings.length ? <div className="text-xs"><div className="font-medium">New warnings after this import</div><ul className="list-disc pl-5">{preview.newWarnings.slice(0, 20).map((w, i) => <li key={i}>{w}</li>)}</ul></div> : null}
            <div>
              <div className="mb-1 flex items-center gap-2 text-xs"><span className="font-medium text-muted-foreground">Rows</span>
                <select className="h-7 rounded border border-border bg-card px-1" value={rowFilter} onChange={(e) => setRowFilter(e.target.value)}>
                  <option value="">all</option>{Object.entries(DISP).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select></div>
              <div className="max-h-80 overflow-auto">
                <Table><THead><tr><Th>#</Th><Th>Date</Th><Th>Account</Th><Th>Type</Th><Th>Ticker</Th><Th className="text-right">Qty</Th><Th className="text-right">Amount</Th><Th>Status</Th></tr></THead>
                  <TBody>{preview.rows.filter((r) => !rowFilter || r.disposition === rowFilter).slice(0, 500).map((r) => (
                    <tr key={r.rowNumber}><Td className="text-muted-foreground">{r.rowNumber}</Td><Td>{r.tradeDate}</Td><Td>{r.account}</Td><Td>{r.type}{r.action === "UNCLASSIFIED" ? " ⚠" : ""}</Td><Td>{r.ticker}</Td><Td className="text-right">{r.quantity && Number(r.quantity) !== 0 ? fmtQty(r.quantity) : ""}</Td><Td className="text-right">{r.amount ? fmtUSD(r.amount) : ""}</Td><Td><Badge tone={DISP[r.disposition].tone}>{DISP[r.disposition].label}</Badge></Td></tr>
                  ))}</TBody></Table>
              </div>
            </div>
            <div className="flex gap-2">
              <Button onClick={commit} disabled={busy || preview.parseErrors.length > 0 || (preview.onlyOtherAccounts && !confirmOther)}>Commit import ({preview.counts.new + preview.counts.lotHistoryNew} rows)</Button>
              <Button variant="outline" onClick={() => setPreview(null)}>Cancel</Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {preview?.kind === "positions" ? (
        <Card>
          <CardHeader><CardTitle>Preview: {preview.filename} — positions as of {preview.asOf} · {preview.holdings.length} holdings · {fmtUSD(preview.totalValue)}</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-sm">
            {preview.fileAlreadyImported ? <Badge tone="warn">This exact file was imported before.</Badge> : null}
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex items-center gap-2"><input type="checkbox" checked={asBaseline} onChange={(e) => setAsBaseline(e.target.checked)} /> Use as the baseline{preview.hasActiveBaseline ? " (replaces the current baseline)" : ""}</label>
              <label className="flex flex-col gap-1 text-xs">Baseline “as of” date<input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="h-8 rounded-md border border-border bg-card px-2 text-sm" /></label>
            </div>
            <p className="text-xs text-muted-foreground">{asBaseline ? "Transactions on or before this date are treated as history (income, flows, realized G/L) and are not replayed over the baseline; later transactions update positions." : "Stored as a snapshot for reconciliation only."}</p>
            {preview.reconciliation ? (
              <div>
                <div className="mb-1 text-xs font-medium text-muted-foreground">Reconciliation vs. the ledger at {preview.asOf}: {preview.reconciliation.filter((r) => r.status === "mismatch").length} mismatch(es)</div>
                <div className="max-h-72 overflow-auto">
                  <Table><THead><tr><Th>Security</Th><Th className="text-right">Snapshot</Th><Th className="text-right">Computed</Th><Th>Suggested cause</Th></tr></THead>
                    <TBody>{preview.reconciliation.filter((r) => r.status === "mismatch").map((r) => <tr key={r.securityKey}><Td>{r.label}</Td><Td className="text-right">{fmtQty(r.snapshotQty as unknown as string)}</Td><Td className="text-right">{fmtQty(r.computedQty as unknown as string)}</Td><Td className="whitespace-normal text-xs">{r.suggestion}</Td></tr>)}</TBody></Table>
                </div>
              </div>
            ) : null}
            <div className="max-h-72 overflow-auto">
              <Table><THead><tr><Th>Ticker</Th><Th>Description</Th><Th className="text-right">Qty</Th><Th className="text-right">Value</Th><Th className="text-right">Cost (reported)</Th><Th>Method</Th></tr></THead>
                <TBody>{preview.holdings.map((h) => <tr key={h.securityKey}><Td>{h.ticker ?? "—"}</Td><Td className="max-w-xs truncate">{h.description}</Td><Td className="text-right">{fmtQty(h.quantity)}</Td><Td className="text-right">{fmtUSD(h.value)}</Td><Td className="text-right">{fmtUSD(h.cost)}</Td><Td className="text-xs">{h.accountingMethod}</Td></tr>)}</TBody></Table>
            </div>
            <div className="flex gap-2">
              <Button onClick={commit} disabled={busy || (asBaseline && !asOf)}>Commit positions</Button>
              <Button variant="outline" onClick={() => setPreview(null)}>Cancel</Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
