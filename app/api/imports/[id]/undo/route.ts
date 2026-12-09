import { getDb } from "@/lib/db/client";
import { handle, intId } from "@/lib/server/api";
import { undoImport } from "@/lib/services/imports";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => undoImport(getDb(), intId((await ctx.params).id)));
}
