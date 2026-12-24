import { localDatabase } from "./local-db.mjs";
import { normalizeBank, translit } from "../src/lib/finpulse/bank-search.ts";
import pg from "pg";
import { load } from "cheerio";
import assert from "node:assert/strict";
const url = "https://www.cbr.ru/banking_sector/credit/FullCoList/";
const r = await fetch(url, { signal: AbortSignal.timeout(24000) });
assert(r.ok);
const $ = load(await r.text());
const date = $("title")
  .text()
  .match(/на (\d\d)\.(\d\d)\.(\d{4})/);
assert(date);
const day = [date[3], date[2], date[1]].join("-");
assert(Date.now() + 10800000 >= Date.parse(day) && Date.now() - Date.parse(day) < 31 * 86400000);
const records = $("tr")
  .toArray()
  .map((t) =>
    $(t)
      .find("td")
      .toArray()
      .map((c) => $(c).text().replace(/\s+/g, " ").trim()),
  )
  .filter((a) => a.length === 9 && !a[1] && /^\d+$/.test(a[2]));
const active = records.filter((a) => a[7] === "Действующая");
assert(active.length >= 250 && active.length === new Set(active.map((a) => a[2])).size);
const db = new pg.Client(localDatabase());
await db.connect();
let changes = 0;
try {
  await db.query("begin");
  const { rows: old } = await db.query(
    "select reg_number,ogrn,checked_on::text dt,registry_name,bank_key from fp_banks where reg_number is not null for update",
  );
  assert(old.every((o) => !o.dt || o.dt <= day));
  for (const [, , reg, ogrn, name, , , status] of records) {
    const prev = old.find((o) => o.reg_number === reg);
    if (!prev && status !== "Действующая") continue;
    if (prev?.ogrn && ogrn !== prev.ogrn) throw Error("Conflicting OGRN " + reg);
    if (status !== "Действующая") {
      if (["АНН", "ОТЗ"].includes(status))
        await db.query("update fp_banks set license_status=$2,checked_on=$3 where reg_number=$1", [
          reg,
          status,
          day,
        ]);
      continue;
    }
    assert(/^\d{13}$/.test(ogrn) && name);
    changes += (
      await db.query(
        "insert into fp_banks(bank_key,name,reg_number,ogrn,registry_name,brand,license_status,checked_on) values(md5('cbr:'||$1),$2,$1,$3,$2,$2,'Действующая',$4) on conflict(reg_number) do update set registry_name=$2,license_status='Действующая',checked_on=$4 where (fp_banks.registry_name,fp_banks.license_status,fp_banks.checked_on) is distinct from ($2,'Действующая',$4::date)",
        [reg, name, ogrn, day],
      )
    ).rowCount;
    for (const n of new Set([prev?.registry_name, name, translit(name)].filter(Boolean)))
      await db.query("insert into bank_aliases values($1,$2,$3) on conflict do nothing", [
        reg,
        n,
        normalizeBank(n),
      ]);
  }
  const n = (await db.query("select count(*) n from fp_banks where license_status='Действующая'"))
    .rows[0].n;
  assert.equal(+n, active.length);
  await db.query(process.argv.includes("--apply") ? "commit" : "rollback");
  console.log({ day, active: n, changes });
} finally {
  await db.end();
}
