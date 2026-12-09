import { getDb } from "@/lib/db/client";
import { safe } from "@/lib/server/data";
import { getImports } from "@/lib/services/queries";
import { ErrorState, PageHeader } from "@/components/states";
import { Uploader } from "@/components/uploader";
import { ImportHistory } from "@/components/import-history";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function UploadPage() {
  const res = await safe(() => getImports(getDb()));
  if (!res.ok) return <ErrorState res={res} />;
  const items = res.data.map((i) => ({ ...i, createdAt: i.createdAt.toISOString(), undoneAt: i.undoneAt?.toISOString() ?? null }));
  return (
    <div className="space-y-4">
      <PageHeader title="Upload" />
      <Uploader />
      <Card><CardHeader><CardTitle>Import history</CardTitle></CardHeader><CardContent><ImportHistory items={items} /></CardContent></Card>
    </div>
  );
}
