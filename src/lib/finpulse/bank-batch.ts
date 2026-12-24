import type { Conditions } from "./types";
import type { Sql } from "../db";
export type ScrapedProduct = {
  observedAt?: string;
  calendarTiers?: { months: number; rate: number }[];
  bankName: string;
  productName: string;
  kind: "deposit" | "savings" | "loan" | "mortgage";
  rate: number;
  rateMin: number | null;
  rateMax: number | null;
  sourceUrl: string;
  termMonths: number | null;
  termMonthsMax: number | null;
  termDays: number | null;
  termDaysMax: number | null;
  minAmount: number | null;
  maxAmount: number | null;
  features: string;
  conditions?: Conditions;
};

// Reviewed labels for Banki.ru only. Preserve original offer IDs and snapshots.
const directoryLabels = {
  "Цифра банк": "1143",
  "Кетовский Коммерческий Банк": "842",
  "ДенизБанк Москва": "3330",
  "СИНКО-БАНК": "2838",
  Тольяттихимбанк: "2507",
  "ОТП Банк": "2766",
  "Ланта-Банк": "1920",
  "БКС Банк": "101",
  "АКБ «БЭНК ОФ ЧАЙНА»": "2309",
  "ГУТА-БАНК": "256",
  Углеметбанк: "2997",
  "Банк ФИНАМ": "2799",
  "Зираат Банк": "2559",
  Авангард: "2879",
  "СПБ Банк": "435",
  "Банк «Ермак»": "1809",
  "Банк «Пойдём!»": "2534",
  "Банк «СЕРВИС РЕЗЕРВ»": "2034",
  "НС Банк": "3124",
  "Банк Казани": "708",
  Газтрансбанк: "665",
  "Агророс Банк": "2860",
  ЕВРОАЛЬЯНС: "1781",
  АКИБАНК: "2587",
  Экспобанк: "2998",
  СЕВЕРГАЗБАНК: "2816",
  ТАТСОЦБАНК: "480",
  "ТелеПорт Банк": "1052",
  Русьуниверсалбанк: "3293",
  Внешфинбанк: "3173",
  "Вайлдберриз Банк": "841",
  "МБ РУС Банк": "3473",
  "Крона-Банк": "2499",
  Тендербанк: "2252",
  "Уральский банк реконструкции и развития (УБРиР)": "429",
  "Северный Народный Банк": "2721",
  Белгородсоцбанк: "760",
  ВБРР: "3287",
  Россельхозбанк: "3349",
  "Банк РСИ": "3415",
  "Реалист Банк": "1067",
  "Ozon Банк": "3542",
  "Москва-Сити": "3247",
  "Живаго банк": "2065",
  "Кредит Урал Банк": "2584",
  "ИК Банк": "1732",
  "БАНК КОСМОС": "2245",
  "Прио-Внешторгбанк": "212",
  "Алеф-Банк": "2119",
  Примсоцбанк: "2733",
  "Абсолют Банк": "2306",
  "Банк «Левобережный»": "1343",
  "МОРСКОЙ БАНК": "77",
  "Кредит Европа Банк": "3311",
  "Инго Банк": "2307",
  Автоторгбанк: "2776",
  "БАНК НБС": "1949",
  НОКССБАНК: "3202",
  "Солид Банк": "1329",
  Почтобанк: "1788",
  "Банк «Солидарность»": "554",
  "ДОМ.РФ Банк": "2312",
  "ББР Банк": "2929",
  "Банк Акцепт": "567",
  "Московский кредитный банк (МКБ)": "1978",
  Энергобанк: "67",
};
export async function linkDirectory(tx: Pick<Sql, "query">, kind: string) {
  const aliases = directoryLabels;
  return tx.query(
    `update bank_products p set bank_key=b.bank_key
 from jsonb_each_text($1::jsonb) x join fp_banks b on b.reg_number=x.value
 where p.kind=$2 and p.source_id='banki-products' and p.bank_name=x.key
 and b.license_status='Действующая' and p.bank_key=fp_bank_key(p.bank_name)
 and not exists(select 1 from fp_banks prev where prev.bank_key=p.bank_key and prev.reg_number is not null)
 returning p.product_key`,
    [JSON.stringify(aliases), kind],
  );
}
export async function replaceCategory(
  sql: Sql,
  kind: ScrapedProduct["kind"],
  products: ScrapedProduct[],
) {
  const id = "banki-products";
  products = products.flatMap((p) =>
    p.kind === "deposit" && !p.termDays && !p.termMonths && p.calendarTiers?.length
      ? p.calendarTiers.map(({ months, rate }) => ({
          ...p,
          termMonths: months,
          termMonthsMax: months,
          rate,
          rateMin: rate,
          rateMax: rate,
          conditions: { ...p.conditions, sourceTier: "m" + months },
          features: "Ставка по таблице " + rate + "%. Источник: " + p.sourceUrl,
        }))
      : [p],
  );
  if (
    !products.length ||
    products.some(
      (p) =>
        p.kind !== kind ||
        !p.bankName.trim() ||
        !p.productName.trim() ||
        !Number.isFinite(p.rate) ||
        p.rate <= 0 ||
        p.rate > 100 ||
        [
          p.rateMin,
          p.rateMax,
          p.minAmount,
          p.maxAmount,
          p.termMonths,
          p.termMonthsMax,
          p.termDays,
          p.termDaysMax,
        ].some((v) => v !== null && (!Number.isFinite(v) || v < 0)),
    )
  )
    throw Error("Empty or invalid batch: " + products.length);
  return sql.transaction(async (tx) => {
    await tx.query("select id from data_sources where id=$1 for update", [id]);
    const [{ count }] = await tx.query<{ count: number }>(
      "select count(*)::int as count from bank_products where source_id=$1 and kind=$2",
      [id, kind],
    );
    if (products.length < Math.max(kind === "savings" ? 1 : 3, Math.ceil(count * 0.7))) {
      throw Error("Suspicious batch: " + products.length + ", previous: " + count);
    }
    const compare = () =>
      tx.query<{ k: string; v: string }>(
        "select product_key k,jsonb_build_array(rate_min,rate_max,min_amount,max_amount,term_days,term_days_max,term_months,term_months_max,conditions,features)::text v from bank_products where source_id=$1 and kind=$2",
        [id, kind],
      );
    const old = new Map((await compare()).map((row) => [row.k, row.v]));
    // Missing cards in a partial feed keep their original timestamp and expire normally.
    const structured = products.every((p) => p.conditions?.structured && p.sourceUrl);
    if (!structured && products.some((p) => p.sourceUrl)) throw Error("Unverified product input");
    if (!structured)
      await tx.query(
        "delete from bank_products where source_url is null and source_id=$1 and kind=$2",
        [id, kind],
      );
    const existing = await tx.query<{
      source_url: string;
      tier: string;
      product_name: string;
      bank_name: string;
      source_id: string;
      bank_key: string;
      product_key: string;
      id: number;
      fetched_at: string;
    }>(
      "select source_url,coalesce(conditions->>'sourceTier','') tier,product_name,bank_name,source_id,bank_key,product_key,id,fetched_at from bank_products where kind=$1",
      [kind],
    );
    const prior = new Map(
      existing.filter((p) => p.source_id === id).map((p) => [p.source_url + p.tier, p]),
    );
    const normalize = (s: string) =>
      s
        .toLowerCase()
        .replaceAll("ё", "е")
        .replace(/[^а-яa-z0-9]/g, "");
    const seen = new Set<string>();
    const identities = new Set(
      (
        await tx.query<{ identity: string }>(
          `select jsonb_build_array(bank_key,lower(trim(product_name)),currency,term_days,term_days_max,term_months,term_months_max,min_amount,max_amount,rate_min,rate_max)::text identity from bank_products where kind=$1`,
          [kind],
        )
      ).map((p) => JSON.stringify(JSON.parse(p.identity))),
    );
    const active = new Map(
      (
        await tx.query<{ reg_number: string; bank_key: string }>(
          "select reg_number,bank_key from fp_banks where license_status='Действующая'",
        )
      ).map((b) => [b.reg_number, b.bank_key]),
    );
    const labels = await tx.query<{ name: string; k: string }>(
      "select name,fp_bank_key(name) k from unnest($1::text[]) name",
      [[...new Set(products.map((p) => p.bankName))]],
    );
    const keys = new Map(labels.map((r) => [r.name, r.k]));
    const reg: Record<string, string> = directoryLabels;

    const verified =
      kind === "loan"
        ? new Set(
            (
              await tx.query<{ product_key: string }>(
                "select product_key from bank_products where source_id='bank-reviewed' and kind='loan'",
              )
            ).map((p) => p.product_key),
          )
        : new Set<string>();
    for (const p of products) {
      const rowKey = p.sourceUrl + (p.conditions?.sourceTier ?? "");
      if (p.conditions?.sourceTier && prior.has(p.sourceUrl)) continue;
      const prev = prior.get(rowKey);
      const bankKey = active.get(reg[p.bankName]) ?? keys.get(p.bankName);
      if (structured) {
        if (seen.has(rowKey)) continue;
        seen.add(rowKey);
        if (prev && (prev.bank_name !== p.bankName || prev.product_name !== p.productName))
          continue;
        if (
          !prev &&
          existing.some(
            (x) =>
              x.source_id !== id &&
              x.bank_key === bankKey &&
              normalize(x.product_name) === normalize(p.productName),
          )
        )
          continue;
        if (p.observedAt && prev && Date.parse(prev.fetched_at) > Date.parse(p.observedAt))
          continue;
        if (p.kind !== "savings" && !p.termDays && !p.termMonths) continue;
        if (!prev && ![...active.values()].includes(bankKey ?? "")) continue;
        const identity = JSON.stringify([
          bankKey,
          p.productName.trim().toLowerCase(),
          "RUB",
          p.termDays,
          p.termDaysMax,
          p.termMonths,
          p.termMonthsMax,
          p.minAmount,
          p.maxAmount,
          p.rateMin,
          p.rateMax,
        ]);
        if (!prev && identities.has(identity)) continue;
        identities.add(identity);
      }
      if (
        verified.size &&
        p.sourceUrl === "https://www.banki.ru/products/credits/credit/5063/" &&
        verified.has(
          (
            await tx.query<{ k: string }>("select fp_product_key($1,$2,$3,$4) k", [
              p.bankName,
              kind,
              p.productName,
              p.sourceUrl,
            ])
          )[0].k,
        )
      )
        continue;
      if (prev) {
        await tx.query(
          `update bank_products set rate=$2,rate_min=$3,rate_max=$4,term_months=$5,term_months_max=$6,term_days=$7,term_days_max=$8,min_amount=$9,max_amount=$10,features=$11,conditions=$12::jsonb,fetched_at=coalesce($13::timestamptz,now()) where id=$1`,
          [
            prev.id,
            p.rate,
            p.rateMin,
            p.rateMax,
            p.termMonths,
            p.termMonthsMax,
            p.termDays,
            p.termDaysMax,
            p.minAmount,
            p.maxAmount,
            p.features,
            JSON.stringify(p.conditions),
            p.observedAt ?? null,
          ],
        );
        continue;
      }
      await tx.query("insert into fp_banks select fp_bank_key($1),$1 on conflict do nothing", [
        p.bankName,
      ]);
      await tx.query(
        "insert into bank_products (bank_name,product_name,kind,rate,rate_min,rate_max,term_months,term_months_max,term_days,term_days_max,min_amount,max_amount,currency,features,source_id,conditions,bank_key,source_url,product_key,fetched_at) " +
          "values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'RUB',$13,$14,$15::jsonb,fp_bank_key($1),$16,fp_product_key($1,$3,$2,$18),coalesce($17::timestamptz,now()))",
        [
          p.bankName,
          p.productName,
          kind,
          p.rate,
          p.rateMin,
          p.rateMax,
          p.termMonths,
          p.termMonthsMax,
          p.termDays,
          p.termDaysMax,
          p.minAmount,
          p.maxAmount,
          p.features,
          id,
          JSON.stringify(p.conditions ?? {}),
          p.sourceUrl ?? null,
          p.observedAt ?? null,
          p.sourceUrl ? rowKey : null,
        ],
      );
    }
    if (kind === "deposit") {
      // Only verified sets of detail IDs. New names and currencies stay separate.
      const families = [
        ["Банк Синара", "Моя выгода", "24214 26966"],
        ["Локо-Банк", "Локо-Вклад. Банки.ру", "24585 25856 25816 25817 25029"],
        ["Финкорп Банк", "Классический онлайн +", "26147 26149 26148"],
        ["Локо-Банк", "Локо-Вклад Плюс. Банки.ру", "26029 26032 26031 26030 26033"],
        ["Норвик Банк", "Быстрый доход", "25050 25616"],
        ["Энерготрансбанк", "Доход плюс Банки.ру", "25236 25953 26574"],
        ["БыстроБанк", "Выгодный-Банки.Ру", "25510 26404 25928 26145"],
        ["КАМКОМБАНК", "Онлайн", "25700 25702"],
      ];
      for (const [bank, name, ids] of families)
        await tx.query(
          "insert into tariff_groups select distinct source_url,bank_key,currency,product_name,md5(bank_key||':deposit:RUB:'||$1) from bank_products where bank_name=$2 and kind='deposit' and currency='RUB' and product_name=$3 and source_url=any($4::text[]) on conflict do nothing",
          [
            ids.split(" ")[0],
            bank,
            name,
            ids
              .split(" ")
              .map((id) => "https://www.banki.ru/products/deposits/deposit/" + id + "/"),
          ],
        );
    }
    await linkDirectory(tx, kind);
    if (kind === "deposit" && structured)
      await tx.query(`insert into tariff_groups(source_url,bank_key,currency,product_name,family_key)
      select p.source_url,p.bank_key,p.currency,p.product_name,g.k
      from bank_products p join (
        select bank_key,currency,product_name,coalesce(min(t.family_key),min(p.product_key)) k
        from bank_products p left join tariff_groups t using(source_url,bank_key,currency,product_name)
        where p.kind='deposit' and source_id='banki-products'
        group by bank_key,currency,product_name having count(*)>1
      ) g using(bank_key,currency,product_name)
      where p.kind='deposit' and source_id='banki-products' on conflict do nothing`);
    await tx.query("select fp_snapshot($1)", [kind]);
    if (!structured)
      await tx.query(
        `insert into bank_rate_daily
 select (max(fetched_at) at time zone 'Europe/Moscow')::date,kind,
 percentile_cont(0.5) within group (order by rate_min),count(*)::int
 from bank_products where kind=$1 and currency='RUB' and source_id='banki-products'
 and rate_min is not null and conditions->>'aprOnly' is distinct from 'true'
 group by kind on conflict(day,kind) do update set median_rate=excluded.median_rate,offers=excluded.offers`,
        [kind],
      );
    const current = await compare();
    const added = current.filter((r) => !old.has(r.k)).length;
    const changed = current.filter((r) => old.has(r.k) && old.get(r.k) !== r.v).length;
    return { added, changed, skipped: products.length - added - changed };
  });
}
