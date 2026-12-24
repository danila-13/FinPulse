import pg from "pg";
import { localDatabase } from "./local-db.mjs";
import { writeFileSync } from "node:fs";
import { evidence } from "../src/lib/finpulse/evidence.ts";
import { pathToFileURL } from "node:url";
export async function top30(db) {
  try {
    await db.query("begin isolation level repeatable read read only");
    const { rows: banks } = await db.query(
      `with ranked as (select row_number() over(order by million_rub desc,reg_number::int) pos,b.*,a.million_rub,a.source,a.as_of::text dt from bank_gross_assets a join fp_banks b using(reg_number) where as_of=(select max(as_of) from bank_gross_assets) and license_status='Действующая') select * from ranked where pos<=30 or reg_number='1810' order by pos`,
    );
    if (banks.length < 30 || !banks.some((b) => b.reg_number === "1810"))
      throw Error("Неполный срез");
    const { rows: products } = await db.query(
      `select p.*,coalesce(p.conditions->>'catalogFamily',t.family_key,p.product_key) family,l.official from bank_products p left join tariff_groups t using(bank_key,source_url,product_name,currency) left join product_links l on l.bank_key=p.bank_key and l.kind=p.kind and l.name=p.product_name and l.checked>=current_date-30 where (p.conditions->>'validUntil' is null or (p.conditions->>'validUntil')::date>=current_date)`,
    );
    const { rows: fx } = await db.query(
      `select case when source_id like 'gpb-online%' then '354' else i.reg_number end reg,details->>'mode' mode,received_at between now()-interval '1 hour' and now() fresh from bank_exchange e left join bank_exchange_identity i on i.source_key=split_part(e.source_id,':',2) and i.expected_name=e.bank`,
    );
    const { rows: reports } = await db.query(
      `select distinct on (r.bank_key) r.bank_key,r.period_end::text dt,r.metrics,(select financial from bank_rating_history h where h.bank_key=r.bank_key and h.period_end=r.period_end and methodology='4.0' order by calculated_on desc limit 1) f from bank_reports r where scope='РСБУ · банк · ЦБ РФ' order by r.bank_key,r.period_end desc`,
    );
    const summary = {
      banks: banks.length,
      deposit: 0,
      confirmed: 0,
      savings: 0,
      loan: 0,
      mortgage: 0,
      reports: 0,
      f: 0,
      cash: 0,
      cashless: 0,
      fresh: 0,
      full: 0,
    };
    const lines = banks.map((b) => {
      const a = products.filter((x) => x.bank_key === b.bank_key);
      const status = (x) =>
        ({ official: "Б", aggregator: "А", review: "П", conflict: "К", stale: "У" })[
          evidence({
            kind: x.kind,
            sourceId: x.source_id,
            conditions: x.conditions,
            updated: x.fetched_at.toISOString(),
            rateMin: x.rate_min == null ? null : +x.rate_min,
            rateMax: x.rate_max == null ? null : +x.rate_max,
            sourceUrl: x.source_url,
            links: { official: x.official },
          })
        ];
      function cat(k) {
        const items = a.filter((x) => x.kind === k),
          n = new Set(items.map((x) => x.family)).size;
        summary[k] += n;
        if (k === "deposit") summary.confirmed += items.filter((x) => status(x) === "Б").length;
        return n
          ? n +
              " · " +
              Object.entries(Object.groupBy(items, status))
                .map(([s, v]) => s + v.length)
                .join(" ")
          : "?";
      }
      function exchange(k) {
        const q = fx.filter((x) => x.reg === b.reg_number && x.mode === k);
        if (q.length) summary[k]++;
        summary.fresh += q.filter((x) => x.fresh).length;
        return q.length ? q.filter((x) => x.fresh).length + "/" + q.length : "?";
      }
      const r = reports.find((x) => x.bank_key === b.bank_key);
      if (r) summary.reports++;
      if (r?.f != null) summary.f++;
      const fields = [
        "assets",
        "equity",
        "profit",
        "capitalRatio",
        "current",
        "regCapital",
        "roa",
        "roe",
      ];
      const n = fields.filter((k) => r?.metrics[k] != null).length;
      if (n === fields.length) summary.full++;
      return [
        b.pos,
        b.name,
        b.reg_number,
        b.million_rub,
        b.license_status,
        b.site || "?",
        ...["deposit", "savings", "loan", "mortgage"].map(cat),
        exchange("cash"),
        exchange("cashless"),
        r?.dt ?? "?",
        n + "/8",
        r?.f ?? "—",
        new Set(a.map((x) => x.official).filter(Boolean)).size,
        a
          .map((x) => x.fetched_at.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" }))
          .sort()
          .at(-1) ?? "—",
      ].join(" | ");
    });
    const extra = (
      await db.query(
        "select bank_key,reg_number,name,brand,site,license_status from fp_banks where reg_number='3251'",
      )
    ).rows[0];
    const psb = products.filter((p) => p.bank_key === extra?.bank_key);
    const psbDetails =
      extra && !banks.some((b) => b.reg_number === extra.reg_number)
        ? [
            "",
            "## Отдельная проверка ПСБ",
            "",
            "ПСБ, рег. № 3251, лицензия «" +
              extra.license_status +
              "». Место без опубликованных активов не назначается. В каталоге " +
              psb.length +
              " тарифов, в том числе " +
              psb.filter((p) => p.kind === "deposit").length +
              " вкладов, " +
              psb.filter((p) => p.kind === "savings").length +
              " счетов, " +
              psb.filter((p) => p.kind === "loan").length +
              " кредитов и " +
              psb.filter((p) => p.kind === "mortgage").length +
              " ипотечных программ. Подтверждено по критерию банка " +
              psb.filter(
                (p) =>
                  evidence({
                    kind: p.kind,
                    conditions: p.conditions,
                    sourceId: p.source_id,
                    sourceUrl: p.source_url,
                    updated: p.fetched_at.toISOString(),
                    rateMin: p.rate_min == null ? null : +p.rate_min,
                    links: { official: p.official },
                  }) === "official",
              ).length +
              ". Прямых ссылок " +
              new Set(psb.map((p) => p.official).filter(Boolean)).size +
              ".",
          ]
        : [];
    console.log(summary);
    writeFileSync(
      "docs/TOP_30.md",
      [
        "# Приоритетная группа · " +
          new Date().toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" }),
        "",
        "[Активы, млн ₽](" +
          banks[0].source +
          ") на " +
          banks[0].dt +
          ". Сайты дополнены ссылками банков. Статус по локальному [справочнику ЦБ](https://www.cbr.ru/banking_sector/credit/). Пропуск сайта означает отсутствие сведений в справочнике.",
        "",
        "В продуктовых столбцах сначала число семейств, затем количество вариантов по статусу. Б — банк, А — агрегатор, П — проверка, У — устарело, К — конфликт, ? — нет сведений. Для заключений «не предлагает», «источник недоступен» и «прекращено» нужна отдельная проверка. Валюта указана в строках котировок за последний час / всего. Ссылки — разные URL в product_links. Дата продуктов — последняя загрузка, не гарантия актуальности всего ряда. Полнота — активы, бухгалтерский капитал, прибыль, достаточность, текущая ликвидность, регуляторный капитал, ROA и ROE на последнюю дату РСБУ отдельного банка.",
        "",
        "№ | Банк | ЦБ | Активы | Лицензия | Сайт | Вклады | Счета | Кредит | Ипотека | Нал. | Онлайн | РСБУ | Полнота | Score | Ссылки | Продукты",
        Array(17).fill("---").join("|"),
        ...lines,
        ...psbDetails,
        "",
      ].join("\n"),
    );
  } finally {
    await db.query("rollback");
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = new pg.Client({ connectionString: localDatabase() });
  await db.connect();
  try {
    await top30(db);
  } finally {
    await db.end();
  }
}
