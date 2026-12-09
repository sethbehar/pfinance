import type { Metadata } from "next";
import "./globals.css";
import { Nav } from "@/components/nav";
import { loadDashboard } from "@/lib/server/data";

export const metadata: Metadata = { title: "Portfolio Tracker", description: "Local portfolio tracker" };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const d = await loadDashboard();
  const health = d.ok ? d.data.warnings : 0;
  return (
    <html lang="en">
      <body>
        <div className="mx-auto flex min-h-screen max-w-[1500px] flex-col md:flex-row">
          <aside className="border-b border-border p-3 md:w-52 md:shrink-0 md:border-b-0 md:border-r md:p-4">
            <div className="mb-3 px-3 text-sm font-semibold">Portfolio Tracker</div>
            <Nav healthCount={health} />
          </aside>
          <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
        </div>
      </body>
    </html>
  );
}
