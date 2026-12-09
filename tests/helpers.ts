import { readFileSync } from "node:fs";
import path from "node:path";

/** Synthetic J.P. Morgan-format exports (invented accounts, securities and amounts). See fixtures/build-fixtures.mjs. */
export const FIXTURES = path.resolve(import.meta.dirname, "fixtures");
export const readFixture = (f: string) => readFileSync(path.join(FIXTURES, f), "utf8");
export const TRACKED = "...1111";
