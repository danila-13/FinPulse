import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";

export function validate(data, now = Date.now()) {
  assert(data.verified === true && data.rightsConfirmed === true);
  const url = new URL(data.source);
  assert(
    url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.href === data.source,
  );
  assert(Array.isArray(data.rows) && data.rows.length);
  const seen = new Set();
  for (const row of data.rows) {
    const { reg, key, stars, published, received, resolved, hours, duplicate } = row;
    assert.deepEqual(Object.keys(row).sort(), [
      "duplicate",
      "hours",
      "key",
      "published",
      "received",
      "reg",
      "resolved",
      "stars",
    ]);
    assert(
      typeof reg === "string" &&
        /^\d{1,6}$/.test(reg) &&
        typeof key === "string" &&
        /^[\w-]{1,128}$/.test(key),
    );
    assert(!seen.has(reg + ":" + key));
    seen.add(reg + ":" + key);
    assert(Number.isInteger(stars) && stars >= 1 && stars <= 5);
    for (const t of [published, received])
      assert(typeof t === "string" && new Date(t).toISOString() === t);
    assert(published <= received && Date.parse(received) <= now);
    assert(typeof duplicate === "boolean" && (resolved === null || typeof resolved === "boolean"));
    assert(
      hours === null ||
        (Number.isFinite(hours) &&
          hours >= 0 &&
          hours * 3600000 <= Date.parse(received) - Date.parse(published)),
    );
  }
  return data;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { source, rows } = validate(JSON.parse(readFileSync(process.argv[2], "utf8")));
  const db = new pg.Client({ connectionString: localDatabase() });
  await db.connect();
  try {
    await db.query("begin");
    let inserted = 0;
    for (const r of rows) {
      const params = [
        r.reg,
        r.key,
        r.stars,
        r.published,
        r.received,
        source,
        r.resolved,
        r.hours,
        r.duplicate,
      ];
      const result = await db.query(
        `insert into bank_feedback(bank_key,external_key,stars,published,received,source,resolved,response_hours,duplicate)
 select bank_key,$2,$3,$4,$5,$6,$7,$8,$9 from fp_banks where reg_number=$1 on conflict do nothing`,
        params,
      );
      inserted += result.rowCount;
      if (!result.rowCount)
        assert.equal(
          (
            await db.query(
              `select 1 from bank_feedback join fp_banks using(bank_key)
 where reg_number=$1 and external_key=$2 and stars=$3 and published=$4 and received=$5 and source=$6 and resolved is not distinct from $7 and response_hours is not distinct from $8 and duplicate=$9`,
              params,
            )
          ).rowCount,
          1,
          "Unknown bank or conflicting review",
        );
    }
    const apply = process.argv.includes("--apply");
    await db.query(apply ? "commit" : "rollback");
    const dates = rows.map((r) => r.published).sort();
    console.log({
      apply,
      inserted,
      source,
      from: dates[0],
      to: dates.at(-1),
      receivedRows: rows.length,
    });
  } finally {
    await db.end();
  }
}
