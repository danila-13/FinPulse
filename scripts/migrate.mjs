#!/usr/bin/env node
// Explicit local migration only. Each file and journal entry commit together.
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";
import { pendingMigrations } from "./migration-plan.mjs";

import { localDatabase, password } from "./local-db.mjs";
const databaseUrl = localDatabase("admin");
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

async function main() {
  let entries;
  try {
    entries = await readdir(migrationsDir);
  } catch {
    console.log("[migrate] no migrations/ directory — nothing to do.");
    return;
  }
  // An app with no schema of its own must not pay for a database connection.
  if (pendingMigrations(entries, []).length === 0) {
    console.log("[migrate] no migrations — nothing to do.");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    const { rows: [identity] } = await client.query("SELECT current_database() AS db, current_user AS role");
    if (identity.db !== "finpulse_live" || identity.role !== "finpulse_app") throw Error("Wrong target");
    await client.query("select pg_advisory_lock(8181001)")
    console.log("Target:", identity.db, identity.role);
    await client.query(
      "CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())",
    );
    const applied = (await client.query("SELECT name FROM _migrations")).rows.map(
      (r) => r.name,
    );

    let count = 0;
    for (const { name } of pendingMigrations(entries, applied)) {
      const text = await readFile(join(migrationsDir, name), "utf8");
      try {
        await client.query("BEGIN");
        // pg's simple-query protocol runs a whole multi-statement file at once.
        await client.query(text);
        await client.query("INSERT INTO _migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
      } catch (err) {
        console.error(`[migrate] error applying ${name}`);
        try {
          await client.query("ROLLBACK");
        } catch {
          // ROLLBACK fails when the connection died — keep the original error.
        }
        throw err;
      }
      console.log(`[migrate] applied ${name}`);
      count += 1;
    }
    for(const key of ["main","demo"]){
      const role="finpulse_"+key
      if(!(await client.query("select 1 from pg_roles where rolname=$1",[role])).rowCount)
        await client.query("create role "+role+" login password '"+password(key)+"'")
    }
    await client.query(`revoke create on schema public from public;
      revoke all on database finpulse_live from public;
      grant connect on database finpulse_live to finpulse_main,finpulse_demo;
      grant usage on schema public to finpulse_main,finpulse_demo;
      grant select,insert,update,delete on all tables in schema public to finpulse_main;
      grant usage,select on all sequences in schema public to finpulse_main;
      revoke insert,update,delete on _migrations from finpulse_main;
      revoke all on all tables in schema public from finpulse_demo;
      grant select on fp_news_banks,fp_premium,instruments,quotes,news_items,news_categories,news_classification_labels,bank_products,tariff_groups,product_links,product_observations,bank_reports,fp_report_checks,bank_report_imports,fp_banks,bank_aliases,bank_gross_assets,bank_exchange_registry,score_daily,bank_rate_daily,exchange_observations,bank_exchange,analytics_events,data_sources,ingest_runs,bank_rating_history to finpulse_demo;
      alter role finpulse_demo set default_transaction_read_only=on;
      alter database finpulse_live set timezone='Europe/Moscow'`)
    console.log(count ? `[migrate] done — ${count} migration(s) applied.` : "[migrate] up to date.");
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[migrate] failed:", err?.message || err);
  // pg errors carry the context needed to debug a bad SQL file.
  for (const key of ["code", "detail", "hint", "position", "where"]) {
    if (err?.[key] != null) console.error(`[migrate]   ${key}: ${err[key]}`);
  }
  process.exit(1);
});
