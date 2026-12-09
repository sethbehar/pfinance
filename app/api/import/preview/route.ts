import { getDb } from "@/lib/db/client";
import { BadRequest, MAX_UPLOAD_BYTES, handle, readJson, str } from "@/lib/server/api";
import { detectFileKind } from "@/lib/parsers/detect";
import { previewPositionsImport, previewTransactionsImport } from "@/lib/services/imports";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson<{ text?: unknown; filename?: unknown }>(req);
    if (typeof body.text !== "string" || !body.text.length) throw new BadRequest("Empty file");
    if (body.text.length > MAX_UPLOAD_BYTES) throw new BadRequest("File too large (10 MB max)");
    const filename = str(body.filename, "filename", 255);
    const kind = detectFileKind(body.text);
    if (kind === "unknown") throw new BadRequest("Unrecognised file: the header matches neither a J.P. Morgan positions nor a transactions export.");
    const db = getDb();
    return kind === "positions" ? previewPositionsImport(db, body.text, filename) : previewTransactionsImport(db, body.text, filename);
  });
}
