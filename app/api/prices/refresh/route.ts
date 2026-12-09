import { getDb } from "@/lib/db/client";
import { handle } from "@/lib/server/api";
import { computePortfolio } from "@/lib/engine/portfolio";
import { loadEngineState } from "@/lib/services/load";
import { refreshPrices } from "@/lib/prices/service";

export async function POST() {
  return handle(async () => {
    const db = getDb();
    const st = await loadEngineState(db);
    return refreshPrices(db, computePortfolio(st.input), st.securities);
  });
}
