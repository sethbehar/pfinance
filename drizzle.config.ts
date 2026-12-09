import { defineConfig } from "drizzle-kit";

// Only `drizzle-kit generate` uses this file (it needs no DB connection).
// Migrations are applied with `npm run db:migrate` (scripts/migrate.ts).
export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  strict: true,
});
