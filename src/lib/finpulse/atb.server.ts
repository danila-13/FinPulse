import { load } from "cheerio";
import type { Sql } from "../db";
export async function syncAtb(
  sql: Sql,
  kind: "loan" | "mortgage",
  get: (url: string) => Promise<string>,
) {
  const house = kind === "mortgage";
  const url =
    "https://www.atb.su/kredit/" +
    (house ? "ipoteka/kalkulyator/semejnaya-ipoteka/" : "aktsionny/");
  const $ = load(await get(url));
  $("script,style,header,footer,nav").remove();
  const text = $("body").text().replace(/\s+/g, " ");
  // Stop on any change in the reviewed matrix. No interpolated rates or invented terms.
  const checks = house
    ? [
        "Срок кредита от 3 лет до 15 лет",
        "Первоначальный взнос от 20,1%",
        "от 700 тыс.",
        "1 12% 12 млн 10% 6 млн 2 10% 15 млн 8% 8 млн 3 8% 18 млн 6% 10 млн 4 6% 18 млн 4% 10 млн 5 и более 4% 18 млн 2% 10 млн",
        "17,132% — 17,292%",
      ]
    : [
        "30 000 ₽ — 5 000 000 ₽",
        "от 12 месяцев до 7 лет",
        "23,978% - 37,962%",
        "15%* - 38%",
        "Для остальных регионов ставка от 18",
      ];
  if (!checks.every((v) => text.includes(v)))
    throw Error("Изменение условий АТБ. Требуется сверка");
  await sql.transaction(async (tx) => {
    const [{ key, name }] = await tx<{
      key: string;
      name: string;
    }>`select bank_key key,brand name from fp_banks where reg_number='1810' and license_status='Действующая'`;
    const title = house ? "Семейная ипотека" : "Наличными";
    const conditions = house
      ? {
          downPct: 20.1,
          apr: 17.292,
          aprMin: 17.132,
          variable: true,
          insurance: "При отказе возможна надбавка",
        }
      : { apr: 37.962, aprMin: 23.978, purpose: "Нецелевой", regional: true };
    if (house) {
      const features =
        "ИЖС, жилой дом с участком. Ставка и лимит зависят от числа детей и региона. Для Москвы, Санкт-Петербурга и их областей при 1 / 2 / 3 / 4 / 5+ детях соответственно 12 / 10 / 8 / 6 / 4% и до 12 / 15 / 18 / 18 / 18 млн ₽. Для остальных регионов 10 / 8 / 6 / 4 / 2% и до 6 / 8 / 10 / 10 / 10 млн ₽. Особые условия 6% уточняйте в банке.";
      const existing = await tx.query(
        "select id from bank_products where source_url=$1 and source_id='bank-reviewed'",
        [url],
      );
      if (!existing.length)
        await tx.query(
          "insert into bank_products(bank_name,product_name,bank_key,kind,currency,rate,rate_min,rate_max,term_months,term_months_max,min_amount,max_amount,source_id,source_url,product_key,conditions,features) values ($1,$2,$3,'mortgage','RUB',2,2,12,36,180,700000,18000000,'bank-reviewed',$4,fp_product_key($1,'mortgage',$2,$4),$5,$6)",
          [name, title, key, url, conditions, features],
        );
      else
        await tx.query(
          "update bank_products set fetched_at=now(),conditions=$2,features=$3 where source_url=$1 and source_id='bank-reviewed'",
          [url, conditions, features],
        );
    } else {
      const result = await tx.query(
        "update bank_products set source_url=$1,conditions=conditions||$2::jsonb,features=$3,source_id='bank-reviewed',fetched_at=now() where bank_key=$4 and kind='loan' and product_name='Наличными' and rate_min=15 and rate_max=38 and min_amount=30000 and max_amount=5000000 and term_months=12 and term_months_max=84 and source_id in ('banki-products','bank-reviewed') returning id",
        [
          url,
          JSON.stringify(conditions),
          "Минимум 15% только для отдельных регионов и каналов оформления. В остальных регионах от 18%.",
          key,
        ],
      );
      if (!result.length) throw Error("Нет соответствия кредиту АТБ");
    }
    await tx.query(
      "insert into product_links(bank_key,kind,name,official,source,checked)values($1,$2,$3,$4,$4,now()) on conflict(bank_key,kind,name)do update set official=excluded.official, source=excluded.source,checked=now()",
      [key, kind, title, url],
    );
    await tx.query("select fp_snapshot($1)", [kind]);
  });
}
