import { getDb } from "@/lib/db/client";
import { BadRequest, MAX_UPLOAD_BYTES, handle, isoDate, readJson, str } from "@/lib/server/api";
import { detectFileKind } from "@/lib/parsers/detect";
import { commitPositionsImport, commitTransactionsImport } from "@/lib/services/imports";

export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson<{ text?: unknown; filename?: unknown; asBaseline?: unknown; asOf?: unknown; confirmOnlyOtherAccounts?: unknown }>(req);
    if (typeof b.text !== "string" || !b.text.length) throw new BadRequest("Empty file");
    if (b.text.length > MAX_UPLOAD_BYTES) throw new BadRequest("File too large (10 MB max)");
    const filename = str(b.filename, "filename", 255);
    const kind = detectFileKind(b.text);
    const db = getDb();
    if (kind === "positions") return commitPositionsImport(db, b.text, filename, { asBaseline: b.asBaseline === true, asOf: b.asOf ? isoDate(b.asOf, "asOf") : null });
    if (kind === "transactions") {
      const r = await commitTransactionsImport(db, b.text, filename, { confirmOnlyOtherAccounts: b.confirmOnlyOtherAccounts === true });
      return { importId: r.importId, inserted: r.inserted };
    }
    throw new BadRequest("Unrecognised file");
  });
}
