"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "./ui/button";

export function RefreshPricesButton({ lastFetch }: { lastFetch: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);
  async function go() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/prices/refresh", { method: "POST" });
      const j = await r.json();
      if (!r.ok) setMsg(j.error ?? "Refresh failed");
      else setMsg(j.errors?.length ? `Updated ${j.quotes} quotes; ${j.errors.length} symbol(s) failed — using cached prices` : `Updated ${j.quotes} quotes, ${j.closes} closes`);
      router.refresh();
    } catch {
      setMsg("Price source unreachable — showing last known prices");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span>{lastFetch ? `Prices fetched ${new Date(lastFetch).toLocaleString()}` : "No live quotes yet"}</span>
      <Button size="sm" variant="outline" onClick={go} disabled={busy}>{busy ? "Refreshing…" : "Refresh prices"}</Button>
      {msg ? <span role="status">{msg}</span> : null}
    </div>
  );
}
