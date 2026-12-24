import { localDatabase } from "./local-db.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { createHash } from "node:crypto";
import { replaceCategory } from "../src/lib/finpulse/bank-batch.ts";
import { extractStructuredProducts } from "../src/lib/finpulse/ingest.server.ts";
const hash = (x) => createHash("sha256").update(x).digest("hex");
const dir = ".local/expansion/";
const c = new pg.Client(localDatabase());
const apply = process.argv.includes("--apply");
await c.connect();
try {
  await c.query("begin");
  const tx = { query: async (...args) => (await c.query(...args)).rows };
  const sql = { transaction: (f) => f(tx) };
  for (const k of process.argv.includes("--supplement")
    ? ["deposit", "savings"]
    : ["deposit", "savings", "loan", "mortgage"]) {
    assert((await tx.query("select pg_try_advisory_xact_lock(8181,hashtext($1)) ok", [k]))[0].ok);
    const batch = JSON.parse(fs.readFileSync(dir + k + "-batch.json"));
    if (process.argv.includes("--supplement")) {
      const extra = JSON.parse(fs.readFileSync(dir + "supplement.json"));
      Object.assign(batch.proof, extra.proof);
      for (const p of extra.products)
        if (p.kind === k && !batch.products.some((x) => x.sourceUrl === p.sourceUrl))
          batch.products.push(p);
    }
    const cache = new Map();
    for (const p of batch.products) {
      const url = p.conditions.sourceList,
        proof = batch.proof[url];
      if (!cache.has(url)) {
        const file = dir + hash(url) + ".html",
          html = fs.readFileSync(file, "utf8");
        assert.equal(hash(html), proof.sha256);
        assert.equal(fs.statSync(file).mtime.toISOString(), proof.date);
        assert(
          Date.now() >= Date.parse(proof.date) && Date.now() - Date.parse(proof.date) < 86400000,
        );
        cache.set(url, extractStructuredProducts(html, k === "savings" ? "deposit" : k, url));
      }
      const parsed = cache
        .get(url)
        .find(
          (row) =>
            row.sourceUrl === p.sourceUrl &&
            row.bankName === p.bankName &&
            row.productName === p.productName &&
            row.kind === k,
        );
      assert(parsed);
      for (const key of [
        "termDays",
        "termDaysMax",
        "termMonths",
        "termMonthsMax",
        "minAmount",
        "maxAmount",
        "rateMin",
        "rateMax",
      ])
        if (p[key] != null || !key.startsWith("term")) assert.equal(parsed[key], p[key]);
      Object.assign(p, parsed);
      p.observedAt = proof.date;
    }
    const count = await replaceCategory(sql, k, batch.products);
    const repeat = await replaceCategory(sql, k, batch.products);
    console.log(k, count, "repeat", repeat);
    assert.equal(repeat.added + repeat.changed, 0);
  }
  const result = await tx.query(
    "select kind,count(*)::int n,count(distinct product_key)::int unique_keys from bank_products group by 1 order by 1",
  );
  console.log(result);
  assert(result.every((r) => r.n === r.unique_keys));
  await c.query(apply ? "commit" : "rollback");
} finally {
  await c.end();
}
