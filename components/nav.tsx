"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "./ui/cn";

const items = [
  ["/", "Overview"], ["/holdings", "Holdings"], ["/allocation", "Allocation"], ["/income", "Income"],
  ["/performance", "Performance"], ["/realized", "Realized & tax"], ["/activity", "Activity"], ["/options", "Options"],
  ["/upload", "Upload"], ["/health", "Data health"], ["/settings", "Settings"],
] as const;

export function Nav({ healthCount }: { healthCount: number }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-1 overflow-x-auto md:flex-col">
      {items.map(([href, label]) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn("flex items-center justify-between rounded-md px-3 py-1.5 text-sm whitespace-nowrap hover:bg-muted", active && "bg-muted font-medium")}>
            {label}
            {href === "/health" && healthCount > 0 ? <span className="ml-2 rounded bg-warning-bg px-1.5 text-[11px] num">{healthCount}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
