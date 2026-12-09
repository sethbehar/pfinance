CREATE TABLE "adjustments" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"security_id" integer,
	"effective_date" date,
	"payload" jsonb NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"void_reason" text
);
--> statement-breakpoint
CREATE TABLE "baselines" (
	"id" serial PRIMARY KEY NOT NULL,
	"as_of_date" date NOT NULL,
	"import_id" integer NOT NULL,
	"snapshot_id" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "benchmark_prices" (
	"symbol" text NOT NULL,
	"date" date NOT NULL,
	"close" numeric(20, 6) NOT NULL,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "benchmark_prices_symbol_date_pk" PRIMARY KEY("symbol","date")
);
--> statement-breakpoint
CREATE TABLE "calc_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"mode" text NOT NULL,
	"as_of" date,
	"core_cash" numeric(14, 2),
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reconciliation" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"filename" text NOT NULL,
	"file_sha256" text NOT NULL,
	"rows_total" integer DEFAULT 0 NOT NULL,
	"rows_new" integer DEFAULT 0 NOT NULL,
	"rows_dup" integer DEFAULT 0 NOT NULL,
	"rows_skipped_other_account" integer DEFAULT 0 NOT NULL,
	"rows_lot_history" integer DEFAULT 0 NOT NULL,
	"rows_unclassified" integer DEFAULT 0 NOT NULL,
	"min_date" date,
	"max_date" date,
	"summary" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "lot_closures" (
	"id" serial PRIMARY KEY NOT NULL,
	"lot_key" text NOT NULL,
	"security_id" integer NOT NULL,
	"close_txn_id" integer,
	"close_date" date NOT NULL,
	"kind" text NOT NULL,
	"qty" numeric(20, 8) NOT NULL,
	"proceeds" numeric(20, 6) NOT NULL,
	"cost" numeric(20, 6),
	"gain" numeric(20, 6),
	"term" text,
	"term_assumed" boolean DEFAULT false NOT NULL,
	"cost_estimated" boolean DEFAULT false NOT NULL,
	"cost_unknown" boolean DEFAULT false NOT NULL,
	"wash_sale" boolean DEFAULT false NOT NULL,
	"wash_txn_ids" jsonb
);
--> statement-breakpoint
CREATE TABLE "lots" (
	"id" serial PRIMARY KEY NOT NULL,
	"lot_key" text NOT NULL,
	"security_id" integer NOT NULL,
	"open_date" date,
	"open_date_assumed" boolean DEFAULT false NOT NULL,
	"qty_opened" numeric(20, 8) NOT NULL,
	"qty_open" numeric(20, 8) NOT NULL,
	"closed_qty" numeric(20, 8) NOT NULL,
	"cost_opened" numeric(20, 6),
	"cost_open" numeric(20, 6),
	"basis_source" text NOT NULL,
	"cost_estimated" boolean DEFAULT false NOT NULL,
	"cost_unknown" boolean DEFAULT false NOT NULL,
	"opening_txn_id" integer,
	"provenance" jsonb,
	CONSTRAINT "lots_lot_key_unique" UNIQUE("lot_key")
);
--> statement-breakpoint
CREATE TABLE "position_snapshot_rows" (
	"id" serial PRIMARY KEY NOT NULL,
	"snapshot_id" integer NOT NULL,
	"security_id" integer NOT NULL,
	"quantity" numeric(20, 8) NOT NULL,
	"price" numeric(20, 6),
	"value" numeric(14, 2),
	"reported_cost" numeric(14, 2),
	"unrealized_gl" numeric(14, 2),
	"est_annual_income" numeric(14, 2),
	"dividend_yield" numeric(10, 4),
	"seven_day_yield" numeric(10, 4),
	"accounting_method" text,
	"disclaimers_cost" text
);
--> statement-breakpoint
CREATE TABLE "position_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"import_id" integer NOT NULL,
	"as_of_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "positions_current" (
	"security_id" integer PRIMARY KEY NOT NULL,
	"quantity" numeric(20, 8) NOT NULL,
	"cost_basis" numeric(20, 6),
	"cost_complete" boolean DEFAULT true NOT NULL,
	"lots_count" integer DEFAULT 0 NOT NULL,
	"first_open_date" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prices" (
	"security_id" integer NOT NULL,
	"date" date NOT NULL,
	"close" numeric(20, 6) NOT NULL,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prices_security_id_date_pk" PRIMARY KEY("security_id","date")
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"security_id" integer PRIMARY KEY NOT NULL,
	"price" numeric(20, 6) NOT NULL,
	"previous_close" numeric(20, 6),
	"change" numeric(20, 6),
	"market_time" timestamp with time zone,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "raw_rows" (
	"id" serial PRIMARY KEY NOT NULL,
	"import_id" integer NOT NULL,
	"row_number" integer NOT NULL,
	"raw" jsonb NOT NULL,
	"fingerprint" text,
	"occurrence_index" integer
);
--> statement-breakpoint
CREATE TABLE "securities" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"ticker" text,
	"cusip" text,
	"isin" text,
	"description" text,
	"asset_class" text,
	"asset_strategy" text,
	"security_type" text,
	"sector" text,
	"industry" text,
	"yahoo_symbol" text,
	"fixed_price" numeric(20, 6),
	"cost_method" text,
	"underlying" text,
	"expiry" date,
	"put_call" text,
	"strike" numeric(20, 6),
	"multiplier" integer DEFAULT 1 NOT NULL,
	"profile_fetched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "securities_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "security_aliases" (
	"id" serial PRIMARY KEY NOT NULL,
	"alias_key" text NOT NULL,
	"security_id" integer NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "security_aliases_alias_key_unique" UNIQUE("alias_key")
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"tracked_account_number" text DEFAULT '' NOT NULL,
	"default_cost_method" text DEFAULT 'FIFO' NOT NULL,
	"sweep_ticker" text DEFAULT 'QACDS' NOT NULL,
	"risk_free_rate" numeric(8, 6) DEFAULT '0.04' NOT NULL,
	"concentration_threshold" numeric(6, 4) DEFAULT '0.10' NOT NULL,
	"engine_mode" text DEFAULT 'baseline' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "snapshots_daily" (
	"date" date PRIMARY KEY NOT NULL,
	"market_value" numeric(14, 2) NOT NULL,
	"cash" numeric(14, 2) NOT NULL,
	"net_flow" numeric(14, 2) NOT NULL,
	"cost_basis" numeric(14, 2),
	"missing_prices" integer DEFAULT 0 NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"import_id" integer NOT NULL,
	"account_number" text NOT NULL,
	"scope" text NOT NULL,
	"security_id" integer,
	"trade_date" date NOT NULL,
	"post_date" date,
	"settle_date" date,
	"type" text NOT NULL,
	"normalized_action" text,
	"quantity" numeric(20, 8),
	"price" numeric(20, 8),
	"amount" numeric(14, 2),
	"commission" numeric(14, 2),
	"tax_withheld" numeric(14, 2),
	"income" numeric(14, 2),
	"description" text DEFAULT '' NOT NULL,
	"cusip" text,
	"ticker" text,
	"security_type" text,
	"option_occ" text,
	"file_seq" integer NOT NULL,
	"fingerprint" text NOT NULL,
	"occurrence_index" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "type_mappings" (
	"raw_type" text PRIMARY KEY NOT NULL,
	"normalized_action" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "adjustments" ADD CONSTRAINT "adjustments_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baselines" ADD CONSTRAINT "baselines_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baselines" ADD CONSTRAINT "baselines_snapshot_id_position_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."position_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lot_closures" ADD CONSTRAINT "lot_closures_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lots" ADD CONSTRAINT "lots_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_snapshot_rows" ADD CONSTRAINT "position_snapshot_rows_snapshot_id_position_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."position_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_snapshot_rows" ADD CONSTRAINT "position_snapshot_rows_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_snapshots" ADD CONSTRAINT "position_snapshots_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions_current" ADD CONSTRAINT "positions_current_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_rows" ADD CONSTRAINT "raw_rows_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_aliases" ADD CONSTRAINT "security_aliases_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lot_closures_date_idx" ON "lot_closures" USING btree ("close_date");--> statement-breakpoint
CREATE INDEX "psr_snapshot_idx" ON "position_snapshot_rows" USING btree ("snapshot_id");--> statement-breakpoint
CREATE INDEX "raw_rows_import_idx" ON "raw_rows" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "raw_rows_fp_idx" ON "raw_rows" USING btree ("fingerprint","occurrence_index");--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_fp_occ_uq" ON "transactions" USING btree ("fingerprint","occurrence_index");--> statement-breakpoint
CREATE INDEX "transactions_date_idx" ON "transactions" USING btree ("trade_date");--> statement-breakpoint
CREATE INDEX "transactions_import_idx" ON "transactions" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "transactions_security_idx" ON "transactions" USING btree ("security_id");