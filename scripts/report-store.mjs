import assert from "node:assert/strict";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
export function mergeMetrics(old, row, approve) {
  const metrics = { ...old.metrics },
    evidence = { ...old.evidence };
  let changed = false;
  for (const [key, value] of Object.entries(row.metrics)) {
    const proof = row.proof[key];
    assert(
      Number.isFinite(value) &&
        proof.period === row.period &&
        (row.scope
          ? ["www.trust.ru", "v.icbc.com.cn", "cbr.ru", "cdn.financemarker.ru"].includes(
              new URL(proof.url).hostname,
            ) && proof.url.startsWith("https://")
          : proof.url.startsWith("https://www.cbr.ru/")) &&
        /^[a-f0-9]{64}$/.test(proof.sha256),
    );
    if (metrics[key] === value) continue;
    if (metrics[key] != null) {
      assert(approve, "Conflicting value " + row.id + " " + row.period + " " + key);
      assert(Date.parse(proof.received) > Date.parse(evidence[key].received), "Older revision");
    }
    metrics[key] = value;
    evidence[key] = proof;
    changed = true;
  }
  return { metrics, evidence, changed };
}
export async function runImport(collect, registry, reports, files, apply, approve) {
  const db = new pg.Client({ connectionString: localDatabase() });
  await db.connect();
  let run;
  try {
    if (apply)
      run = (
        await db.query("insert into bank_report_imports(status) values('running') returning run_id")
      ).rows[0].run_id;
    collect();
    await db.query("begin");
    await db.query("select pg_advisory_xact_lock(801501)");
    const banks = await db.query(
      "select bank_key,reg_number,ogrn from fp_banks where license_status='Действующая'",
    );
    const keys = new Map(
      banks.rows
        .filter((x) => registry.get(x.reg_number) === x.ogrn)
        .map((x) => [x.reg_number, x.bank_key]),
    );
    assert.equal(keys.size, registry.size);
    const defaultScope = "РСБУ · банк · ЦБ РФ";
    const current = await db.query(
      "select bank_key,period_end::text as day,metrics,evidence,scope from bank_reports where frequency='quarter' for update",
    );
    const existing = new Map(current.rows.map((r) => [r.bank_key + r.day + r.scope, r]));
    const seen = new Set();
    let added = 0,
      revised = 0,
      skipped = 0;
    for (const r of reports) {
      const scope = r.scope ?? defaultScope;
      const key = keys.get(r.id),
        id = key + r.period + scope;
      assert(key && !seen.has(id) && Date.parse(r.period) < Date.now());
      seen.add(id);
      const prev = existing.get(id);
      const { metrics, evidence, changed } = mergeMetrics(prev ?? {}, r, approve);
      if (!changed) {
        skipped++;
        continue;
      }
      const proof = Object.values(evidence);
      const params = [
        key,
        r.period,
        scope,
        metrics,
        evidence,
        proof[0].url,
        proof
          .map((x) => x.received)
          .sort()
          .at(-1),
      ];
      if (!prev) {
        await db.query(
          "insert into bank_reports(bank_key,period_end,scope,frequency,metrics,evidence,source,received) values($1,$2,$3,'quarter',$4,$5,$6,$7)",
          params,
        );
        added++;
      } else {
        if (run)
          await db.query(
            "insert into bank_report_versions select $4,bank_key,period_end,scope,frequency,to_jsonb(r) from bank_reports r where bank_key=$1 and period_end=$2 and scope=$3 and frequency='quarter'",
            [key, r.period, scope, run],
          );
        await db.query(
          "update bank_reports set metrics=$4,evidence=$5,source=$6,received=$7 where bank_key=$1 and period_end=$2 and scope=$3 and frequency='quarter'",
          params,
        );
        revised++;
      }
    }
    if (run)
      await db.query(
        "update bank_report_imports set finished_at=now(),status='complete',files=$2,added=$3,revised=$4,skipped=$5 where run_id=$1",
        [run, files, added, revised, skipped],
      );
    await db.query(apply ? "commit" : "rollback");
    console.log({ apply, added, revised, skipped });
  } catch (e) {
    await db.query("rollback");
    if (run)
      await db.query(
        "update bank_report_imports set status='failed',finished_at=now(),error_code=$2 where run_id=$1",
        [run, String(e.code ?? e.name)],
      );
    throw e;
  } finally {
    await db.end();
  }
}
