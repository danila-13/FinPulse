import fs from "node:fs";
import pg from "pg";
import { createHash } from "node:crypto";
import { localDatabase } from "./local-db.mjs";
const c = new pg.Client(localDatabase());
await c.connect();
try {
  if (!(await c.query("select pg_try_advisory_lock(8181,hashtext('reports')) ok")).rows[0].ok)
    throw Error("reports busy");
  const ids = new Set(
    JSON.parse(fs.readFileSync("scripts/bank-registry.json")).banks.map((b) => b.reg),
  );
  const rows = (
    await c.query(
      process.argv.includes("--all")
        ? "select reg_number id from fp_banks where license_status='Действующая' order by reg_number"
        : `select b.reg_number id from fp_banks b join bank_reports r using(bank_key) left join bank_gross_assets a on a.reg_number=b.reg_number and a.as_of=(select max(as_of) from bank_gross_assets)
 where r.scope like '%ЦБ%' and b.license_status='Действующая' and period_end>='2025-09-30'
 group by b.reg_number having count(metrics->'regCapital')=5 and count(metrics->'instant')filter(where period_end>'2025-09-30')=4 order by max(a.million_rub) desc nulls last`,
    )
  ).rows;
  const result = {};
  for (const { id } of rows) {
    if (!ids.has(id)) continue;
    const ym = process.argv.includes("--latest") ? "202610" : "202607";
    const file = ".local/cbr/806-" + ym + "-" + id + ".html";
    if (fs.existsSync(file)) continue;
    await new Promise((r) => setTimeout(r, 900));
    try {
      const res = await fetch(
        "https://www.cbr.ru/banking_sector/credit/coinfo/f806/1904/?dt=" + ym + "&regnum=" + id,
        {
          signal: AbortSignal.timeout(8500),
          headers: { "User-Agent": "FinPulse/1.0 academic-research aggregator" },
        },
      );
      if ([403, 429].includes(res.status)) {
        result[id] = "stop " + res.status;
        break;
      }
      if (!res.ok) throw Error("HTTP " + res.status);
      const html = await res.text();
      if (
        !html.includes("публикуемая форма) на 1." + ym.slice(4) + "." + ym.slice(0, 4)) ||
        !html.includes("Данные за отчетный период, тыс. руб") ||
        html.match(
          /Регистрационный номер \(порядковый номер\)<\/div>\s*<div[^>]*>(\d+)<\/div>/,
        )?.[1] !== id
      )
        throw Error("no matching statement");
      fs.writeFileSync(file + ".sha256", createHash("sha256").update(html).digest("hex"));
      fs.writeFileSync(file, html, { flag: "wx" });
      result[id] = "cached";
    } catch (e) {
      result[id] = e.cause?.code || e.message;
    }
    if (
      Object.values(result).slice(-6).length === 6 &&
      Object.values(result)
        .slice(-6)
        .every((x) => /timeout|TIMEOUT|CERT/i.test(x))
    )
      break;
  }
  fs.writeFileSync(
    ".local/expansion/balances" +
      (process.argv.includes("--all")
        ? "-all"
        : process.argv.includes("--latest")
          ? "-latest"
          : "") +
      ".json",
    JSON.stringify(result),
  );
  console.log(
    Object.entries(Object.groupBy(Object.values(result), (x) => x)).map(([k, v]) => [k, v.length]),
  );
} finally {
  await c.end();
}
