// Reviewed excerpts, 16 December 2026. Re-running never advances the source check.
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
const db = new pg.Client({ connectionString: localDatabase() });
await db.connect();
const date = "2026-12-16";
const vtb = "https://www.vtb.ru/personal/vklady-i-scheta/vtb-schet/";
const tbank = "https://www.tbank.ru/savings/saving-account/";
const links = [
  [
    "БыстроБанк",
    "deposit",
    "Щедрый процент",
    "https://www.bystrobank.ru/uslugi/vklad/generous_percentage.html",
  ],
  [
    "БыстроБанк",
    "deposit",
    "Отличный старт",
    "https://www.bystrobank.ru/uslugi/vklad/great_start_deposit.html",
  ],
  [
    "Сбербанк",
    "loan",
    "На любые цели",
    "https://www.sberbank.ru/ru/person/credits/money/consumer_unsecured?gclsrc=aw.ds",
  ],
  ["ВТБ", "mortgage", "Вторичное жилье", "https://www.vtb.ru/personal/ipoteka/vtorichnoe-zhile/"],
  ["ВТБ", "mortgage", "Новостройка", "https://www.vtb.ru/personal/ipoteka/novostrojki/"],
  [
    "ВТБ",
    "mortgage",
    "Семейная ипотека",
    "https://www.vtb.ru/personal/ipoteka/dlya-semej-s-detmi/",
  ],
  ["ВТБ", "savings", "ВТБ-Счёт · минимальный остаток", vtb],
  ["Т-Банк", "savings", "Накопительный счёт", tbank],
];
const accounts = [
  {
    rate: 6,
    min: 1000,
    conditions: {
      welcome: 15,
      promoMonths: 2,
      basis: "Минимальный остаток за календарный месяц",
      promoRule:
        "На первом пополненном счёте, если за предыдущие 180 дней остатки по вкладам и накопительным счетам ВТБ были менее 1 000 ₽. Затем действует база и возможны надбавки. Снятие снижает расчётный остаток. При остатке ниже 1 000 ₽ проценты за месяц не начисляются.",
    },
  },
  {
    rate: 6,
    min: null,
    conditions: {
      basis: "Ежедневный остаток, выплата раз в месяц",
      promoRule:
        "Базовая ставка без подписки. Можно начинать с любой суммы. Для владельцев карты открытие в личном кабинете или приложении. Подписки могут увеличить ставку.",
      fees: "Пополнение и снятие без комиссии по условиям счёта.",
    },
  },
];
try {
  await db.query("begin");
  await db.query(
    "insert into data_sources(id,name,kind,url) values('official-savings','Официальные страницы банков','manual',$1) on conflict do nothing",
    [vtb],
  );
  for (const [bank, kind, name, url] of links) {
    await db.query("insert into fp_banks values(fp_bank_key($1),$1) on conflict do nothing", [
      bank,
    ]);
    await db.query(
      "insert into product_links(bank_key,kind,name,official,application,terms,source,checked) values(fp_bank_key($1),$2,$3,$4,null,null,$4,$5::date) on conflict do nothing",
      [bank, kind, name, url, date],
    );
  }
  for (const [i, { rate, min, conditions }] of accounts.entries()) {
    const [bank, kind, name, url] = links[6 + i];
    await db.query(
      `insert into bank_products(bank_key,product_key,bank_name,product_name,kind,rate,rate_min,currency,conditions,source_url,source_id,min_amount,fetched_at,features)
 select fp_bank_key($1),fp_product_key($1,$3,$2,$4),$1,$2,$3,$5,$5,'RUB',$6::jsonb,$4,'official-savings',$7,$8::date,'Базовая ставка, без надбавок'
 where not exists(select 1 from bank_products where bank_key=fp_bank_key($1) and kind=$3 and product_name=$2)`,
      [
        bank,
        name,
        kind,
        url,
        rate,
        JSON.stringify({
          ...conditions,
          topUp: true,
          withdraw: true,
          base: rate,
          validUntil: "2026-12-26",
        }),
        min,
        date,
      ],
    );
  }
  await db.query("select fp_snapshot('savings')");
  for (const [year, profit, roe, slug, published] of [
    [2023, 1508.6, 25.3, "ifrs__2023", null],
    [2024, 1580.3, 24, "results_of_work_on_ifrs_q42024", null],
    [2025, 1705.9, 22.7, "ifrs_february26_reporting_for_the_4th_quarter", "2026-02-26"],
  ]) {
    await db.query(
      `insert into bank_reports(bank_key,period_end,scope,frequency,metrics,source,published,received) values(fp_bank_key('Сбербанк'),$1,'Группа Сбер · МСФО','annual',$2,$3,$4,$5::date) on conflict do nothing`,
      [
        year + "-12-31",
        JSON.stringify({ profit, roe }),
        "https://www.sberbank.com/ru/investor-relations/groupresults/" + slug,
        published,
        date,
      ],
    );
  }
  await db.query("commit");
} catch (err) {
  await db.query("rollback");
  throw err;
} finally {
  await db.end();
}
