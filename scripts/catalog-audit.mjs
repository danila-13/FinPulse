import { evidence, descriptions } from "../src/lib/finpulse/evidence.ts";
import pg from "pg";
import { writeFileSync } from "node:fs";
import { localDatabase } from "./local-db.mjs";
import { matches } from "../src/lib/finpulse/matching.ts";
const db = new pg.Client({ connectionString: localDatabase() });
await db.connect();
try {
  await db.query("begin isolation level repeatable read read only");
  const { rows } =
    await db.query(`select p.*,coalesce(p.conditions->>'catalogFamily',t.family_key,p.product_key) family,l.official,l.application from bank_products p
left join tariff_groups t using(bank_key,source_url,product_name,currency)
left join product_links l on l.bank_key=p.bank_key and l.kind=p.kind and l.name=p.product_name and l.checked>=current_date-30
where p.kind in ('deposit','savings')`);
  const { rows: banks } = await db.query(
    `with ranked as (select reg_number,row_number() over(order by million_rub desc,reg_number) pos from bank_gross_assets join fp_banks using(reg_number) where license_status='Действующая' and as_of=(select max(as_of) from bank_gross_assets)) select bank_key,name,reg_number,pos from fp_banks left join ranked using(reg_number) where license_status='Действующая' order by pos nulls last,name`,
  );
  const deposits = rows.filter((x) => x.kind === "deposit"),
    savings = rows.filter((x) => x.kind === "savings");
  const count = (a, fn = () => true, k = "family") => new Set(a.filter(fn).map((x) => x[k])).size;
  const coverage = banks.map((b) => [
    b.reg_number,
    b.name,
    b.pos,
    count(deposits, (x) => x.bank_key === b.bank_key),
    count(savings, (x) => x.bank_key === b.bank_key),
  ]);
  const labels = new Map();
  for (const x of rows) {
    const key = [
      x.bank_key,
      x.kind,
      x.currency,
      x.product_name.toLowerCase().replace(/[^а-яёa-z0-9+]/gi, ""),
    ].join("/");
    if (!labels.has(key)) labels.set(key, []);
    labels.get(key).push(x);
  }
  const review = [...labels.values()].filter((g) => count(g) > 1);
  const incomplete = (x) =>
    [
      x.rate_min,
      x.min_amount,
      x.max_amount,
      x.conditions?.topUp,
      x.conditions?.withdraw,
      x.conditions?.payment,
      ...(x.kind === "deposit"
        ? [x.term_days ?? x.term_months, x.conditions?.capitalization]
        : [x.conditions?.base, x.conditions?.basis]),
    ].includes(null) ||
    [
      x.conditions?.topUp,
      x.conditions?.withdraw,
      x.conditions?.payment,
      x.kind === "deposit" ? x.conditions?.capitalization : x.conditions?.basis,
    ].includes(undefined);
  const day = (x, d) =>
    matches(
      { termDays: x.term_days, termDaysMax: x.term_days_max, conditions: x.conditions },
      "d" + d,
      0,
    );
  const limits = (x, days, months, short = false) => {
    const d = x.term_days,
      m = x.term_months;
    if ((x.term_days_max > d || x.term_months_max > m) && !x.conditions?.continuous) return false;
    return d
      ? short
        ? d <= days
        : (x.term_days_max ?? d) >= days
      : m != null && (short ? m <= months : (x.term_months_max ?? m) >= months);
  };
  const {
    rows: [info],
  } = await db.query("select max(as_of)::text as day from bank_gross_assets");
  const { rows: other } = await db.query(
    "select bank_key from bank_products where kind not in ('deposit','savings')",
  );
  function status(r) {
    return evidence({
      kind: r.kind,
      conditions: r.conditions,
      updated: r.fetched_at.toISOString(),
      sourceId: r.source_id,
      sourceUrl: r.source_url,
      rateMin: r.rate_min == null ? null : +r.rate_min,
      rateMax: r.rate_max == null ? null : +r.rate_max,
      links: { official: r.official },
    });
  }
  const unique = (a) => count(a, () => true, "bank_key");
  const top = new Set(banks.slice(0, 50).map((b) => b.bank_key));
  function metrics(a) {
    const d = a.filter((x) => x.kind === "deposit"),
      s = a.filter((x) => x.kind === "savings"),
      ok = d.filter((x) => status(x) === "official").length;
    return [
      banks.length,
      unique([...a, ...other]),
      unique(d),
      unique(s),
      unique(a.filter((x) => top.has(x.bank_key))),
      unique(d.filter((x) => top.has(x.bank_key))),
      count(d),
      d.length,
      ok,
      d.length - ok,
      count(s),
      s.filter((x) => status(x) === "official").length,
      count(d, (x) => x.term_days && limits(x, 90, 0, true)),
      count(d, (x) => limits(x, 366, 13)),
      count(d, (x) => limits(x, 731, 25)),
      count(a, (x) => x.official),
      new Set(a.map((x) => x.official).filter(Boolean)).size,
      a.length - count(a, () => true, "product_key"),
      count(a, incomplete),
    ];
  }
  const before = metrics(rows.filter((x) => x.source_id !== "bank-reviewed")),
    resume = metrics(rows.filter((x) => x.conditions?.sourceDate !== "2026-12-17")),
    after = metrics(rows);
  const summary = [
    "Действующие банки",
    "Банки с продуктами всех категорий в совокупности",
    "Банки с вкладами",
    "Банки со счетами",
    "Топ-50 с вкладом или счётом",
    "Топ-50 с вкладом",
    "Вклады",
    "Тарифы",
    "Подтверждённые тарифы",
    "Прочие тарифы",
    "Счета",
    "Счета с подтверждённой базой",
    "До 90 дней включительно",
    "Более года",
    "Более двух лет",
    "Группы с официальной ссылкой",
    "Различные официальные URL",
    "Повторные ключи",
    "Группы с неполными полями",
  ]
    .map((n, i) => [n, before[i], resume[i], after[i]].join(" | "))
    .join("\n");
  console.log(summary);
  if (process.argv.includes("--write"))
    writeFileSync(
      "docs/TOP_50.md",
      [
        "# Покрытие каталога · 17.12.2026",
        "",
        "Рейтинг по активам [Эксперт РА](https://raexpert.ru/rankingtable/bank/monthly/nov2026/tab01/) за " +
          info.day +
          ". Последний доступный в базе срез. Декабрьский рейтинг не подтверждён. Учитываются действующие организации из справочника ЦБ. Место по активам не является оценкой устойчивости.",
        "",
        "Показатель | До этапа | При возобновлении | Сейчас",
        "---|---:|---:|---:",
        summary,
        "",
        "Срезы реконструированы по партиям импорта и оценены по единым правилам на дату аудита. До этапа исключены записи bank-reviewed, при возобновлении исключена партия 17 декабря. Покрытие учитывает все статусы. Для сроков без подтверждённой непрерывности промежуточные значения исключены. Годовые пороги для дней и месяцев применены отдельно. Официальные ссылки учитываются по продуктам, в том числе разделы тарифов, без главных страниц. Неполнота включает отсутствие верхнего лимита даже при неограниченной сумме.",
        "",
        "Место | Банк | № ЦБ | Вклады | Тарифы | Счета | Группы со ссылкой | Статусы тарифов и счетов",
        "---:|---|---:|---:|---:|---:|---:|---",
        ...banks.slice(0, 50).map((b) => {
          const a = rows.filter((x) => x.bank_key === b.bank_key),
            d = a.filter((x) => x.kind === "deposit");
          return [
            b.pos,
            b.name,
            b.reg_number,
            count(d),
            d.length,
            count(a, (x) => x.kind === "savings"),
            count(a, (x) => x.official),
            Object.entries(Object.groupBy(a, status))
              .map(([k, v]) => descriptions[k] + " × " + v.length)
              .join(", ") || "В каталоге нет",
          ].join(" | ");
        }),
        "",
        "## Точные сроки",
        "",
        "Дней | Все группы | Подтверждённые",
        "---:|---:|---:",
        ...[
          7, 14, 30, 31, 60, 61, 90, 91, 92, 120, 150, 180, 181, 182, 183, 270, 365, 366, 540, 730,
          1095,
        ].map((n) =>
          [
            n,
            count(deposits, (x) => day(x, n)),
            count(deposits, (x) => day(x, n) && status(x) === "official"),
          ].join(" | "),
        ),
        "",
      ].join("\n"),
    );
  console.log({
    active: banks.length,
    withoutDeposits: coverage.filter((b) => !b[3]).length,
    withoutBoth: coverage.filter((b) => !b[3] && !b[4]).length,
    top50: coverage.filter((b) => b[2] && +b[2] <= 50 && b[3]).length,
    products: count(deposits),
    variants: deposits.length,
    banks: count(deposits, () => true, "bank_key"),
    terms: deposits.filter((x) => x.term_days || x.term_months).length,
    rates: deposits.filter((x) => x.rate_min != null && x.rate_max != null).length,
    uncertainRange: deposits.filter((x) => !day(x, x.term_days) && !x.term_months).length,
    savings: count(savings),
    direct: count(rows, (x) => x.official && !x.conditions.tariffPage),
    application: count(rows, (x) => x.application),
    short: count(deposits, (x) => x.term_days && limits(x, 90, 0, true)),
    year: count(deposits, (x) => limits(x, 365, 12)),
    overTwo: count(deposits, (x) => limits(x, 731, 25)),
    incompleteGroups: count(rows, incomplete),
    incompleteRows: rows.filter(incomplete).length,
    duplicateKeys: rows.length - count(rows, () => true, "product_key"),
    review: review.length,
    days: Object.fromEntries(
      [30, 60, 90, 120, 180, 270, 365, 540, 730, 1095].map((d) => [
        d,
        count(deposits, (x) => day(x, d)),
      ]),
    ),
  });
  if (process.argv.includes("--write")) {
    writeFileSync(
      "docs/CATALOG_COVERAGE.md",
      "# Охват справочника · 17.12.2026\n\nНоль означает отсутствие в FinPulse. Место по последнему срезу активов.\n\n№ ЦБ | Банк | Место | Вклады | Счета\n---|---|---|---|---\n" +
        coverage.map((r) => r.join(" | ")).join("\n") +
        "\n\n## Требуют ручной сверки\n\n" +
        review
          .map(
            (g) =>
              "- " +
              g[0].bank_name +
              " · " +
              g[0].product_name +
              " · " +
              g.map((x) => x.product_key).join(", "),
          )
          .join("\n") +
        "\n",
    );
  }
} finally {
  await db.end();
}
