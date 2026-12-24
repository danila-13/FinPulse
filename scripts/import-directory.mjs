import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
import { normalizeBank, translit } from "../src/lib/finpulse/bank-search.ts";
const { checked, banks, systemDate, system, gross } = JSON.parse(
  readFileSync("scripts/bank-registry.json"),
);
const details = JSON.parse(readFileSync("scripts/bank-details.json"));
const ids = new Set(banks.map((b) => b.reg));
assert.equal(ids.size, 301);
assert.equal(banks.length, ids.size);
assert.equal(new Set(banks.map((b) => b.ogrn)).size, ids.size);
assert(system.length === 12 && system.every((id) => ids.has(id)));
const links = {
  2846: ["053f0f1a902f2c4f237708fd7910f791", "Самолет Банк"],
  3245: ["e30c7acebd8fdafb781a77ad5711ac7d", "Финкорп Банк"],
};
const fx = {
  196721: ["2860", "Агророс Банк"],
  36119: ["2590", "Ак Барс Банк"],
  325: ["1326", "Альфа-Банк"],
  12092: ["2929", "ББР Банк"],
  192884: ["708", "Банк Казани"],
  "gpb-online": ["354", "Газпромбанк"],
  193364: ["438", "КАМКОМБАНК"],
  6055: ["2268", "МТС Банк"],
  193292: ["902", "Норвик Банк"],
  5306: ["3251", "ПСБ"],
  192890: ["1067", "Реалист Банк"],
  14480: ["2807", "Трансстройбанк"],
  2631: ["2998", "Экспобанк"],
};
const sources = {
  "2026-11-01": "https://raexpert.ru/rankingtable/bank/monthly/nov2026/tab01/",
  "2026-10-01": "https://raexpert.ru/rankingtable/bank/monthly/oct2026/tab01/",
};
const db = new pg.Client({ connectionString: localDatabase() });
await db.connect();
try {
  await db.query("begin");
  const old = (await db.query("select bank_key,name,reg_number,ogrn,inn from fp_banks for update"))
    .rows;
  let added = 0,
    aliases = 0,
    assets = 0;
  for (const b of banks) {
    assert.equal(b.type, "Банк");
    assert.equal(b.status, "Действующая");
    const { reg, ogrn, name } = b;
    assert(
      /^\d+$/.test(reg) &&
        /^\d{13}$/.test(ogrn) &&
        (BigInt(ogrn.slice(0, 12)) % 11n) % 10n === BigInt(ogrn.at(-1)),
      reg,
    );
    const info = details[ogrn] ?? {};
    if (info.inn) {
      const checksum =
        ([2, 4, 10, 3, 5, 9, 4, 6, 8].reduce((s, w, i) => s + w * Number(info.inn[i]), 0) % 11) %
        10;
      assert.equal(checksum, Number(info.inn[9]), reg);
    }
    if (info.site) assert(["http:", "https:"].includes(new URL(info.site).protocol));

    const found = old.filter(
      (x) =>
        x.reg_number === reg ||
        x.ogrn === ogrn ||
        (info.inn && x.inn === info.inn) ||
        x.bank_key === links[reg]?.[0],
    );
    assert(found.length <= 1, reg);
    const prev = found[0];
    if (prev) {
      assert(!prev.reg_number || prev.reg_number === reg);
      assert(!prev.ogrn || prev.ogrn === ogrn);
      assert(!prev.inn || !info.inn || prev.inn === info.inn);
      if (!prev.reg_number) assert.equal(prev.name, links[reg]?.[1]);
    } else added++;
    const brand = b.aliases?.[0] ?? prev?.name ?? name;
    const succession =
      reg === "1978"
        ? {
            label: "01.08.2026 присоединён Дальневосточный банк № 843",
            url: "https://www.cbr.ru/registries/nps/reestr/info-12082026/",
          }
        : null;
    const res = await db.query(
      `insert into fp_banks(bank_key,name,reg_number,ogrn,registry_name,brand,legal_name,inn,site,license_status,checked_on,systemic_on,succession)
 values(coalesce($1,md5('cbr:'||$2)), $3,$2,$4,$5,$6,$7,$8,$9,'Действующая',$10,$11,$12)
 on conflict(bank_key) do update set reg_number=excluded.reg_number,ogrn=excluded.ogrn,registry_name=excluded.registry_name,brand=excluded.brand,
 legal_name=coalesce(excluded.legal_name,fp_banks.legal_name),inn=coalesce(excluded.inn,fp_banks.inn),site=coalesce(excluded.site,fp_banks.site),license_status=excluded.license_status,checked_on=excluded.checked_on,systemic_on=excluded.systemic_on,succession=excluded.succession
 where fp_banks.checked_on is null or fp_banks.checked_on<=excluded.checked_on`,
      [
        prev?.bank_key,
        reg,
        brand,
        ogrn,
        name,
        brand,
        info.legal,
        info.inn,
        info.site,
        checked,
        system.includes(reg) ? systemDate : null,
        succession,
      ],
    );
    assert.equal(res.rowCount, 1);
    const names = new Set(
      [name, info.legal, brand, prev?.name, info.eng, ...(b.aliases ?? [])].filter(Boolean),
    );
    names.add(translit(brand));
    for (const alias of names) {
      if (!normalizeBank(alias)) continue;
      aliases += (
        await db.query("insert into bank_aliases values($1,$2,$3) on conflict do nothing", [
          reg,
          alias,
          normalizeBank(alias),
        ])
      ).rowCount;
    }
  }
  for (const [date, series] of Object.entries(gross)) {
    assert(sources[date]);
    for (const [reg, value] of Object.entries(series)) {
      assert(ids.has(reg) && Number.isSafeInteger(value) && value > 0, reg);
      const result = await db.query(
        "insert into bank_gross_assets values($1,$2,$3,$4) on conflict do nothing",
        [reg, date, value, sources[date]],
      );
      if (!result.rowCount)
        assert.equal(
          (
            await db.query(
              "select 1 from bank_gross_assets where reg_number=$1 and as_of=$2 and million_rub=$3 and source=$4",
              [reg, date, value, sources[date]],
            )
          ).rowCount,
          1,
        );
      assets += result.rowCount;
    }
  }
  for (const [key, [reg, name]] of Object.entries(fx))
    await db.query("insert into bank_exchange_identity values($1,$2,$3) on conflict do nothing", [
      key,
      reg,
      name,
    ]);
  const {
    rows: [audit],
  } = await db.query(
    `select count(*) active,count(distinct ogrn) orgs,count(inn) inn,count(site) sites,count(systemic_on) systemic,
(select count(*) from bank_aliases) aliases,(select count(*) from bank_exchange_registry where reg_number is not null) fx,
(select count(*) from bank_reports join fp_banks using(bank_key) where checked_on=$1) reports from fp_banks where checked_on=$1`,
    [checked],
  );
  assert.equal(+audit.active, banks.length);
  assert.equal(+audit.reports, +(await db.query("select count(*) n from bank_reports")).rows[0].n);
  const apply = process.argv.includes("--apply");
  await db.query(apply ? "commit" : "rollback");
  console.log({ apply, added, aliases, assets, audit });
} finally {
  await db.end();
}
