"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "./ui/button";

const input = "h-8 rounded-md border border-border bg-card px-2 text-sm";

/** Small JSON-posting form; fields are rendered from a spec. */
export function JsonForm({ endpoint, method = "POST", fields, fixed = {}, submit = "Save", confirmText }: {
  endpoint: string; method?: "POST" | "DELETE";
  fields: { name: string; label: string; type?: "text" | "date" | "number" | "select"; options?: [string, string][]; placeholder?: string; required?: boolean; defaultValue?: string; width?: string }[];
  fixed?: Record<string, unknown>; submit?: string; confirmText?: string;
}) {
  const router = useRouter();
  const [msg, setMsg] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirmText && !confirm(confirmText)) return;
    const data = Object.fromEntries(new FormData(e.currentTarget).entries());
    setBusy(true); setMsg(null);
    const r = await fetch(endpoint, { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ ...data, ...fixed }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    setMsg(r.ok ? "Saved — recalculated." : j.error ?? "Failed");
    if (r.ok) router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 text-xs">
      {fields.map((f) => (
        <label key={f.name} className="flex flex-col gap-1">
          {f.label}
          {f.type === "select" ? (
            <select name={f.name} className={input} defaultValue={f.defaultValue} required={f.required}>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          ) : (
            <input name={f.name} type={f.type === "number" ? "text" : f.type ?? "text"} inputMode={f.type === "number" ? "decimal" : undefined} placeholder={f.placeholder} defaultValue={f.defaultValue} required={f.required} className={`${input} ${f.width ?? "w-40"}`} />
          )}
        </label>
      ))}
      <Button size="sm" type="submit" disabled={busy}>{busy ? "…" : submit}</Button>
      {msg ? <span role="status" className="text-muted-foreground">{msg}</span> : null}
    </form>
  );
}
