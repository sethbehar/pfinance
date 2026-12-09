# Portfolio Tracker (local)

A local-only web app that tracks one J.P. Morgan taxable account from its CSV exports.
Data is stored in your Neon Postgres database. It runs on `127.0.0.1` with no auth, so don't expose it to a network.

## Setup

Requires **Node ≥ 22.12**.

```bash
npm ci
```

```bash
cp .env.example .env.local
```

Edit `.env.local` and set `DATABASE_URL` to your Neon connection string (`postgresql://…?sslmode=require`). Optionally set `TRACKED_ACCOUNT` to the account you want tracked, written as it appears in the CSV's *Account Number* column (e.g. `...1234`). You can also set it later on the **Settings** page. Transaction imports are refused until it is set.
`.env*` is git-ignored except `.env.example`. The app never logs the connection string, and error messages mask it.

```bash
npm run db:migrate
```

Optional: put `positions.csv` and `transactions.csv` in `samples/` (git-ignored), then load them:

```bash
npm run db:seed-samples
```

```bash
npm run dev
```

Open http://127.0.0.1:3000.

Other scripts: `npm test` (vitest), `npm run typecheck`, `npm run build && npm start`.

## Monthly workflow

1. Export **Transactions** for the month (any date range; overlap is fine) and drop the file on **Upload**.
2. Review the preview. It shows rows that are new, already imported, from other accounts (skipped and listed), unclassified types, and parse errors. If a file contains *only* other accounts' rows, you must confirm before committing.
3. **Commit**. The import is atomic, and everything is recalculated from the full ledger. **Import history** has an **Undo** for every import.
4. Optionally upload a **Positions** export to reconcile. Mismatches appear on **Data health** with a suggested cause. You can also make it the new baseline.

### Dedupe

Every row gets a SHA-256 fingerprint built from its normalized fields, plus an `occurrence_index`. The index counts identical rows within one file, so two genuinely identical trades on the same day both survive. Re-importing an overlapping export adds only rows not already present. `(fingerprint, occurrence_index)` is a unique key in the database.

## How the numbers are built

`lib/engine/portfolio.ts` is a pure, deterministic function: ledger + baseline + adjustments → lots, closures, positions, cash, income/flow events and warnings. It is recomputed on every change. Nothing is updated incrementally, so undo is exact.

- **Baseline mode** (default): the engine replays the transactions. On the baseline snapshot date it checks quantities against the positions file. If they match, it fills any unknown-cost lots from the reported cost basis. If they don't match, the snapshot wins and a warning is raised. **Replay mode** (Settings) skips the snap and serves as a cross-check.
- **Cost basis**: FIFO by default, with a per-security Average Cost override. A security is set to average automatically when the positions file reports it as "Average Cost". Realized gains are split into short- vs long-term (held more than one year). Wash sales (a loss sale with a repurchase within ±30 days) are flagged for information only.
- **Securities** are keyed by CUSIP, with aliases for renames and CUSIP changes. Options are normalized to OCC symbols with a ×100 multiplier.
- **Unknown `Type` values** are stored and applied cash-only, and they appear in the Unclassified queue on **Data health**. Mappings are saved in the database and applied retroactively.
- **Adjustments** cover splits, quantity changes (corporate actions or missing history) and per-lot date/cost overrides. Each adjustment needs a reason. Adjustments are voided rather than deleted, which keeps an audit trail.
- **Performance**: daily TWR treats flows as start-of-day. XIRR uses act/365. Deposits, cash journals and in-kind journals (valued at market) count as external flows. Sweep moves (DBS/WDL) are internal. Benchmarks are SPY, VOO and QQQ.

### Ambiguous data: what the engine does (and where to fix it)

- **Other accounts** in the export are never part of the portfolio. Buys, sells and in-kind journals in an account that journaled shares *into* the tracked account are kept as *lot history*, so those shares keep their real acquisition dates and costs. Everything else from other accounts is skipped and listed in the preview.
- **Shares journaled in without history that were partly sold before the baseline:** at the baseline date the remaining shares' reported cost fills the lot, and the shares already sold get a **pro-rata estimate** of that cost, marked *est.* in the UI.
- **Securities fully sold before the baseline with no history** keep an unknown cost. They are excluded from realized G/L and listed on **Data health**.
- **Lots with no known acquisition date** are treated as **long-term** until you set a date.

You can override any lot's date or cost on **Data health**.

## Prices & privacy

- Prices come from Yahoo Finance via `yahoo-finance2`, behind a `PriceProvider` interface (`lib/prices/`). **Only ticker symbols are sent.** Holdings, quantities and account numbers never leave your machine except to Neon.
- Prices are cached in Postgres. During US market hours, prices refresh automatically when they are more than 15 minutes old. The app works offline from the cache, falling back to the last close and then to the snapshot price.
- Set `PRICE_PROVIDER=none` in `.env.local` to disable all outbound price lookups.

## Security notes

- `.npmrc` sets `ignore-scripts=true`, so no dependency install scripts run, and `save-exact=true`, so every version is pinned. `npm audit` reports 0 vulnerabilities. An `overrides` entry pins drizzle-kit's transitive esbuild to a patched version (GHSA-67mh-4wv8-2f99).
- `proxy.ts` rejects requests whose Host isn't localhost, and non-GET requests that aren't same-origin (CSRF / DNS-rebinding guard). Uploads are capped at 10 MB.
- CSV export from the ledger escapes formula-like cells.
- Real CSVs are git-ignored (`samples/*.csv`).

## Tests

`npm test` runs these suites:

- parser tests: options/OCC, fingerprints, positions footnotes
- engine unit tests: FIFO/average, splits, wash sales, ST/LT, overrides
- returns math: TWR, XIRR, risk stats
- import flow: preview, dedupe, other-account blocking, undo. Runs against in-memory PGlite with the real migrations.
- dashboard: uses a fake price provider

Tests run against synthetic J.P. Morgan-format exports in `tests/fixtures/`, regenerated with `node tests/fixtures/build-fixtures.mjs`. Every account, security and amount in them is invented.

Optional private tests can read your real exports from `samples/`. Put them in `tests/local/`; that folder and `samples/*.csv` are git-ignored, so neither your exports nor tests that encode your numbers are ever committed.
