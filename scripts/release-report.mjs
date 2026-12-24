import pg from "pg";
import { localDatabase } from "./local-db.mjs";
import { variants, compareCash } from "../src/lib/finpulse/cash.ts";
import { benefit } from "../src/lib/finpulse/score.ts";
import { income } from "../src/lib/finpulse/matching.ts";
const c = new pg.Client({ connectionString: localDatabase() });
await c.connect();
try {
  await c.query("begin isolation level repeatable read read only");
  const rows = async (sql) => (await c.query(sql)).rows;
  const products = (
    await rows(
      "select b.*,coalesce(t.family_key,b.product_key) as family from bank_products b left join tariff_groups t using(source_url,bank_key,currency,product_name) where conditions->>'validUntil' is null or (conditions->>'validUntil')::date>=current_date",
    )
  ).map((p) =>
    Object.fromEntries(
      Object.entries(p).map(([k, v]) => [
        k.replace(/_(.)/g, (_, x) => x.toUpperCase()),
        v != null && /^(rate|min_amount|max_amount|term_)/.test(k) ? Number(v) : v,
      ]),
    ),
  );
  const count = (a, k = "family") => new Set(a.map((x) => x[k])).size;
  const deposits = products.filter((p) => p.kind === "deposit");
  const exact = deposits.filter((p) => p.termDays > 0 && p.termDays === p.termDaysMax);
  console.log({
    banks: count(products, "bankKey"),
    depositBanks: count(deposits, "bankKey"),
    raw: deposits.length,
    tariffs: count(deposits, "productKey"),
    unique: count(deposits),
    ...Object.fromEntries(
      [30, 60, 90, 180, 365, 730].map((d) => [
        "d" + d,
        count(exact.filter((p) => p.termDays === d)),
      ]),
    ),
    long: count(exact.filter((p) => p.termDays > 365)),
    threePlus: count(exact.filter((p) => p.termDays >= 1095)),
    ...Object.fromEntries(
      ["savings", "loan", "mortgage"].map((k) => [k, count(products.filter((p) => p.kind === k))]),
    ),
    scored: count(products.filter((p) => benefit(p, products).total != null)),
    calc91: count(deposits.filter((p) => income(p, "d91", 100000) != null)),
  });
  console.log(
    await rows(
      "select (select count(distinct bank_key) from bank_rating_history where financial is not null and methodology='2.1-cbr' and calculated_on=current_date) f,(select count(distinct bank_key) from bank_rating_history where loyalty is not null and calculated_on=current_date) n,(select count(distinct product_key) from score_daily where day=current_date and methodology='2.1-cbr' and fps is not null) fps,count(distinct bank_key) reports,count(distinct bank_key) filter(where metrics?'equity') equity,count(distinct bank_key) filter(where metrics?'profit') profit,(select count(*) from bank_feedback) feedback from bank_reports",
    ),
  );
  console.log(
    await rows(
      "select count(*) links,count(application) applications from product_links l join bank_products b on l.bank_key=b.bank_key and l.kind=b.kind and b.product_name=l.name where checked>now()-interval '30 days'",
    ),
  );
  const fx = (
    await rows(
      'select bank,code,buy::float8,sell::float8,fee_pct::float8 as "feePct",source_id as source,received_at as "receivedAt",details from bank_exchange',
    )
  ).map((x) => ({ ...x, ...x.details }));
  const expanded = fx.flatMap(variants);
  console.log({
    banks: count(fx, "bank"),
    rows: fx.length,
    cities: count(
      fx.filter((x) => x.region),
      "region",
    ),
    cash: expanded.filter((x) => x.mode === "cash").length,
    online: expanded.filter((x) => x.mode === "cashless").length,
    fees: expanded.filter((x) => x.feePct != null && !x.restricted).length,
    ...Object.fromEntries(
      ["old", "new", "any", "unknown"].map((k) => [
        k,
        expanded.filter((x) => x.mode === "cash" && x.code === "USD" && x.buySeries === k).length,
      ]),
    ),
  });
  for (const code of ["USD", "EUR", "CNY"]) {
    const options = { mode: "cash", series: "any" };
    console.log(
      code,
      fx.filter((x) => x.mode === "cash" && x.code === code).length,
      "banks for 1000",
      compareCash(fx, code, "RUB", 1000, Date.now(), options).ranked.length,
    );
  }
} finally {
  await c.end();
}
