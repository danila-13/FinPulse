// One-off review. Only the captured and manually read documents, never a rolling refresh.
import fs from "node:fs";
import pg from "pg";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { localDatabase } from "./local-db.mjs";
const base = ".local/expansion/";
const urls = JSON.parse(fs.readFileSync(base + "review-sites.json"));
const sha = (file) =>
  createHash("sha256")
    .update(fs.readFileSync(base + file))
    .digest("hex");
const c = new pg.Client(localDatabase());
await c.connect();
try {
  await c.query("begin");
  await c.query("select pg_advisory_xact_lock(8181,hashtext('score'))");
  const old = JSON.parse(fs.readFileSync(base + "before.json")).rows;
  let changes = 0;
  for (const [index, pin, n] of [
    [0, "86410d56b634007f", 15],
    [1, "6f1307c110f52fc9", 1],
    [5, "30042c0744901856", 13],
    [7, "c2c69584fd6a5882", 1],
    [8, "e4fcb89b189cad83", 1],
    [9, "677b7d9d9f2b02d7", 12],
    [10, "796684ff0110156f", 1],
    [11, "01624d3ee8e9cf78", 1],
    [12, "1541fdc4b8b866d4", 1],
    [15, "64bd4cca79c383ce", 1],
  ]) {
    const url = urls[index],
      file = "review" + index + ".html",
      digest = sha(file);
    assert(digest.startsWith(pin));
    const checked = fs.statSync(base + file).mtime.toISOString();
    assert(checked.startsWith("2026-12-24"));
    const verified = old.filter(
      (p) => p.url === url && p.level === "A" && p.name !== "Бархатная осень",
    );
    assert.equal(verified.length, n);
    for (const p of verified) {
      const q = await c.query(
        `update bank_products set fetched_at=$1,conditions=conditions||$2::jsonb where product_key=$3 and source_url=$4 and source_id in ('bank-reviewed','official-savings') and rate_min is not distinct from $5 and rate_max is not distinct from $6 and fetched_at=$7 and fetched_at<$1 returning product_key`,
        [
          checked,
          { sourceDate: "2026-12-24", documentHash: digest },
          p.key,
          url,
          ...p.rate,
          p.checked,
        ],
      );
      changes += q.rowCount;
    }
    await c.query("update product_links set checked=$1 where official=$2 and checked<$1", [
      checked,
      url,
    ]);
  }
  for (const [reg, url, balance, fee, benefits, digest] of [
    [
      "53",
      "https://abank.ru/premium",
      5000000,
      1000,
      ["обслуживание без очереди", "специальные тарифы на переводы"],
      "aa55408ddd40b2c5e6eec7cbae3d4ccfebc5144ae1f7ae492b54990e2ecb5b69",
    ],
    [
      "1329",
      "https://solidbank.ru/private_banking/",
      10000000,
      25000,
      ["бизнес-залы", "страхование", "трансфер", "консьерж"],
      "25cdbad8ecaf5f478244af3e2bc42d40aad81a95e7d924e23204b81150f99e5d",
    ],
  ]) {
    assert.equal(sha(reg + ".pdf"), digest);
    await c.query(
      "insert into fp_premium values($1,'2026-12-23',$2,$3) on conflict(reg_number) do nothing",
      [reg, url, { balance, fee, manager: true, benefits, digest }],
    );
  }
  for (const kind of ["deposit", "savings"]) await c.query("select fp_snapshot($1)", [kind]);
  await c.query("commit");
  console.log("rechecked", changes);
} finally {
  await c.end();
}
