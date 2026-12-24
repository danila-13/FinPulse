import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
import { linkDirectory } from "../src/lib/finpulse/bank-batch.ts";
import { level, prioritizeOfficial } from "../src/lib/finpulse/evidence.ts";
const dir = ".local/expansion/",
  c = new pg.Client(localDatabase());
const hash = (x) => createHash("sha256").update(x).digest("hex");
const apply = process.argv.includes("--apply");
const batches = ["deposit", "savings", "loan", "mortgage"].map((k) =>
  JSON.parse(fs.readFileSync(dir + k + "-batch.json")),
);
const proof = Object.assign({}, ...batches.map((b) => b.proof));
const table = new Map(batches.flatMap((b) => b.products.map((p) => [p.sourceUrl, p])));
const checked = new Set();
await c.connect();
try {
  await c.query("begin isolation level repeatable read");
  await c.query("select id from data_sources where id='banki-products' for update");
  const tx = { query: async (...args) => (await c.query(...args)).rows };
  for (const kind of ["deposit", "savings", "loan", "mortgage"]) await linkDirectory(tx, kind);
  const products = await tx.query(
    `select p.product_key "productKey",p.bank_key "bankKey",p.product_name "productName",p.bank_name "bankName",p.kind,p.conditions,p.fetched_at "updated",p.source_url "sourceUrl",p.source_id "sourceId",b.license_status='Действующая' "activeBank",p.currency,p.rate_min::float8 "rateMin",p.rate_max::float8 "rateMax",p.term_days "termDays",p.term_days_max "termDaysMax",p.term_months "termMonths",p.term_months_max "termMonthsMax",p.min_amount::float8 "minAmount",p.max_amount::float8 "maxAmount",to_jsonb(l) links from bank_products p join fp_banks b using(bank_key) left join product_links l on p.bank_key=l.bank_key and p.kind=l.kind and p.product_name=l.name and l.checked>now()-interval '30 days' order by p.product_key`,
  );
  const changes = [];
  for (const p of products) {
    if (p.sourceId !== "banki-products") continue;
    const x = table.get(p.sourceUrl);
    if (
      !x ||
      ![
        "bankName",
        "productName",
        "kind",
        "rateMin",
        "rateMax",
        "termDays",
        "termDaysMax",
        "termMonths",
        "termMonthsMax",
        "minAmount",
        "maxAmount",
      ].every((k) => p[k] === x[k])
    )
      continue;
    const list = x.conditions.sourceList,
      meta = proof[list];
    if (!checked.has(list)) {
      assert.equal(hash(fs.readFileSync(dir + hash(list) + ".html")), meta.sha256);
      assert(Date.now() - Date.parse(meta.date) < 86400000);
      checked.add(list);
    }
    const add = {
      sourceList: list,
      structured: true,
      basis: x.conditions.basis,
      aprOnly: x.conditions.aprOnly,
      aprMin: x.conditions.aprMin,
    };
    Object.assign(p.conditions, JSON.parse(JSON.stringify(add)));
    changes.push([p.productKey, add]);
  }
  prioritizeOfficial(products);
  const plan = products.map((p) => [p.productKey, p.bankKey, level(p), hash(JSON.stringify(p))]);
  const path = dir + "trust-preview.json";
  console.log(
    "verified",
    changes.length,
    "of",
    products.length,
    "statuses",
    Object.entries(Object.groupBy(plan, (r) => r[2])).map(([k, v]) => [k, v.length]),
  );
  if (apply) {
    assert.deepEqual(JSON.parse(fs.readFileSync(path)), plan);
    for (const [key, add] of changes) {
      const r = await c.query(
        "update bank_products set conditions=conditions||$1::jsonb where product_key=$2 and source_id='banki-products'",
        [add, key],
      );
      assert.equal(r.rowCount, 1);
    }
    await c.query("commit");
  } else {
    fs.writeFileSync(path, JSON.stringify(plan));
    await c.query("rollback");
  }
} finally {
  await c.end();
}
