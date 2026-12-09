"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Table, TBody, THead, Td, Th } from "./ui/table";

export interface ImportItem {
  id: number; kind: string; filename: string; rowsTotal: number; rowsNew: number; rowsDup: number; rowsSkippedOtherAccount: number;
  rowsLotHistory: number; rowsUnclassified: number; minDate: string | null; maxDate: string | null; createdAt: string; undoneAt: string | null;
}

export function ImportHistory({ items }: { items: ImportItem[] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<number | null>(null);
  const [msg, setMsg] = React.useState<string | null>(null);
  async function undo(i: ImportItem) {
    if (!confirm(`Undo import #${i.id} (${i.filename})? Its rows are removed (rows also present in another import are kept under that import) and everything is recalculated.`)) return;
    setBusy(i.id);
    const r = await fetch(`/api/imports/${i.id}/undo`, { method: "POST" });
    const j = await r.json();
    setMsg(r.ok ? `Import #${i.id} undone: ${j.deleted} row(s) removed, ${j.reassigned} kept under another import.` : j.error);
    setBusy(null);
    router.refresh();
  }
  if (!items.length) return <p className="text-sm text-muted-foreground">No imports yet.</p>;
  return (
    <div>
      {msg ? <p role="status" className="mb-2 text-sm">{msg}</p> : null}
      <Table>
        <THead><tr><Th>#</Th><Th>When</Th><Th>Kind</Th><Th>File</Th><Th>Dates</Th><Th className="text-right">Rows</Th><Th className="text-right">New</Th><Th className="text-right">Dup</Th><Th className="text-right">Other acct</Th><Th /></tr></THead>
        <TBody>{items.map((i) => (
          <tr key={i.id} className={i.undoneAt ? "opacity-50" : ""}>
            <Td>{i.id}</Td><Td>{new Date(i.createdAt).toLocaleString()}</Td><Td>{i.kind}</Td><Td className="max-w-48 truncate">{i.filename}</Td>
            <Td>{i.minDate === i.maxDate ? i.minDate : `${i.minDate} → ${i.maxDate}`}</Td><Td className="text-right">{i.rowsTotal}</Td><Td className="text-right">{i.rowsNew}</Td><Td className="text-right">{i.rowsDup}</Td>
            <Td className="text-right">{i.rowsSkippedOtherAccount}{i.rowsLotHistory ? <span className="text-muted-foreground"> (+{i.rowsLotHistory} hist.)</span> : null}</Td>
            <Td>{i.undoneAt ? <Badge>undone</Badge> : <Button size="xs" variant="outline" disabled={busy === i.id} onClick={() => undo(i)}>Undo</Button>}</Td>
          </tr>
        ))}</TBody>
      </Table>
    </div>
  );
}
