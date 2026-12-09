import Link from "next/link";
import type { Loaded } from "@/lib/server/data";
import { Card, CardContent } from "./ui/card";

export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-xl font-semibold">{title}</h1>
      {children}
    </div>
  );
}

export function ErrorState({ res }: { res: Extract<Loaded<unknown>, { ok: false }> }) {
  return (
    <Card className="max-w-2xl">
      <CardContent className="pt-5 text-sm">
        {res.kind === "no_db" ? (
          <>
            <p className="font-medium">Database not configured</p>
            <p className="mt-2 text-muted-foreground">Copy <code>.env.example</code> to <code>.env.local</code>, set <code>DATABASE_URL</code> to your Neon connection string, then run <code>npm run db:migrate</code> and restart <code>npm run dev</code>.</p>
          </>
        ) : (
          <>
            <p className="font-medium">Could not load data</p>
            <p className="mt-2 break-words text-muted-foreground">{res.message}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function EmptyState({ what = "portfolio data" }: { what?: string }) {
  return (
    <Card className="max-w-2xl">
      <CardContent className="pt-5 text-sm">
        <p className="font-medium">No {what} yet</p>
        <p className="mt-2 text-muted-foreground">
          Start on the <Link className="underline" href="/upload">Upload</Link> page: import <code>positions.csv</code> as your baseline, then your monthly <code>transactions.csv</code>.
        </p>
      </CardContent>
    </Card>
  );
}

export function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-xs text-muted-foreground">{children}</p>;
}
