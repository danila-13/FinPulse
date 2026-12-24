import { priority, sites } from "./priority-final.mjs";
import { otp } from "./priority11.mjs";
import { accounts, deposits } from "./accounts-20261217.mjs";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
import { offers } from "./catalog-reviewed.mjs";
import { pathToFileURL } from "node:url";
const checked = "2026-12-16";
const hash = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32);
const domains = {
  77: "maritimebank.com",
  478: "bktb.ru",
  2289: "www.rsb.ru",
  2268: "mtsdengi.ru",
  524: "www.venets-bank.ru",
  2306: "absolutbank.ru",
  2707: "www.lockobank.ru",
  2440: "www.metallinvestbank.ru",
  1326: "alfabank.ru",
  1000: "pervyschet.ru",
  1481: "pervyschet.ru",
  436: "pervyschet.ru",
  1978: "pervyschet.ru",
  1343: "pervyschet.ru",
  2766: "pervyschet.ru",
  2312: "pervyschet.ru",
  3251: "www.psbank.ru",
  1810: "pervyschet.ru",
  3354: "rencredit.ru",
  2225: "www.centrinvest.ru",
  2252: "www.tenderbank.ru",
  3413: "www.rbabank.ru",
  963: "sovcombank.ru",
  429: "www.ubrr.ru",
};
export function variants(o) {
  for (const url of [o.url, o.terms].filter(Boolean)) {
    const u = new URL(url);
    assert(
      u.protocol === "https:" &&
        ((priority.includes(o) &&
          ((u.host === "www.atb.su" && o.reg === "1810") ||
            (o.indexed && u.host === new URL(o.url).host))) ||
          (o.url === "https://pervyschet.ru/vklady/nakopitelnyy-schet/" &&
            o.indexed &&
            o.savings &&
            u.href === o.url &&
            ["1581", "1067", "101", "3001", "354"].includes(o.reg)) ||
          (o.reg === "2766" && u.host === "www.otpbank.ru" && otp.includes(o)) ||
          u.host === domains[o.reg] ||
          (o.savings &&
            ((o.reg === "1000" && u.host === "www.vtb.ru") ||
              (o.asOf &&
                o.indexed &&
                ["3027", "3542", "2707"].includes(o.reg) &&
                u.host === "www.sravni.ru")))) &&
        u.pathname !== "/" &&
        !u.username &&
        !u.password,
    );
  }
  const kind = o.savings ? "savings" : "deposit",
    currency = o.currency ?? "RUB";
  const family = hash([
    o.reg,
    kind,
    currency,
    o.name,
    o.program ?? (o.tariffPage ? "published-terms" : o.url),
  ]);
  const rows = o.steps
    ? o.steps.map(([d, r, min, max]) => ({ d, r, hi: r, min, max }))
    : o.bands
      ? o.bands.flatMap(([d, end, r, hi = r]) =>
          [0, 1].map((level) => ({
            d,
            end,
            min: level ? 1400001 : 10000,
            max: level ? null : 1400000,
            r: r + level,
            hi: hi + level,
          })),
        )
      : (o.savings ? [[null, ...o.savings]] : (o.days ?? o.months)).map(([n, r, hi = r]) => ({
          d: o.days ? n : null,
          m: o.months ? n : null,
          min: o.min,
          max: o.max,
          r,
          hi,
        }));
  const seen = new Set();
  return rows.map((t) => {
    const key = hash(
      o.program
        ? [family, t.d, t.end, t.m, t.min, t.max, o.conditions.payment]
        : [family, t.d, t.end, t.m, t.min, t.max],
    );
    assert(
      !seen.has(key) &&
        t.hi >= t.r &&
        (Number.isFinite(t.r) || (kind === "savings" && t.r === null)) &&
        Number.isFinite(t.hi) &&
        t.r >= 0 &&
        (t.max == null || t.min <= t.max) &&
        (kind === "savings" || (t.d ?? t.m) > 0) &&
        (!t.end || t.d <= t.end),
    );
    seen.add(key);
    return {
      ...t,
      family,
      key,
      currency,
      kind,
      conditions: {
        ...o.conditions,
        catalogFamily: family,
        base: o.savings ? t.r : o.conditions.base,
        review: o.asOf
          ? "По данным агрегатора на " + o.asOf + ". Ставка требует проверки в банке."
          : o.secondary
            ? "Ставки по данным агрегатора. Сверьте условия с АТБ перед открытием."
            : o.indexed
              ? "Доступна индексированная версия. Сверьте условия на сайте банка."
              : o.bands && t.d === 30
                ? "Срок попал в две тарифные ступени. Ставка требует уточнения."
                : undefined,
        tariffPage: o.tariffPage,
        sourceDate: o.checked ?? checked,
      },
    };
  });
}
export async function importCatalog(db, apply = false) {
  try {
    await db.query("begin");
    await db.query("lock table bank_products in share row exclusive mode");
    await db.query(
      "insert into data_sources(id,name,kind,url) values ('bank-reviewed','Сверенные тарифы банков','manual',$1) on conflict do nothing",
      [offers[0].url],
    );
    let added = 0,
      verified = 0;
    const review = [];
    for (const o of [
      ...offers.filter((x) => x.reg !== "2766" || x.name !== "Горизонт"),
      ...accounts,
      ...deposits,
      ...otp,
      ...priority,
    ]) {
      const { rows: banks } = await db.query(
        "select bank_key,name from fp_banks where reg_number=$1 and license_status='Действующая'",
        [o.reg],
      );
      assert.equal(banks.length, 1);
      const [{ bank_key: bank, name }] = banks;
      const rows = variants(o),
        { kind, family, currency } = rows[0];
      const { rows: existing } = await db.query(
        `select product_key,conditions,min_amount,max_amount,term_days,term_days_max,term_months,rate_min,rate_max,source_url from bank_products where bank_key=$1 and kind=$2 and currency=$3 and regexp_replace(lower(product_name),'[^а-яёa-z0-9+]','','g')=regexp_replace(lower($4),'[^а-яёa-z0-9+]','','g')`,
        [bank, kind, currency, o.name],
      );
      if (o.program)
        for (let i = existing.length - 1; i >= 0; i--)
          if (
            existing[i].conditions.catalogFamily === family &&
            existing[i].conditions.payment !== o.conditions.payment
          )
            existing.splice(i, 1);
      if (existing.length && o === otp[0]) {
        if (existing.length !== rows.length) throw Error("Горизонт: состав изменился");
        for (const t of rows) {
          const e = existing.find((x) => x.term_days === t.d && +x.min_amount === t.min);
          assert(
            e &&
              +e.rate_min === t.r &&
              +e.rate_max === t.r &&
              Math.floor(+e.max_amount) === Math.floor(t.max),
          );
          if (e.source_url === o.url) continue;
          assert(e.source_url.startsWith("https://pervyschet.ru/vklady/") && e.conditions.review);
          await db.query(
            `update bank_products set source_url=$2, max_amount=$3, fetched_at=$4,conditions=$5::jsonb||jsonb_build_object('previous',jsonb_build_object('url',source_url,'received',fetched_at,'conditions',conditions,'max',max_amount)) where product_key=$1`,
            [
              e.product_key,
              o.url,
              t.max,
              o.received,
              { ...t.conditions, catalogFamily: e.conditions.catalogFamily },
            ],
          );
          verified++;
        }
        rows.length = 0;
      } else if (existing.length) {
        if (
          existing.length !== rows.length ||
          rows.some(
            (t) =>
              !existing.some(
                (e) =>
                  e.product_key === t.key &&
                  +e.min_amount === +(t.min ?? 0) &&
                  (e.max_amount == null ? t.max == null : +e.max_amount === t.max) &&
                  e.term_days === (t.d ?? null) &&
                  e.term_days_max === (t.end ?? null) &&
                  e.term_months === (t.m ?? null) &&
                  (e.rate_min == null ? null : +e.rate_min) === t.r &&
                  +e.rate_max === t.hi &&
                  e.source_url === o.url &&
                  e.conditions.catalogFamily === family &&
                  isDeepStrictEqual(e.conditions, JSON.parse(JSON.stringify(t.conditions))),
              ),
          )
        )
          review.push([name, o.name]);
        continue;
      }
      for (const t of rows) {
        await db.query(
          `insert into bank_products(bank_key,bank_name,product_name,kind,currency,source_url,product_key,source_id,rate,rate_min,rate_max,term_days,term_days_max,term_months,min_amount,max_amount,conditions,fetched_at)
 values($1,$2,$3,$4,$5,$6,$7,'bank-reviewed',coalesce($8::numeric,$9::numeric),$8,$9,$10,$11,$12,$13,$14,$15,$16::timestamptz)`,
          [
            bank,
            name,
            o.name,
            kind,
            currency,
            o.url,
            t.key,
            t.r,
            t.hi,
            t.d,
            t.end,
            t.m,
            t.min,
            t.max,
            t.conditions,
            o.received ?? (o.checked ? o.checked + "T03:18:24+03:00" : checked + "T22:29:00+03:00"),
          ],
        );
        added++;
      }
      if (!o.indexed)
        await db.query(
          "insert into product_links(bank_key,kind,name,official,application,terms,source,checked,branch_only) values($1,$2,$3,$4,$5,$6,$4,$7,$8) on conflict do nothing",
          [
            bank,
            kind,
            o.name,
            o.url,
            o.apply ? o.url : null,
            o.terms ?? o.url,
            o.checked ?? checked,
            !!o.branch,
          ],
        );
    }
    if (added || verified)
      for (const kind of ["deposit", "savings"]) await db.query("select fp_snapshot($1)", [kind]);
    for (const [reg, domain] of Object.entries(sites))
      await db.query("update fp_banks set site=$1 where reg_number=$2 and site is null", [
        "https://" + domain + "/",
        reg,
      ]);
    await db.query(apply ? "commit" : "rollback");
    console.log({ apply, added, verified, review });
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = new pg.Client({ connectionString: localDatabase() });
  await db.connect();
  try {
    await importCatalog(db, process.argv.includes("--apply"));
  } finally {
    await db.end();
  }
}
