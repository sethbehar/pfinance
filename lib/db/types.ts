import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/** Any Drizzle Postgres database (Neon in the app, PGlite in tests). */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
