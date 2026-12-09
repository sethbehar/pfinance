import { getDb, redact } from "../lib/db/client";
import { runMigrations } from "../lib/db/migrate";

async function main() {
  const db = getDb();
  const n = await runMigrations(db);
  console.log(n ? `Applied ${n} migration(s).` : "Database is up to date.");
  process.exit(0);
}
main().catch((e) => {
  console.error("Migration failed:", redact(String(e?.message ?? e)));
  process.exit(1);
});
