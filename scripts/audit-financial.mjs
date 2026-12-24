import pg from "pg";
import { readFileSync } from "node:fs";
import { localDatabase } from "./local-db.mjs";
import { pathToFileURL } from "node:url";
import { cbrScope, validReport } from "../src/lib/finpulse/score.ts";
const registry = new Map(
  JSON.parse(readFileSync("scripts/bank-registry.json")).banks.map((x) => [x.reg, x.ogrn]),
);
const disclosures = JSON.parse(readFileSync("scripts/bank-disclosures.json")).rows;
const pins = JSON.parse(readFileSync("scripts/cbr-archive-hashes.json"));
export function audit(r) {
  const issues = new Set(),
    m = r.metrics;
  if (!r.ogrn || registry.get(r.reg) !== r.ogrn) issues.add("Идентификатор банка");
  if (!validReport(r, Date.now()) || !/(03-31|06-30|09-30|12-31)$/.test(r.period))
    issues.add("Даты отчёта");
  if (
    m.assets != null &&
    m.equity != null &&
    m.liabilities != null &&
    Math.abs(m.assets - m.equity - m.liabilities) > 1
  )
    issues.add("Баланс");
  for (const [k, n] of Object.entries(m)) {
    if (
      !Number.isFinite(n) ||
      (n < 0 && !["equity", "openingEquity", "profit", "roa", "roe"].includes(k))
    )
      issues.add("Знак или значение " + k);
    const e = r.evidence[k];
    if (r.scope === "Группа Сбер · МСФО") {
      if (
        r.reg !== "1481" ||
        r.frequency !== "annual" ||
        !r.source.startsWith("https://www.sberbank.com/")
      )
        issues.add("МСФО Сбера");
      issues.add("Нет метаданных единиц по полям МСФО");
      continue;
    }
    if (
      !e ||
      e.period !== r.period ||
      !(Date.parse(e.received) >= Date.parse(r.period) && Date.parse(e.received) <= Date.now())
    ) {
      issues.add("Происхождение " + k);
      continue;
    }
    if (r.scope !== cbrScope) {
      if (
        !disclosures.some(
          (d) =>
            d.id === r.reg &&
            d.scope === r.scope &&
            d.period === r.period &&
            d.metrics[k] === n &&
            e.url === d.url &&
            e.unit === d.unit,
        )
      )
        issues.add("Архив " + k);
      continue;
    }
    const ratio = ["capitalRatio", "coreRatio", "tierOne", "instant", "current", "longTerm"];
    if (e.unit !== ([...ratio, "roa", "roe"].includes(k) ? "%" : "тыс. ₽"))
      issues.add("Единица " + k);
    const dt = new Date(Date.parse(r.period) + 86400000)
      .toISOString()
      .slice(0, 10)
      .replaceAll("-", "");
    const form = ratio.includes(k)
      ? "135"
      : k === "profit"
        ? "102"
        : k === "regCapital"
          ? "123"
          : ["overdue", "reserves"].includes(k)
            ? "101"
            : "806";
    const ym = r.period === "2023-12-31" ? "202501" : dt.slice(0, 6);
    const file = form === "806" ? "806-" + ym + "-" + r.reg + ".html" : form + "-" + dt + ".rar";
    const path =
      form === "806"
        ? "banking_sector/credit/coinfo/f806/1904/?dt=" + ym + "&regnum=" + r.reg
        : "vfs/credit/forms/" + file;
    if (
      r.frequency !== "quarter" ||
      e.url !== "https://www.cbr.ru/" + path ||
      !e.sha256 ||
      (pins[file] && e.sha256 !== pins[file])
    )
      issues.add("Источник " + k);
  }
  for (const [key, opening, end] of [
    ["roe", "openingEquity", "equity"],
    ["roa", "openingAssets", "assets"],
  ]) {
    if (m[key] == null || r.scope !== cbrScope) continue;
    const expected = (200 * m.profit) / (m[opening] + m[end]);
    if (!Number.isFinite(expected) || Math.abs(m[key] - expected) > 1e-6) issues.add(key);
  }
  if (m.tierOne != null && m.capitalRatio != null && m.tierOne > m.capitalRatio + 0.01)
    issues.add("Н1.2 выше Н1.0");
  if (m.coreRatio != null && m.tierOne != null && m.coreRatio > m.tierOne + 0.01)
    issues.add("Н1.1 выше Н1.2");
  return [...issues];
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const c = new pg.Client({ connectionString: localDatabase() });
  await c.connect();
  try {
    await c.query("begin isolation level repeatable read");
    const { rows } = await c.query(
      "select r.*,r.period_end::text period,r.received::text received,r.published::text published,b.reg_number reg,b.ogrn from bank_reports r join fp_banks b using(bank_key)",
    );
    const data = rows.map((r) => ({ ...r, issues: audit(r) }));
    const flagged = data.filter((x) => x.issues.length);
    console.log({
      banks: new Set(rows.map((r) => r.reg)).size,
      reports: rows.length,
      duplicates:
        rows.length -
        new Set(rows.map((r) => [r.reg, r.scope, r.period, r.frequency].join("|"))).size,
      flagged: flagged.length,
      issues: [...new Set(flagged.flatMap((r) => r.issues))],
    });
    if (process.argv.includes("--apply"))
      await c.query(
        `insert into fp_report_checks(bank_key,period_end,scope,frequency,issues)
 select bank_key,period::date,scope,frequency,issues from jsonb_to_recordset($1) as r(bank_key text,period text,scope text,frequency text,issues text[])
 on conflict(bank_key,period_end,scope,frequency) do update set issues=excluded.issues,checked_at=now()`,
        [
          JSON.stringify(
            data.map(({ bank_key, period, scope, frequency, issues }) => ({
              bank_key,
              period,
              scope,
              frequency,
              issues,
            })),
          ),
        ],
      );
    await c.query("commit");
  } finally {
    await c.end();
  }
}
