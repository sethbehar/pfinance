import * as React from "react";
import { cn } from "./cn";

const tones = {
  neutral: "bg-muted text-muted-foreground",
  info: "bg-[color-mix(in_oklab,var(--series-1)_15%,transparent)] text-foreground",
  warn: "bg-warning-bg text-foreground",
  bad: "bg-[color-mix(in_oklab,var(--critical)_15%,transparent)] text-critical",
  good: "bg-[color-mix(in_oklab,var(--good)_15%,transparent)] text-good",
} as const;

export function Badge({ tone = "neutral", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof tones }) {
  return <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", tones[tone], className)} {...p} />;
}
