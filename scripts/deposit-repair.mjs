import { depositRows } from "../src/lib/finpulse/deposit.ts";
import { localDatabase } from "./local-db.mjs";
import pg from "pg";
import { readFileSync } from "node:fs";
const rows = depositRows(readFileSync("banki-deposits-debug.html", "utf8"));
const c = new pg.Client({ connectionString: localDatabase() });
await c.connect();
await c.query("begin");
let total = 0,
  changed = 0,
  matched = 0;
for (const p of (
  await c.query(
    "select * from bank_products where kind='deposit' and source_id='banki-products' for update",
  )
).rows) {
  total++;
  const r = rows.get(p.features.split(" ").at(-1));
  if (!r?.term) {
    if (p.term_days) console.log(p.product_name);
    continue;
  }
  matched++;
  if (r.bank !== p.bank_name || r.name !== p.product_name || r.amount !== Number(p.min_amount))
    continue;
  if (p.term_days !== null) {
    if (
      p.term_days !== r.term.termDays ||
      p.term_months === null ||
      r.term.termDaysMax !== p.term_days
    )
      continue;
  } else if (r.min !== Number(p.rate_min) || r.max !== Number(p.rate_max)) continue;
  await c.query(
    "update bank_products set term_days=$1,term_days_max=$2,term_months=null,term_months_max=null where id=$3",
    [r.term.termDays, r.term.termDaysMax, p.id],
  );
  changed++;
}
console.log({ total, matched, changed });
await c.query(process.argv.includes("--apply") ? "commit" : "rollback");
await c.end();
