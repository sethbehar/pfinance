import { fmtPct, fmtQty, fmtUSD } from "@/lib/money";
import { cn } from "./ui/cn";

export { fmtPct, fmtQty, fmtUSD };

/** Signed money with a ▲/▼ glyph so gain/loss never relies on colour alone. */
export function Signed({ v, pct, className }: { v: string | number | null | undefined; pct?: boolean; className?: string }) {
  if (v === null || v === undefined || v === "") return <span className="text-muted-foreground">—</span>;
  const n = Number(v);
  const tone = n > 0 ? "text-good" : n < 0 ? "text-critical" : "";
  const glyph = n > 0 ? "▲" : n < 0 ? "▼" : "";
  return (
    <span className={cn("num whitespace-nowrap", tone, className)}>
      <span aria-hidden className="mr-0.5 text-[0.7em]">{glyph}</span>
      {pct ? fmtPct(n) : fmtUSD(v)}
    </span>
  );
}

export function Stat({ label, value, sub, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg border border-border bg-card px-4 py-3", className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold num">{value}</div>
      {sub ? <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}
